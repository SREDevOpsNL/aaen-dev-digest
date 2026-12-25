import type { GitTreeEntry } from '@devdigest/shared';
import {
  EXCLUDED_DIRECTORIES,
  EXCLUDED_PATH_PREFIX,
  MAX_DOCUMENT_BYTES,
  MAX_LISTED_DOCUMENTS,
} from './constants.js';

/** Which entries of a commit's tree are documents, and whether their bytes are text. Pure. */

export interface DocumentEntry {
  path: string;
  oid: string;
  size: number;
  /** Over the size cap: not attachable, and not to be read. */
  tooLarge: boolean;
}

const excluded = new Set<string>(EXCLUDED_DIRECTORIES);

function isExcluded(path: string): boolean {
  if (path.startsWith(EXCLUDED_PATH_PREFIX) || path.includes(`/${EXCLUDED_PATH_PREFIX}`)) return true;
  // Directory segments only: a file may be called `dist`.
  return path.split('/').slice(0, -1).some((segment) => excluded.has(segment));
}

/** Every Markdown document of the tree (regular files only), in byte order of the path. */
export function documentEntries(entries: readonly GitTreeEntry[]): DocumentEntry[] {
  return entries
    .filter(
      (e) =>
        e.type === 'blob' &&
        (e.mode === '100644' || e.mode === '100755') &&
        /\.md$/i.test(e.path) &&
        // A name that is not UTF-8 is decoded lossily and could not be read back.
        !e.path.includes('\uFFFD') &&
        !isExcluded(e.path),
    )
    .map((e) => ({ path: e.path, oid: e.oid, size: e.size ?? 0, tooLarge: (e.size ?? 0) > MAX_DOCUMENT_BYTES }))
    .sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)));
}

/** The listing: the first documents in path order, and how many were left out (AC-8). */
export function listDocuments(entries: readonly GitTreeEntry[]): {
  listed: DocumentEntry[];
  notListedCount: number;
} {
  const all = documentEntries(entries);
  return {
    listed: all.slice(0, MAX_LISTED_DOCUMENTS),
    notListedCount: Math.max(0, all.length - MAX_LISTED_DOCUMENTS),
  };
}

// `ignoreBOM` keeps a byte-order mark, so the text stays equal to the committed bytes.
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** The document's text, or null when it is not UTF-8 text (invalid bytes or a NUL). */
export function decodeDocument(bytes: Uint8Array): string | null {
  if (bytes.includes(0)) return null;
  try {
    return utf8.decode(bytes);
  } catch {
    return null;
  }
}
