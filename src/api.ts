import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  AiStatus,
  Bookmarks,
  DailyNoteResult,
  FrontmatterProperty,
  GraphSnapshot,
  HeadingItem,
  IndexedNote,
  MentionHit,
  NoteLinks,
  ProofreadResult,
  RagAnswer,
  SearchHit,
  TagCount,
  TemplateInfo,
  ThemeConfig,
  VaultInfo,
  VerifyResult,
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
  getUnlinkedMentions: (notePath: string) =>
    invoke<MentionHit[]>("get_unlinked_mentions", { notePath }),
  linkifyUnlinkedMention: (
    sourcePath: string,
    lineNumber: number,
    matchedText: string,
    targetStem: string,
  ) =>
    invoke<boolean>("linkify_unlinked_mention", {
      sourcePath,
      lineNumber,
      matchedText,
      targetStem,
    }),
  getOutline: (notePath: string) => invoke<HeadingItem[]>("get_outline", { notePath }),
  getBookmarks: () => invoke<Bookmarks>("get_bookmarks"),
  toggleBookmark: (notePath: string) => invoke<Bookmarks>("toggle_bookmark", { notePath }),
  listTemplates: () => invoke<TemplateInfo[]>("list_templates"),
  renderTemplateForNote: (templateRef: string, title: string) =>
    invoke<string>("render_template_for_note", { templateRef, title }),
  getProperties: (notePath: string) =>
    invoke<FrontmatterProperty[]>("get_frontmatter_properties", { notePath }),
  setProperty: (notePath: string, key: string, value: string) =>
    invoke<string>("set_frontmatter_property", { notePath, key, value }),
  removeProperty: (notePath: string, key: string) =>
    invoke<string>("remove_frontmatter_property", { notePath, key }),
  saveAttachment: (bytes: number[], filename: string) =>
    invoke<string>("save_attachment", { bytes, filename }),
  readImageDataUrl: (notePath: string, target: string) =>
    invoke<string | null>("read_image_data_url", { notePath, target }),
  resolveEmbed: (notePath: string, target: string, heading?: string) =>
    invoke<string | null>("resolve_embed", { notePath, target, heading }),
  getGraph: (center?: string, depth = 2, includeOrphans = true) =>
    invoke<GraphSnapshot>("get_graph", { center, depth, includeOrphans }),
  listCanvases: () => invoke<{ path: string; size_bytes: number; modified_unix: number }[]>("list_canvases"),
  readCanvasSvg: (path: string, dark: boolean) =>
    invoke<string>("read_canvas_svg", { path, dark }),
  listTags: () => invoke<TagCount[]>("list_tags"),
  getTheme: () => invoke<ThemeConfig>("get_theme"),
  saveTheme: (config: ThemeConfig) => invoke<string>("save_theme", { config }),
  listThemePresets: () => invoke<string[]>("list_theme_presets"),
  applyThemePreset: (preset: string) =>
    invoke<ThemeConfig>("apply_theme_preset", { preset }),
  saveThemePreset: (name: string, config: ThemeConfig) =>
    invoke<string>("save_theme_preset", { name, config }),
  aiStatus: () => invoke<AiStatus>("ai_status"),
  aiSetProvider: (provider: string, cacheEnabled?: boolean, ollamaBaseUrl?: string) =>
    invoke<AiStatus>("ai_set_provider", { provider, cacheEnabled, ollamaBaseUrl }),
  aiClearCache: () => invoke<void>("ai_clear_cache"),
  aiProofreadNote: (note: string) => invoke<ProofreadResult>("ai_proofread_note", { note }),
  aiVerifyNote: (note: string, enableGrounding?: boolean) =>
    invoke<VerifyResult>("ai_verify_note", { note, enableGrounding }),
  aiGenerateMermaid: (idea: string, dialect?: "flowchart" | "full") =>
    invoke<string>("ai_generate_mermaid", { idea, dialect }),
  aiAskVault: (question: string, limit?: number) =>
    invoke<RagAnswer>("ai_ask_vault", { question, limit }),
  aiDigest: (days?: number) => invoke<string>("ai_digest", { days }),
};
