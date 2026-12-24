import { z } from 'zod';

/**
 * Project Context (L05, SPEC-06): a repository's Markdown documents at one
 * pinned commit, and the ordered lists of them attached to agents and skills.
 */

export const ContextRepoState = z.enum(['ready', 'cloning', 'unavailable']);
export type ContextRepoState = z.infer<typeof ContextRepoState>;

/** Why a candidate document was not put into the prompt. */
export const ContextSkipReason = z.enum([
  'missing',
  'too_large',
  'not_text',
  'empty',
  'over_document_budget',
  'over_total_budget',
  'unavailable',
]);
export type ContextSkipReason = z.infer<typeof ContextSkipReason>;

const NamedRef = z.object({ id: z.string(), name: z.string() });

export const ContextDocument = z.object({
  path: z.string(),
  tokens: z.number().int().nonnegative(),
  github_url: z.string(),
  used_by: z.object({ agents: z.array(NamedRef), skills: z.array(NamedRef) }),
});
export type ContextDocument = z.infer<typeof ContextDocument>;

export const ContextNotAttachable = z.object({
  path: z.string(),
  reason: z.enum(['too_large', 'not_text']),
  size_bytes: z.number().int().nonnegative(),
});
export type ContextNotAttachable = z.infer<typeof ContextNotAttachable>;

/** `GET /repos/:id/context`. */
export const ContextListing = z.object({
  repo_id: z.string(),
  state: ContextRepoState,
  commit_sha: z.string().nullable(),
  /** When the newest successful clone or resync of the repository finished. */
  last_synced_at: z.string().nullable(),
  docs: z.array(ContextDocument),
  not_attachable: z.array(ContextNotAttachable),
  not_listed_count: z.number().int().nonnegative(),
  totals: z.object({ files: z.number().int().nonnegative(), tokens: z.number().int().nonnegative() }),
});
export type ContextListing = z.infer<typeof ContextListing>;

/** `GET /repos/:id/context/file?path=`. */
export const ContextFilePreview = z.object({
  path: z.string(),
  commit_sha: z.string(),
  body: z.string(),
  tokens: z.number().int().nonnegative(),
  github_url: z.string(),
});
export type ContextFilePreview = z.infer<typeof ContextFilePreview>;

export const ContextFileQuery = z.object({ path: z.string().min(1).max(4096) });
export type ContextFileQuery = z.infer<typeof ContextFileQuery>;

export const ContextAttachmentInput = z.object({
  repo_id: z.string().uuid(),
  path: z.string().min(1).max(4096),
});
export type ContextAttachmentInput = z.infer<typeof ContextAttachmentInput>;

/** `PUT /agents/:id/context` and `/skills/:id/context`: the whole ordered list. */
export const PutContextBody = z.object({
  docs: z
    .array(ContextAttachmentInput)
    .max(20)
    .refine(
      (docs) => new Set(docs.map((d) => JSON.stringify([d.repo_id.toLowerCase(), d.path]))).size === docs.length,
      { message: 'A document can be attached only once' },
    ),
});
export type PutContextBody = z.infer<typeof PutContextBody>;

export const ContextAttachmentEntry = z.object({
  repo_id: z.string(),
  path: z.string(),
  position: z.number().int().nonnegative(),
  /** Whether the path is listed at the repository's current `HEAD`. */
  present: z.boolean(),
  tokens: z.number().int().nonnegative().nullable(),
});
export type ContextAttachmentEntry = z.infer<typeof ContextAttachmentEntry>;

/** A document an agent receives through a globally enabled linked skill. */
export const ContextInheritedEntry = z.object({
  repo_id: z.string(),
  path: z.string(),
  skill_id: z.string(),
  skill_name: z.string(),
  present: z.boolean(),
  tokens: z.number().int().nonnegative().nullable(),
});
export type ContextInheritedEntry = z.infer<typeof ContextInheritedEntry>;

export const ContextAttachmentRepo = z.object({
  repo_id: z.string(),
  full_name: z.string(),
  state: ContextRepoState,
  commit_sha: z.string().nullable(),
});
export type ContextAttachmentRepo = z.infer<typeof ContextAttachmentRepo>;

/** `GET` and `PUT` response of an agent's or skill's list. */
export const ContextAttachments = z.object({
  entries: z.array(ContextAttachmentEntry),
  /** Empty for skills. */
  inherited: z.array(ContextInheritedEntry),
  repos: z.array(ContextAttachmentRepo),
  budget: z.object({
    total_tokens: z.number().int().positive(),
    per_document_tokens: z.number().int().positive(),
  }),
});
export type ContextAttachments = z.infer<typeof ContextAttachments>;
