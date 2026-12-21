import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  Calendar,
  FileText,
  FolderOpen,
  Link2,
  Pencil,
  Plus,
  Save,
  Search,
  Tag,
  Trash2,
} from "lucide-react";
import { api, pickVaultFolder } from "./api";
import { Editor, type ViewMode } from "./components/Editor";
import type {
  IndexedNote,
  NoteLinks,
  SearchHit,
  TagCount,
  VaultInfo,
} from "./types";

const LAST_VAULT_KEY = "gph.lastVault";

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
  const [status, setStatus] = useState("Open a local Markdown vault to begin.");
  const saveTimerRef = useRef<number | null>(null);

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

  const openNote = useCallback(
    async (relPath: string) => {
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
    },
    [],
  );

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
        setStatus(`Vault ready: ${info.root} (${info.note_count} notes)`);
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

  const groupedNotes = useMemo(() => {
    const groups = new Map<string, IndexedNote[]>();
    for (const n of notes) {
      const parts = n.path.split("/");
      const folder = parts.length > 1 ? parts.slice(0, -1).join("/") : "/";
      const existing = groups.get(folder) ?? [];
      existing.push(n);
      groups.set(folder, existing);
    }
    return Array.from(groups.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [notes]);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <span className="brand-dot" />
          <strong>Graphene</strong>
          <span className="brand-badge">gph</span>
        </div>

        <div className="sidebar-actions">
          <button onClick={handlePickVault} title="Open or initialize vault">
            <FolderOpen size={15} />
            <span>{vault ? "Switch Vault" : "Open Vault"}</span>
          </button>
          <button
            onClick={handleDailyNote}
            disabled={!vault}
            title="Today's daily note"
          >
            <Calendar size={15} />
            <span>Daily</span>
          </button>
          <button onClick={() => void handleNewNote("")} disabled={!vault} title="New note">
            <Plus size={15} />
            <span>New</span>
          </button>
        </div>

        <div className="search-box">
          <Search size={14} />
          <input
            type="text"
            placeholder="Instant search…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            disabled={!vault}
          />
        </div>

        <div className="sidebar-scroll">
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
                    <FileText size={14} />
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
                    <FileText size={14} />
                    <span dir="auto">{n.path.split("/").pop()}</span>
                  </button>
                ))}
              </div>
            ))
          )}

          {tags.length > 0 && (
            <div className="nav-section">
              <div className="section-title">
                <Tag size={12} /> Tags ({tags.length})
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

      <main className="main-pane">
        <header className="topbar">
          <div className="note-heading" dir="auto">
            {activePath ? (
              <>
                <span>{activePath}</span>
                {dirty && <span className="dirty-dot" title="Unsaved changes">●</span>}
              </>
            ) : (
              <span>No note selected</span>
            )}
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
              onClick={() => void handleRenameNote()}
              disabled={!activePath}
              title="Rename / move note"
            >
              <Pencil size={13} />
            </button>
            <button
              className="danger-btn"
              onClick={() => void handleDeleteNote()}
              disabled={!activePath}
              title="Delete note"
            >
              <Trash2 size={13} />
            </button>
            <button
              className="save-btn"
              onClick={handleSave}
              disabled={!activePath || !dirty}
              title="Save (Cmd/Ctrl+S)"
            >
              <Save size={14} />
              Save
            </button>
          </div>
        </header>

        {activePath ? (
          <Editor
            notePath={activePath}
            content={content}
            notes={notes}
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
              <FolderOpen size={16} /> Open or Create Vault Folder
            </button>
          </div>
        )}

        <footer className="statusbar">{status}</footer>
      </main>

      <aside className="links-panel">
        <div className="panel-header">
          <Link2 size={14} />
          <span>Backlinks ({links?.backlinks.length ?? 0})</span>
        </div>
        <div className="links-list">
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
          <Link2 size={14} />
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
    </div>
  );
}
export default App;
