import { useEffect, useMemo, useRef } from "react";
import { EditorState, RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import {
  autocompletion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { markdown } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";
import hljs from "highlight.js";
import mermaid from "mermaid";
import { api } from "../api";
import { Marked } from "marked";
import type { IndexedNote } from "../types";

const wikiLinkMark = Decoration.mark({ class: "cm-wikilink" });
const tagMark = Decoration.mark({ class: "cm-gph-tag" });

const editorHighlightStyle = HighlightStyle.define([
  { tag: t.keyword, color: "var(--hl-keyword)" },
  { tag: [t.string, t.regexp], color: "var(--hl-string)" },
  { tag: [t.comment, t.meta], color: "var(--hl-comment)", fontStyle: "italic" },
  { tag: [t.number, t.bool, t.atom], color: "var(--hl-number)" },
  { tag: [t.function(t.variableName), t.labelName], color: "var(--hl-fn)" },
  { tag: [t.typeName, t.className], color: "var(--hl-type)" },
  { tag: t.heading, color: "var(--accent)", fontWeight: "700" },
]);

function buildDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const text = view.state.doc.toString();
  const ranges: Array<{ from: number; to: number; deco: Decoration }> = [];

  for (const m of text.matchAll(/\[\[[^\]]+\]\]/g)) {
    if (m.index !== undefined) {
      ranges.push({ from: m.index, to: m.index + m[0].length, deco: wikiLinkMark });
    }
  }
  for (const m of text.matchAll(/(^|[\s([{"',;:])(#[\p{L}\p{N}_][\p{L}\p{N}_\-/]*)/gu)) {
    if (m.index !== undefined) {
      const start = m.index + m[1].length;
      ranges.push({ from: start, to: start + m[2].length, deco: tagMark });
    }
  }
  ranges.sort((a, b) => a.from - b.from || a.to - b.to);
  for (const r of ranges) {
    builder.add(r.from, r.to, r.deco);
  }
  return builder.finish();
}

const syntaxPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildDecorations(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged) {
        this.decorations = buildDecorations(update.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function createMarkdownRenderer(): Marked {
  const instance = new Marked();
  instance.use({
    renderer: {
      code({ text, lang }) {
        const cleanLang = (lang ?? "").trim().split(/\s+/)[0].toLowerCase();
        if (cleanLang === "mermaid") {
          return `<div class="mermaid-block" data-mermaid="${encodeURIComponent(text)}"><pre class="mermaid-loading">${escapeHtml(text)}</pre></div>`;
        }
        let highlighted: string;
        if (cleanLang && hljs.getLanguage(cleanLang)) {
          highlighted = hljs.highlight(text, { language: cleanLang }).value;
        } else {
          highlighted = hljs.highlightAuto(text).value;
        }
        const badge = cleanLang
          ? `<span class="code-lang-badge">${escapeHtml(cleanLang)}</span>`
          : "";
        return `<div class="code-block-wrap">${badge}<pre><code class="hljs language-${escapeHtml(cleanLang)}">${highlighted}</code></pre></div>`;
      },
    },
  });
  return instance;
}

const markedInstance = createMarkdownRenderer();

function wrapSelection(view: EditorView, delim: string): boolean {
  const sel = view.state.selection.main;
  const selected = view.state.doc.sliceString(sel.from, sel.to);
  if (sel.empty) {
    view.dispatch({
      changes: { from: sel.from, insert: `${delim}${delim}` },
      selection: { anchor: sel.from + delim.length },
    });
  } else {
    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert: `${delim}${selected}${delim}` },
      selection: { anchor: sel.from + delim.length, head: sel.to + delim.length },
    });
  }
  return true;
}

export type ViewMode = "edit" | "split" | "preview";

interface EditorProps {
  notePath: string;
  content: string;
  notes: IndexedNote[];
  theme: "dark" | "light";
  viewMode: ViewMode;
  onChange: (value: string) => void;
  onSave: () => void;
  onOpenWikiLink: (target: string) => void;
}

let mermaidSeq = 0;

export function Editor({
  notePath,
  content,
  notes,
  theme,
  viewMode,
  onChange,
  onSave,
  onOpenWikiLink,
}: EditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const callbacksRef = useRef({ onChange, onSave, onOpenWikiLink, notes });
  callbacksRef.current = { onChange, onSave, onOpenWikiLink, notes };

  useEffect(() => {
    if (viewMode === "preview" || !containerRef.current) {
      return;
    }

    const wikiCompletion = (ctx: CompletionContext): CompletionResult | null => {
      const match = ctx.matchBefore(/\[\[[^\]\n]*$/);
      if (!match) return null;
      const from = match.from + 2;
      const options = callbacksRef.current.notes.map((n) => {
        const stem = n.path.replace(/\.md$/i, "");
        return {
          label: stem,
          detail: n.title !== stem ? n.title : undefined,
          apply: `${stem}]]`,
        };
      });
      return { from, options, filter: true };
    };

    const startState = EditorState.create({
      doc: content,
      extensions: [
        history(),
        markdown({ codeLanguages: languages }),
        syntaxHighlighting(editorHighlightStyle),
        syntaxPlugin,
        autocompletion({ override: [wikiCompletion] }),
        EditorView.lineWrapping,
        EditorView.perLineTextDirection.of(true),
        keymap.of([
          {
            key: "Mod-s",
            run: () => {
              callbacksRef.current.onSave();
              return true;
            },
          },
          { key: "Mod-b", run: (v) => wrapSelection(v, "**") },
          { key: "Mod-i", run: (v) => wrapSelection(v, "*") },
          { key: "Mod-e", run: (v) => wrapSelection(v, "`") },
          ...defaultKeymap,
          ...historyKeymap,
        ]),
        EditorView.domEventHandlers({
          paste: (event, view) => {
            const items = Array.from(event.clipboardData?.items ?? []);
            const imgItem = items.find((it) => it.type.startsWith("image/"));
            if (!imgItem) return false;
            const file = imgItem.getAsFile();
            if (!file) return false;
            event.preventDefault();
            const ext = file.type.split("/")[1] || "png";
            const name = file.name || `paste-${Date.now()}.${ext}`;
            void file.arrayBuffer().then(async (buf) => {
              const saved = await api.saveAttachment(Array.from(new Uint8Array(buf)), name);
              const pos = view.state.selection.main.head;
              view.dispatch({
                changes: { from: pos, insert: `![[${saved}]]\n` },
              });
            });
            return true;
          },
          click: (event, view) => {
            if (!event.metaKey && !event.ctrlKey) return false;
            const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
            if (pos === null) return false;
            const line = view.state.doc.lineAt(pos);
            const rel = pos - line.from;
            for (const m of line.text.matchAll(/\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|[^\]]+)?\]\]/g)) {
              if (m.index !== undefined && rel >= m.index && rel <= m.index + m[0].length) {
                callbacksRef.current.onOpenWikiLink(m[1].trim());
                return true;
              }
            }
            return false;
          },
        }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            callbacksRef.current.onChange(update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({
      state: startState,
      parent: containerRef.current,
    });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [notePath, viewMode]);

  const previewHtml = useMemo(() => {
    if (viewMode === "edit") return "";
    // Display math blocks ($$...$$)
    const withMath = content.replace(
      /\$\$([\s\S]*?)\$\$/g,
      (_full, expr: string) =>
        `<div class="gph-math-block"><span class="gph-math-label">math</span><pre>${escapeHtml(expr.trim())}</pre></div>`,
    );
    // Handle Obsidian embeds `![[target|alias]]` BEFORE `[[wiki-links]]` so images never become note links!
    const withEmbeds = withMath.replace(
      /!\[\[([^\]|#]+)(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]/g,
      (_full, target: string, heading?: string, alias?: string) => {
        const cleanTarget = target.trim();
        const label = (alias ?? cleanTarget).trim();
        const isImg = /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(cleanTarget);
        if (isImg) {
          return `<div class="gph-embed-img" data-embed-target="${encodeURIComponent(cleanTarget)}" data-embed-alt="${escapeHtml(label)}"><span class="gph-embed-caption">${escapeHtml(label)}</span></div>`;
        }
        const encTarget = encodeURIComponent(cleanTarget);
        const encHeading = heading ? encodeURIComponent(heading.trim()) : "";
        return `<a href="gph://note/${encTarget}" class="preview-wikilink" data-embed-heading="${encHeading}">↗ ${escapeHtml(label)}</a>`;
      },
    );
    const withLinks = withEmbeds.replace(
      /(?<!\!)\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|([^\]]+))?\]\]/g,
      (_full, target: string, alias?: string) => {
        const label = (alias ?? target).trim();
        const encoded = encodeURIComponent(target.trim());
        return `<a href="gph://note/${encoded}" class="preview-wikilink">${label}</a>`;
      },
    );
    let html = markedInstance.parse(withLinks, { async: false }) as string;
    // Transform Obsidian-style callouts: <blockquote><p>[!TYPE] Title\nBody</p></blockquote>
    html = html.replace(
      /<blockquote>\s*<p>\[!([A-Za-z-]+)\]\s*([^\n<]*)(?:<br\s*\/?>|\n)?([\s\S]*?)<\/blockquote>/g,
      (_full, kindRaw: string, titleRaw: string, restHtml: string) => {
        const kind = kindRaw.toLowerCase();
        const title = titleRaw.trim() || kindRaw.charAt(0).toUpperCase() + kindRaw.slice(1).toLowerCase();
        const body = restHtml.replace(/<\/p>\s*$/, "");
        return `<div class="gph-callout gph-callout-${escapeHtml(kind)}"><div class="gph-callout-title">${escapeHtml(title)}</div><div class="gph-callout-body"><p>${body}</p></div></div>`;
      },
    );
    // Enable clickable task checkboxes in preview (marked outputs disabled checkboxes)
    let cbIdx = 0;
    html = html.replace(
      /<input\s+([^>]*type="checkbox"[^>]*)>/gi,
      (_full, attrs: string) => {
        const cleanAttrs = attrs.replace(/\s*disabled(=(""|'[^']*'|[^\s>]*))?/i, "");
        return `<input ${cleanAttrs} data-task-idx="${cbIdx++}">`;
      },
    );
    return html;
  }, [content, viewMode]);

  useEffect(() => {
    if (viewMode === "edit" || !previewRef.current) return;
    const embeds = previewRef.current.querySelectorAll<HTMLDivElement>(".gph-embed-img");
    if (embeds.length === 0) return;

    let cancelled = false;
    embeds.forEach((el) => {
      const target = decodeURIComponent(el.dataset.embedTarget ?? "");
      const alt = el.dataset.embedAlt ?? target;
      if (!target) return;
      void api
        .readImageDataUrl(notePath, target)
        .then((dataUrl) => {
          if (cancelled || !dataUrl) return;
          const img = document.createElement("img");
          img.src = dataUrl;
          img.alt = alt;
          img.style.maxWidth = "100%";
          img.style.borderRadius = "6px";
          img.style.display = "block";
          el.replaceChildren(img);
        })
        .catch(() => {});
    });

    return () => {
      cancelled = true;
    };
  }, [previewHtml, notePath, viewMode]);

  useEffect(() => {
    if (viewMode === "edit" || !previewRef.current) return;
    const blocks = previewRef.current.querySelectorAll<HTMLDivElement>(".mermaid-block");
    if (blocks.length === 0) return;

    mermaid.initialize({
      startOnLoad: false,
      theme: theme === "dark" ? "dark" : "default",
      securityLevel: "loose",
    });

    let cancelled = false;
    blocks.forEach((block) => {
      const encoded = block.dataset.mermaid ?? "";
      const code = decodeURIComponent(encoded);
      const id = `gph-mermaid-${++mermaidSeq}`;
      mermaid
        .render(id, code)
        .then(({ svg }) => {
          if (!cancelled) {
            block.innerHTML = svg;
          }
        })
        .catch((err) => {
          if (!cancelled) {
            block.innerHTML = `<div class="mermaid-error">Mermaid error: ${escapeHtml(String(err))}</div><pre>${escapeHtml(code)}</pre>`;
          }
        });
    });

    return () => {
      cancelled = true;
    };
  }, [previewHtml, theme, viewMode]);

  const handlePreviewClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const checkbox = target.closest('input[type="checkbox"][data-task-idx]') as HTMLInputElement | null;
    if (checkbox) {
      const idx = Number(checkbox.dataset.taskIdx);
      let seen = 0;
      const updated = content.replace(/^(\s*[-*+]\s+\[)([ xX])(\])/gm, (full, pre, mark, post) => {
        if (seen++ === idx) {
          return `${pre}${mark === " " ? "x" : " "}${post}`;
        }
        return full;
      });
      if (updated !== content) {
        onChange(updated);
      }
      return;
    }
    const anchor = target.closest("a.preview-wikilink") as HTMLAnchorElement | null;
    if (anchor) {
      event.preventDefault();
      const href = anchor.getAttribute("href") ?? "";
      if (href.startsWith("gph://note/")) {
        onOpenWikiLink(decodeURIComponent(href.slice("gph://note/".length)));
      }
    }
  };

  return (
    <div className={`editor-shell mode-${viewMode}`}>
      {viewMode !== "preview" && (
        <div className="editor-pane" ref={containerRef} />
      )}
      {viewMode !== "edit" && (
        <div
          ref={previewRef}
          className="preview-pane"
          dir="auto"
          onClick={handlePreviewClick}
          dangerouslySetInnerHTML={{ __html: previewHtml }}
        />
      )}
    </div>
  );
}
