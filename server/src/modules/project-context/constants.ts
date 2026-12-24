/** Caps and discovery rules of Project Context (SPEC-06). Token budgets live in platform/config.ts. */

/** Documents listed per commit, in path order (AC-8). */
export const MAX_LISTED_DOCUMENTS = 500;

/** A larger file is not attachable and is never read (AC-7). */
export const MAX_DOCUMENT_BYTES = 256 * 1024;

/** Attachments per agent or skill, across all repositories (AC-34); `PutContextBody` enforces it. */
export const MAX_ATTACHMENTS = 20;

/** Directories excluded at any depth (AC-2). */
export const EXCLUDED_DIRECTORIES = ['node_modules', 'vendor', 'dist', '.next'] as const;

/** Nested checkouts of agent worktrees are excluded too (AC-2). */
export const EXCLUDED_PATH_PREFIX = '.claude/worktrees/';

/**
 * A run of letters, punctuation or whitespace over this many UTF-8 bytes is
 * token-counted in slices of at most this size. Measured for a 256 KiB
 * document: 0.6–0.8 s for most long-run content, about 0.9 s at worst (runs
 * just over the size). A larger size costs more time.
 */
export const LONG_PIECE_BYTES = 16;

/** Parallel blob reads while listing and loading. */
export const READ_CONCURRENCY = 8;

/** Token counts kept by blob id, so a warm listing reads nothing. */
export const TOKEN_CACHE_SIZE = 5000;
