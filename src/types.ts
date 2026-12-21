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
