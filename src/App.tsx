import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  Calendar,
  Clock,
  Command,
  FileText,
  FolderOpen,
  LayoutDashboard,
  Link2,
  Moon,
  Network,
  PanelLeft,
  PanelRight,
  Pencil,
  Plus,
  Printer,
  Save,
  Search,
  Settings,
  Sun,
  Tag,
  Trash2,
} from "lucide-react";
import { api, pickVaultFolder } from "./api";
import { AiPanel } from "./components/AiPanel";
import { CanvasModal } from "./components/CanvasModal";
import { Editor, type ViewMode } from "./components/Editor";
import { GraphModal } from "./components/GraphModal";
import { SettingsModal } from "./components/SettingsModal";
import type {
  IndexedNote,
  NoteLinks,
  SearchHit,
  TagCount,
  ThemeConfig,
  ThemePalette,
  VaultInfo,
} from "./types";

function applyThemeToRoot(cfg: ThemeConfig) {
  const pal: ThemePalette = cfg.mode === "dark" ? cfg.dark : cfg.light;
  const root = document.documentElement;
  root.dataset.theme = cfg.mode;
  root.style.setProperty("--ribbon-bg", pal.ribbon_bg);
  root.style.setProperty("--bg", pal.bg);
  root.style.setProperty("--bg-elev", pal.bg_elev);
  root.style.setProperty("--bg-hover", pal.bg_hover);
  root.style.setProperty("--bg-active", pal.bg_active);
  root.style.setProperty("--border", pal.border);
  root.style.setProperty("--text", pal.text);
  root.style.setProperty("--muted", pal.muted);
  root.style.setProperty("--accent", pal.accent);
  root.style.setProperty("--accent-bright", pal.accent_bright);
  root.style.setProperty("--tag", pal.tag);
  root.style.setProperty("--hl-keyword", pal.hl_keyword);
  root.style.setProperty("--hl-string", pal.hl_string);
  root.style.setProperty("--hl-comment", pal.hl_comment);
  root.style.setProperty("--hl-number", pal.hl_number);
  root.style.setProperty("--hl-fn", pal.hl_fn);
  root.style.setProperty("--hl-type", pal.hl_type);
  root.style.setProperty("--editor-font-size", `${cfg.typography.font_size}px`);
  root.style.setProperty("--font-sans", cfg.typography.font_sans);
  root.style.setProperty("--font-mono", cfg.typography.font_mono);
  root.style.setProperty("--radius", `${cfg.typography.border_radius ?? 8}px`);
}

const LAST_VAULT_KEY = "gph.lastVault";
const THEME_KEY = "gph.theme";
const FONT_SIZE_KEY = "gph.fontSize";

type SortMode = "alpha" | "recent";
type ThemeMode = "dark" | "light";

