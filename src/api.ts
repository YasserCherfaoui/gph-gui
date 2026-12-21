import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  DailyNoteResult,
  IndexedNote,
  NoteLinks,
  SearchHit,
  TagCount,
  ThemeConfig,
  VaultInfo,
} from "./types";

export async function pickVaultFolder(): Promise<string | null> {
  const selected = await open({
    directory: true,
    multiple: false,
    title: "Select Graphene Vault Folder",
  });
  return typeof selected === "string" ? selected : null;
}

export const api = {
  openVault: (path: string) => invoke<VaultInfo>("open_vault", { path }),
  initVault: (path: string) => invoke<VaultInfo>("init_vault", { path }),
  getVaultInfo: () => invoke<VaultInfo | null>("get_vault_info"),
  listNotes: () => invoke<IndexedNote[]>("list_notes"),
  readNote: (path: string) => invoke<string>("read_note", { path }),
  saveNote: (path: string, content: string) =>
    invoke<void>("save_note", { path, content }),
  createNote: (title: string) => invoke<string>("create_note", { title }),
  createNoteIn: (folder: string, title: string) =>
    invoke<string>("create_note_in", { folder, title }),
  renameNote: (oldPath: string, newPath: string) =>
    invoke<string>("rename_note", { oldPath, newPath }),
  deleteNote: (path: string) => invoke<void>("delete_note", { path }),
  openDailyNote: () => invoke<DailyNoteResult>("open_daily_note"),
  searchNotes: (query: string, limit = 25) =>
    invoke<SearchHit[]>("search_notes", { query, limit }),
  getLinks: (path: string) => invoke<NoteLinks | null>("get_links", { path }),
  listTags: () => invoke<TagCount[]>("list_tags"),
  getTheme: () => invoke<ThemeConfig>("get_theme"),
  saveTheme: (config: ThemeConfig) => invoke<string>("save_theme", { config }),
  listThemePresets: () => invoke<string[]>("list_theme_presets"),
  applyThemePreset: (preset: string) =>
    invoke<ThemeConfig>("apply_theme_preset", { preset }),
  saveThemePreset: (name: string, config: ThemeConfig) =>
    invoke<string>("save_theme_preset", { name, config }),
};
