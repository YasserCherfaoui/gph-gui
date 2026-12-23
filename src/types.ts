export interface VaultInfo {
  root: string;
  note_count: number;
}

export interface IndexedNote {
  path: string;
  title: string;
  size_bytes: number;
  modified_unix: number;
}

export interface SearchHit {
  path: string;
  title: string;
  snippet: string;
}

export interface TagCount {
  tag: string;
  count: number;
}

export interface LinkEntry {
  note_path: string;
  target_raw: string;
  target_path: string | null;
  context?: string | null;
}

export interface NoteLinks {
  note_path: string;
  outgoing: LinkEntry[];
  backlinks: LinkEntry[];
}

export interface DailyNoteResult {
  path: string;
  created: boolean;
}

export type ThemeMode = "dark" | "light";

export interface ThemePalette {
  ribbon_bg: string;
  bg: string;
  bg_elev: string;
  bg_hover: string;
  bg_active: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  accent_bright: string;
  tag: string;
  hl_keyword: string;
  hl_string: string;
  hl_comment: string;
  hl_number: string;
  hl_fn: string;
  hl_type: string;
}

export interface ThemeTypography {
  font_sans: string;
  font_mono: string;
  font_size: number;
  line_height: number;
  border_radius: number;
}

export interface ThemeConfig {
  name: string;
  mode: ThemeMode;
  dark: ThemePalette;
  light: ThemePalette;
  typography: ThemeTypography;
}

export interface GraphNode {
  id: string;
  title: string;
  x: number;
  y: number;
  degree: number;
}

export interface GraphEdge {
  source: string;
  target: string;
}

export interface GraphSnapshot {
  width: number;
  height: number;
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface MentionHit {
  note_path: string;
  title: string;
  line_number: number;
  matched_text: string;
  snippet: string;
}

export interface HeadingItem {
  level: number;
  text: string;
  line: number;
}

export interface Bookmarks {
  notes: string[];
  searches: string[];
}

export interface TemplateInfo {
  path: string;
  name: string;
}

export interface FrontmatterProperty {
  key: string;
  value: string;
}