function parseFrontmatterPreview(raw: string): { title?: string; tags: string[] } | null {
  if (!raw.startsWith("---\n") && !raw.startsWith("---\r\n")) return null;
  const rest = raw.slice(raw.indexOf("\n") + 1);
  const endIdx = rest.search(/^---\s*$/m);
  if (endIdx < 0) return null;
  const block = rest.slice(0, endIdx);
  let title: string | undefined;
  const tags: string[] = [];
  for (const line of block.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.toLowerCase().startsWith("title:")) {
      title = trimmed.slice(6).trim().replace(/^["']|["']$/g, "");
    } else if (trimmed.toLowerCase().startsWith("tags:")) {
      const val = trimmed.slice(5).trim().replace(/^\[|\]$/g, "");
      for (const t of val.split(/[\s,]+/)) {
        const clean = t.trim().replace(/^["'#]|["']$/g, "");
        if (clean) tags.push(clean);
      }
    }
  }
  if (!title && tags.length === 0) return null;
  return { title, tags };
}

export function App() {
  const [vault, setVault] = useState<VaultInfo | null>(null);
  const [notes, setNotes] = useState<IndexedNote[]>([]);
  const [tags, setTags] = useState<TagCount[]>([]);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [content, setContent] = useState<string>("");
  const [dirty, setDirty] = useState(false);
  const [links, setLinks] = useState<NoteLinks | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [viewMode, setViewMode] = useState<ViewMode>("split");
  const [sortMode, setSortMode] = useState<SortMode>("alpha");
  const [showRecent, setShowRecent] = useState(true);
  const [showLeft, setShowLeft] = useState(true);
  const [showRight, setShowRight] = useState(true);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [switcherQuery, setSwitcherQuery] = useState("");
  const [switcherIdx, setSwitcherIdx] = useState(0);
  const [theme, setTheme] = useState<ThemeMode>(
    () => (localStorage.getItem(THEME_KEY) as ThemeMode) || "dark",
  );
  const [themeConfig, setThemeConfig] = useState<ThemeConfig | null>(null);
  const [themePresets, setThemePresets] = useState<string[]>([
    "obsidian",
    "paper",
    "nord",
    "catppuccin",
  ]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [graphOpen, setGraphOpen] = useState(false);
  const [canvasOpen, setCanvasOpen] = useState(false);
  const [fontSize, setFontSize] = useState<number>(
    () => Number(localStorage.getItem(FONT_SIZE_KEY)) || 14,
  );
  const [status, setStatus] = useState("Open a local Markdown vault to begin.");
  const saveTimerRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void api.listThemePresets().then(setThemePresets).catch(() => {});
  }, []);

  useEffect(() => {
    if (!vault) return;
    void api
      .getTheme()
      .then((cfg) => {
        setThemeConfig(cfg);
        setTheme(cfg.mode);
        applyThemeToRoot(cfg);
      })
      .catch(() => {});
  }, [vault]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.style.setProperty("--editor-font-size", `${fontSize}px`);
    localStorage.setItem(FONT_SIZE_KEY, String(fontSize));
  }, [fontSize]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) {
        if (e.key === "Escape" && switcherOpen) {
          setSwitcherOpen(false);
        }
        return;
      }
      if (e.key.toLowerCase() === "o" || e.key.toLowerCase() === "p") {
        e.preventDefault();
        setSwitcherQuery("");
        setSwitcherIdx(0);
        setSwitcherOpen(true);
      } else if (e.key === "=" || e.key === "+") {
        e.preventDefault();
        setFontSize((s) => Math.min(24, s + 1));
      } else if (e.key === "-") {
        e.preventDefault();
        setFontSize((s) => Math.max(11, s - 1));
      } else if (e.key === "0") {
        e.preventDefault();
        setFontSize(14);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [switcherOpen]);

  const refreshMetadata = useCallback(async (selectedPath?: string | null) => {
    const [noteList, tagList] = await Promise.all([
      api.listNotes(),
      api.listTags(),
    ]);
    setNotes(noteList);
    setTags(tagList);
    if (selectedPath) {
      const noteLinks = await api.getLinks(selectedPath);
      setLinks(noteLinks);
    }
  }, []);

  const openNote = useCallback(async (relPath: string) => {
    try {
      const raw = await api.readNote(relPath);
      setActivePath(relPath);
      setContent(raw);
      setDirty(false);
      const noteLinks = await api.getLinks(relPath);
      setLinks(noteLinks);
      setStatus(`Opened ${relPath}`);
    } catch (err) {
      setStatus(`Error opening note: ${String(err)}`);
    }
  }, []);

  const loadVault = useCallback(
    async (path: string, initialize = false) => {
      try {
        const info = initialize
          ? await api.initVault(path)
          : await api.openVault(path);
        setVault(info);
        localStorage.setItem(LAST_VAULT_KEY, info.root);
        await refreshMetadata(null);
        const list = await api.listNotes();
        if (list.length > 0) {
          await openNote(list[0].path);
        } else {
          setActivePath(null);
          setContent("");
          setLinks(null);
        }
        setStatus(`Vault ready (${info.note_count} notes)`);
      } catch (err) {
        setStatus(`Vault error: ${String(err)}`);
      }
    },
    [openNote, refreshMetadata],
  );

  useEffect(() => {
    const saved = localStorage.getItem(LAST_VAULT_KEY);
    if (saved) {
      void loadVault(saved, false);
    }
  }, [loadVault]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let timer: number | undefined;
    void listen("vault-changed", () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void refreshMetadata(activePath);
      }, 250);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (timer) window.clearTimeout(timer);
      if (unlisten) unlisten();
    };
  }, [activePath, refreshMetadata]);

  useEffect(() => {
    if (!vault || !searchQuery.trim()) {
      setSearchHits([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const hits = await api.searchNotes(searchQuery, 25);
        if (!cancelled) setSearchHits(hits);
      } catch (err) {
        if (!cancelled) setStatus(`Search error: ${String(err)}`);
      }
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, vault]);

  const handleSave = useCallback(async () => {
    if (!activePath) return;
    try {
      await api.saveNote(activePath, content);
      setDirty(false);
      await refreshMetadata(activePath);
      setStatus(`Saved ${activePath}`);
    } catch (err) {
      setStatus(`Save error: ${String(err)}`);
    }
  }, [activePath, content, refreshMetadata]);

  const handleChange = useCallback(
    (next: string) => {
      setContent(next);
      setDirty(true);
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      if (activePath) {
        const pathSnapshot = activePath;
        saveTimerRef.current = window.setTimeout(async () => {
          try {
            await api.saveNote(pathSnapshot, next);
            setDirty(false);
            await refreshMetadata(pathSnapshot);
          } catch (err) {
            setStatus(`Auto-save error: ${String(err)}`);
          }
        }, 700);
      }
    },
    [activePath, refreshMetadata],
  );

  const handlePickVault = async () => {
    const folder = await pickVaultFolder();
    if (folder) await loadVault(folder, true);
  };

  const handleNewNote = async (folder = "") => {
    if (!vault) return;
    const promptLabel = folder ? `New note title in ${folder}/:` : "New note title:";
    const title = window.prompt(promptLabel);
    if (!title || !title.trim()) return;
    try {
      const path = folder
        ? await api.createNoteIn(folder, title.trim())
        : await api.createNote(title.trim());
      await refreshMetadata(path);
      await openNote(path);
    } catch (err) {
      setStatus(`Create error: ${String(err)}`);
    }
  };

  const handleRenameNote = async () => {
    if (!activePath) return;
    const next = window.prompt("Rename / move note to (vault-relative path):", activePath);
    if (!next || !next.trim() || next.trim() === activePath) return;
    try {
      const moved = await api.renameNote(activePath, next.trim());
      await refreshMetadata(moved);
      await openNote(moved);
      setStatus(`Renamed to ${moved}`);
    } catch (err) {
      setStatus(`Rename error: ${String(err)}`);
    }
  };

  const handleDeleteNote = async () => {
    if (!activePath) return;
    if (!window.confirm(`Delete "${activePath}" permanently from disk?`)) return;
    const target = activePath;
    try {
      await api.deleteNote(target);
      const list = await api.listNotes();
      setNotes(list);
      setTags(await api.listTags());
      if (list.length > 0) {
        await openNote(list[0].path);
      } else {
        setActivePath(null);
        setContent("");
        setLinks(null);
      }
      setStatus(`Deleted ${target}`);
    } catch (err) {
      setStatus(`Delete error: ${String(err)}`);
    }
  };

  const handleDailyNote = async () => {
    if (!vault) return;
    try {
      const res = await api.openDailyNote();
      await refreshMetadata(res.path);
      await openNote(res.path);
      setStatus(res.created ? `Created ${res.path}` : `Opened ${res.path}`);
    } catch (err) {
      setStatus(`Daily note error: ${String(err)}`);
    }
  };

  const handleOpenWikiLink = async (target: string) => {
    if (!vault) return;
    const norm = target.trim().toLowerCase().replace(/\.md$/, "");
    const found = notes.find((n) => {
      const p = n.path.toLowerCase().replace(/\.md$/, "");
      const stem = p.split("/").pop() ?? p;
      return p === norm || stem === norm || n.title.trim().toLowerCase() === norm;
    });
    if (found) {
      await openNote(found.path);
    } else {
      try {
        const created = await api.createNote(target.trim());
        await refreshMetadata(created);
        await openNote(created);
      } catch (err) {
        setStatus(`Could not open link [[${target}]]: ${String(err)}`);
      }
    }
  };

  const recentNotes = useMemo(
    () =>
      [...notes]
        .sort((a, b) => b.modified_unix - a.modified_unix)
        .slice(0, 5),
    [notes],
  );

  const groupedNotes = useMemo(() => {
    const sorted = [...notes].sort((a, b) =>
      sortMode === "recent"
        ? b.modified_unix - a.modified_unix
        : a.path.localeCompare(b.path),
    );
    const groups = new Map<string, IndexedNote[]>();
    for (const n of sorted) {
      const parts = n.path.split("/");
      const folder = parts.length > 1 ? parts.slice(0, -1).join("/") : "/";
      const existing = groups.get(folder) ?? [];
      existing.push(n);
      groups.set(folder, existing);
    }
    return Array.from(groups.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [notes, sortMode]);

  const switcherResults = useMemo(() => {
    const q = switcherQuery.trim().toLowerCase();
    const pool = [...notes].sort((a, b) => b.modified_unix - a.modified_unix);
    if (!q) return pool.slice(0, 15);
    return pool
      .filter(
        (n) =>
          n.path.toLowerCase().includes(q) || n.title.toLowerCase().includes(q),
      )
      .slice(0, 15);
  }, [notes, switcherQuery]);

  const fmPreview = useMemo(() => parseFrontmatterPreview(content), [content]);
  const wordCount = useMemo(
    () => (content.trim() ? content.trim().split(/\s+/).length : 0),
    [content],
  );
  const vaultName = vault ? vault.root.split(/[/\\]/).pop() ?? "Vault" : "No Vault";

  return (
    <div className="app-frame">
      <div className="custom-titlebar" data-tauri-drag-region>
        <span className="titlebar-brand" data-tauri-drag-region>
          <span className="ribbon-brand" style={{ width: 16, height: 16, fontSize: 10, margin: 0 }}>G</span>
          Graphene
        </span>
        <span className="titlebar-sep" data-tauri-drag-region>·</span>
        <span className="titlebar-path" data-tauri-drag-region>{vaultName}</span>
        {activePath && (
          <>
            <span className="titlebar-sep" data-tauri-drag-region>/</span>
            <span className="titlebar-path" data-tauri-drag-region>{activePath}</span>
          </>
        )}
      </div>
      <div className="app-shell">
      {/* Slim Obsidian-style activity ribbon */}
      <nav className="ribbon" aria-label="Primary actions">
        <div className="ribbon-brand" title="Graphene (gph)">G</div>
        <button
          className="ribbon-btn"
          onClick={handlePickVault}
          title="Open or switch vault"
        >
          <FolderOpen size={16} />
        </button>
        <button
          className="ribbon-btn"
          onClick={() => {
            setShowLeft(true);
            window.setTimeout(() => searchInputRef.current?.focus(), 40);
          }}
          disabled={!vault}
          title="Instant search"
        >
          <Search size={16} />
        </button>
        <button
          className="ribbon-btn"
          onClick={() => {
            setSwitcherQuery("");
            setSwitcherIdx(0);
            setSwitcherOpen(true);
          }}
          disabled={!vault}
          title="Quick switcher (Cmd/Ctrl+O)"
        >
          <Command size={16} />
        </button>
        <button
          className="ribbon-btn"
          onClick={handleDailyNote}
          disabled={!vault}
          title="Today's daily note"
        >
          <Calendar size={16} />
        </button>
        <button
          className="ribbon-btn"
          onClick={() => void handleNewNote("")}
          disabled={!vault}
          title="New note"
        >
          <Plus size={16} />
        </button>
        <div className="ribbon-spacer" />
        <button
          className={`ribbon-btn ${showLeft ? "active" : ""}`}
          onClick={() => setShowLeft((v) => !v)}
          title="Toggle explorer sidebar"
        >
          <PanelLeft size={16} />
        </button>
        <button
          className={`ribbon-btn ${showRight ? "active" : ""}`}
          onClick={() => setShowRight((v) => !v)}
          title="Toggle backlinks inspector"
        >
          <PanelRight size={16} />
        </button>
        <button
          className="ribbon-btn"
          onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
          title="Toggle Dark / Light theme"
        >
          {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
        </button>
        <button
          className={`ribbon-btn ${graphOpen ? "active" : ""}`}
          onClick={() => setGraphOpen((v) => !v)}
          title="Open interactive Graph View"
        >
          <Network size={16} />
        </button>
        <button
          className={`ribbon-btn ${canvasOpen ? "active" : ""}`}
          onClick={() => setCanvasOpen((v) => !v)}
          title="Open JSON Canvas viewer"
        >
          <LayoutDashboard size={16} />
        </button>
        <button
          className="ribbon-btn"
          onClick={() => window.print()}
          title="Export / Print note as PDF"
        >
          <Printer size={16} />
        </button>
        <button
          className={`ribbon-btn ${settingsOpen ? "active" : ""}`}
          onClick={() => {
            if (!themeConfig) {
              void api.getTheme().then((cfg) => {
                setThemeConfig(cfg);
                setSettingsOpen(true);
              });
            } else {
              setSettingsOpen(true);
            }
          }}
          title="Appearance & Theme Settings"
        >
          <Settings size={16} />
        </button>
      </nav>

      {showLeft && (
        <aside className="sidebar">
          <div className="sidebar-header">
            <span className="vault-label" title={vault?.root}>
              {vaultName}
            </span>
            <button
              className="mini-icon-btn"
              onClick={() => void handleNewNote("")}
              disabled={!vault}
              title="New note"
            >
              <Plus size={14} />
            </button>
          </div>

          <div className="search-box">
            <Search size={13} />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Search notes…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              disabled={!vault}
            />
          </div>

          <div className="sort-row">
            <button
              className={`mini-pill ${sortMode === "alpha" ? "active" : ""}`}
              onClick={() => setSortMode("alpha")}
            >
              A–Z
            </button>
            <button
              className={`mini-pill ${sortMode === "recent" ? "active" : ""}`}
              onClick={() => setSortMode("recent")}
            >
              Recent
            </button>
          </div>

          <div className="sidebar-scroll">
            {!searchQuery.trim() && recentNotes.length > 0 && (
              <div className="nav-section">
                <div
                  className="section-title clickable"
                  onClick={() => setShowRecent((r) => !r)}
                >
                  <Clock size={11} />
                  <span>{showRecent ? "▾" : "▸"} Recent ({recentNotes.length})</span>
                </div>
                {showRecent &&
                  recentNotes.map((n) => (
                    <button
                      key={`rec-${n.path}`}
                      className={`nav-item ${activePath === n.path ? "active" : ""}`}
                      onClick={() => openNote(n.path)}
                      title={n.path}
                    >
                      <FileText size={13} />
                      <span dir="auto">{n.path.split("/").pop()}</span>
                    </button>
                  ))}
              </div>
            )}

            {searchQuery.trim() ? (
              <div className="nav-section">
                <div className="section-title">Search ({searchHits.length})</div>
                {searchHits.length === 0 ? (
                  <div className="empty-hint">No matches</div>
                ) : (
                  searchHits.map((hit) => (
                    <button
                      key={hit.path}
                      className={`nav-item ${activePath === hit.path ? "active" : ""}`}
                      onClick={() => openNote(hit.path)}
                    >
                      <FileText size={13} />
                      <span dir="auto">{hit.title || hit.path}</span>
                    </button>
                  ))
                )}
              </div>
            ) : (
              groupedNotes.map(([folder, items]) => (
                <div className="nav-section" key={folder}>
                  <div className="section-title section-title-row">
                    <span>{folder === "/" ? "Notes" : folder}</span>
                    <button
                      className="mini-icon-btn"
                      onClick={() => void handleNewNote(folder === "/" ? "" : folder)}
                      title={folder === "/" ? "New note in root" : `New note in ${folder}`}
                    >
                      <Plus size={12} />
                    </button>
                  </div>
                  {items.map((n) => (
                    <button
                      key={n.path}
                      className={`nav-item ${activePath === n.path ? "active" : ""}`}
                      onClick={() => openNote(n.path)}
                      title={n.path}
                    >
                      <FileText size={13} />
                      <span dir="auto">{n.path.split("/").pop()}</span>
                    </button>
                  ))}
                </div>
              ))
            )}

            {tags.length > 0 && (
              <div className="nav-section">
                <div className="section-title">
                  <Tag size={11} /> Tags ({tags.length})
                </div>
                <div className="tag-list">
                  {tags.slice(0, 24).map((t) => (
                    <button
                      key={t.tag}
                      className="tag-pill"
                      onClick={() => setSearchQuery(t.tag)}
                    >
                      #{t.tag} <span>{t.count}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </aside>
      )}

      <main className="main-pane">
        <header className="topbar">
          <div className="note-tab" dir="auto" title={activePath ?? undefined}>
            <FileText size={13} />
            <span>{activePath ?? "New Tab"}</span>
            {dirty && <span className="dirty-dot" title="Unsaved changes">●</span>}
          </div>
          <div className="topbar-controls">
            <div className="mode-switch">
              {(["edit", "split", "preview"] as ViewMode[]).map((m) => (
                <button
                  key={m}
                  className={viewMode === m ? "active" : ""}
                  onClick={() => setViewMode(m)}
                >
                  {m}
                </button>
              ))}
            </div>
            <button
              className="mini-icon-btn"
              onClick={() => void handleRenameNote()}
              disabled={!activePath}
              title="Rename / move note"
            >
              <Pencil size={14} />
            </button>
            <button
              className="mini-icon-btn danger-btn"
              onClick={() => void handleDeleteNote()}
              disabled={!activePath}
              title="Delete note"
            >
              <Trash2 size={14} />
            </button>
            <button
              className="save-btn"
              onClick={handleSave}
              disabled={!activePath || !dirty}
              title="Save (Cmd/Ctrl+S)"
            >
              <Save size={13} />
              Save
            </button>
          </div>
        </header>

        {activePath && fmPreview && (
          <div className="props-bar" dir="auto">
            {fmPreview.title && (
              <span className="prop-item">
                <strong>title:</strong> {fmPreview.title}
              </span>
            )}
            {fmPreview.tags.length > 0 && (
              <span className="prop-item">
                <strong>tags:</strong> {fmPreview.tags.map((t) => `#${t}`).join(" ")}
              </span>
            )}
          </div>
        )}

        {activePath ? (
          <Editor
            notePath={activePath}
            content={content}
            notes={notes}
            theme={theme}
            viewMode={viewMode}
            onChange={handleChange}
            onSave={handleSave}
            onOpenWikiLink={handleOpenWikiLink}
          />
        ) : (
          <div className="welcome-state">
            <h2>Welcome to Graphene</h2>
            <p>Local-first Markdown vault powered by <code>gph-core</code>.</p>
            <button onClick={handlePickVault}>
              <FolderOpen size={15} /> Open or Create Vault Folder
            </button>
          </div>
        )}

        <footer className="statusbar">
          <span className="status-left">{status}</span>
          <span className="status-right">
            <span>{vaultName}</span>
            {activePath && (
              <>
                <span>{wordCount} words</span>
                <span>{content.length} chars</span>
              </>
            )}
          </span>
        </footer>
      </main>

      {showRight && (
        <aside className="links-panel">
          <div className="panel-header">
            <Link2 size={13} />
            <span>Backlinks ({links?.backlinks.length ?? 0})</span>
          </div>
          <div className="links-list">
            <AiPanel
              activePath={activePath}
              onApplyText={(find, replace) => {
                setContent((prev) => {
                  const next = prev.replace(find, replace);
                  setDirty(next !== prev);
                  return next;
                });
              }}
              onAppendMarkdown={(snippet) => {
                setContent((prev) => prev + snippet);
                setDirty(true);
              }}
              onOpenNote={(p) => {
                void openNote(p);
              }}
            />
            {links && links.backlinks.length > 0 ? (
              links.backlinks.map((b, i) => (
                <button
                  key={`${b.note_path}-${i}`}
                  className="link-item link-item-col"
                  onClick={() => openNote(b.note_path)}
                >
                  <span dir="auto">← {b.note_path}</span>
                  {b.context && (
                    <small className="link-context" dir="auto">{b.context}</small>
                  )}
                </button>
              ))
            ) : (
              <div className="empty-hint">No incoming links</div>
            )}
          </div>

          <div className="panel-header">
            <Link2 size={13} />
            <span>Outgoing ({links?.outgoing.length ?? 0})</span>
          </div>
          <div className="links-list">
            {links && links.outgoing.length > 0 ? (
              links.outgoing.map((o, i) => (
                <button
                  key={`${o.target_raw}-${i}`}
                  className={`link-item ${o.target_path ? "" : "unresolved"}`}
                  onClick={() => handleOpenWikiLink(o.target_raw)}
                >
                  <span dir="auto">→ [[{o.target_raw}]]</span>
                </button>
              ))
            ) : (
              <div className="empty-hint">No outgoing links</div>
            )}
          </div>
        </aside>
      )}

      {switcherOpen && (
        <div
          className="modal-backdrop"
          onClick={() => setSwitcherOpen(false)}
        >
          <div className="switcher-modal" onClick={(e) => e.stopPropagation()}>
            <input
              autoFocus
              type="text"
              placeholder="Jump to note… (↑/↓, Enter, Esc)"
              value={switcherQuery}
              onChange={(e) => {
                setSwitcherQuery(e.target.value);
                setSwitcherIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setSwitcherIdx((i) =>
                    Math.min(Math.max(switcherResults.length - 1, 0), i + 1),
                  );
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setSwitcherIdx((i) => Math.max(0, i - 1));
                } else if (e.key === "Enter") {
                  const chosen = switcherResults[switcherIdx];
                  if (chosen) {
                    setSwitcherOpen(false);
                    void openNote(chosen.path);
                  }
                } else if (e.key === "Escape") {
                  setSwitcherOpen(false);
                }
              }}
            />
            <div className="switcher-results">
              {switcherResults.map((n, i) => (
                <button
                  key={n.path}
                  className={`nav-item ${i === switcherIdx ? "active" : ""}`}
                  onClick={() => {
                    setSwitcherOpen(false);
                    void openNote(n.path);
                  }}
                >
                  <FileText size={14} />
                  <span dir="auto">{n.path}</span>
                </button>
              ))}
              {switcherResults.length === 0 && (
                <div className="empty-hint">No matching notes</div>
              )}
            </div>
          </div>
        </div>
      )}
      {settingsOpen && themeConfig && (
        <SettingsModal
          themeConfig={themeConfig}
          presets={themePresets}
          hasVault={Boolean(vault)}
          onChange={(next) => {
            setThemeConfig(next);
            setTheme(next.mode);
            setFontSize(next.typography.font_size);
            applyThemeToRoot(next);
          }}
          onApplyPreset={(preset) => {
            void api
              .applyThemePreset(preset)
              .then((cfg) => {
                setThemeConfig(cfg);
                setTheme(cfg.mode);
                setFontSize(cfg.typography.font_size);
                applyThemeToRoot(cfg);
                setStatus(`Applied theme preset: ${cfg.name}`);
              })
              .catch((err) => setStatus(`Theme error: ${String(err)}`));
          }}
          onSavePreset={(name) => {
            void api
              .saveThemePreset(name, themeConfig)
              .then(async (path) => {
                const updated = await api.listThemePresets();
                setThemePresets(updated);
                setThemeConfig({ ...themeConfig, name });
                setStatus(`Saved preset "${name}" to ${path}`);
              })
              .catch((err) => setStatus(`Preset save error: ${String(err)}`));
          }}
          onSave={() => {
            void api
              .saveTheme(themeConfig)
              .then((path) => {
                setStatus(`Saved theme to ${path}`);
                setSettingsOpen(false);
              })
              .catch((err) => setStatus(`Theme save error: ${String(err)}`));
          }}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {graphOpen && (
        <GraphModal
          activePath={activePath}
          onClose={() => setGraphOpen(false)}
          onOpenNote={(p) => {
            void openNote(p);
          }}
        />
      )}
      {canvasOpen && (
        <CanvasModal
          dark={theme === "dark"}
          onClose={() => setCanvasOpen(false)}
        />
      )}
      </div>
    </div>
  );
}
export default App;
