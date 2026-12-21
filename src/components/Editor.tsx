import { useEffect, useMemo, useRef } from "react";
import { EditorState, RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  MatchDecorator,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { marked } from "marked";

const wikiLinkMark = Decoration.mark({ class: "cm-wikilink" });
const tagMark = Decoration.mark({ class: "cm-gph-tag" });

const wikiDecorator = new MatchDecorator({
  regexp: /\[\[[^\]]+\]\]/g,
  decoration: wikiLinkMark,
});

const tagDecorator = new MatchDecorator({
  regexp: /(^|[\s([{"',;:])#[\p{L}\p{N}_][\p{L}\p{N}_\-/]*/gu,
  decoration: (match) => {
    const lead = match[1] ?? "";
    if (!lead) return tagMark;
    return Decoration.mark({ class: "cm-gph-tag" });
  },
});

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

// Suppress unused decorator warnings if tree-shaken
void wikiDecorator;
void tagDecorator;

export type ViewMode = "edit" | "split" | "preview";

interface EditorProps {
  notePath: string;
  content: string;
  viewMode: ViewMode;
  onChange: (value: string) => void;
  onSave: () => void;
  onOpenWikiLink: (target: string) => void;
}

export function Editor({
  notePath,
  content,
  viewMode,
  onChange,
  onSave,
  onOpenWikiLink,
}: EditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const callbacksRef = useRef({ onChange, onSave, onOpenWikiLink });
  callbacksRef.current = { onChange, onSave, onOpenWikiLink };

  useEffect(() => {
    if (viewMode === "preview" || !containerRef.current) {
      return;
    }

    const startState = EditorState.create({
      doc: content,
      extensions: [
        history(),
        markdown(),
        syntaxPlugin,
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
          ...defaultKeymap,
          ...historyKeymap,
        ]),
        EditorView.domEventHandlers({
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
    const withLinks = content.replace(
      /\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|([^\]]+))?\]\]/g,
      (_full, target: string, alias?: string) => {
        const label = (alias ?? target).trim();
        const encoded = encodeURIComponent(target.trim());
        return `<a href="gph://note/${encoded}" class="preview-wikilink">${label}</a>`;
      },
    );
    return marked.parse(withLinks, { async: false }) as string;
  }, [content, viewMode]);

  const handlePreviewClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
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
          className="preview-pane"
          dir="auto"
          onClick={handlePreviewClick}
          dangerouslySetInnerHTML={{ __html: previewHtml }}
        />
      )}
    </div>
  );
}
