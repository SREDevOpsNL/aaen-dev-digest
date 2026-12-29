import PQueue from 'p-queue';
import type {
  ContextAttachmentEntry,
  ContextAttachmentInput,
  ContextAttachments,
  ContextFilePreview,
  ContextInheritedEntry,
  ContextListing,
  ContextRepoState,
  RepoRef,
} from '@devdigest/shared';
import type { Tx } from '../../db/client.js';
import type { Container } from '../../platform/container.js';
import { AppError, NotFoundError } from '../../platform/errors.js';
import {
  buildCandidates,
  byNameThenId,
  mergeCandidates,
  type AttachedDoc,
  type ContextCandidate,
} from './candidates.js';
import { READ_CONCURRENCY, TOKEN_CACHE_SIZE } from './constants.js';
import { decodeDocument, documentEntries, listDocuments, type DocumentEntry } from './discovery.js';
import { githubBlobUrl } from './github-url.js';
import { ContextRepository, type OwnerKind } from './repository.js';
import { countDocumentTokens } from './tokens.js';

interface RepoRecord extends RepoRef {
  id: string;
  fullName: string;
}

type RepoStatus =
  | { state: 'ready'; commitSha: string }
  | { state: Exclude<ContextRepoState, 'ready'>; commitSha: null };

const NOT_READY = { state: 'unavailable', commitSha: null } as const;

/** Documents of one repository at its current `HEAD`, by path (not capped). */
type RepoDocuments = { sha: string; byPath: Map<string, DocumentEntry> };

export class ProjectContextService {
  private readonly repository: ContextRepository;
  /** Token count per blob id; null = not UTF-8 text. A blob never changes. */
  private readonly tokenCache = new Map<string, number | null>();

  constructor(private container: Container) {
    this.repository = new ContextRepository(container.db);
  }

  // ---- listing and preview --------------------------------------------------

  async listing(workspaceId: string, repoId: string): Promise<ContextListing> {
    const repo = await this.ownedRepo(workspaceId, repoId);
    const status = await this.repoStatus(workspaceId, repo);
    const lastSynced = await this.repository.lastSyncedAt(workspaceId, repo.id);
    const empty: ContextListing = {
      repo_id: repo.id,
      state: status.state,
      commit_sha: null,
      last_synced_at: lastSynced?.toISOString() ?? null,
      docs: [],
      not_attachable: [],
      not_listed_count: 0,
      totals: { files: 0, tokens: 0 },
    };
    if (status.state !== 'ready') return empty;
    const sha = status.commitSha;

    let listed: DocumentEntry[];
    let notListedCount: number;
    let tokens: (number | null)[];
    try {
      ({ listed, notListedCount } = listDocuments(await this.container.git.listFilesAt(repo, sha)));
      const queue = new PQueue({ concurrency: READ_CONCURRENCY });
      tokens = (await queue.addAll(
        listed.map((entry) => async () => (entry.tooLarge ? null : this.tokensOf(repo, sha, entry))),
      )) as (number | null)[];
    } catch {
      return { ...empty, state: 'unavailable' };
    }

    const usedBy = await this.repository.usedBy(workspaceId, repo.id);
    const docs: ContextListing['docs'] = [];
    const notAttachable: ContextListing['not_attachable'] = [];
    listed.forEach((entry, i) => {
      const count = tokens[i];
      if (count === null || count === undefined) {
        const reason = entry.tooLarge ? 'too_large' : 'not_text';
        notAttachable.push({ path: entry.path, reason, size_bytes: entry.size });
        return;
      }
      docs.push({
        path: entry.path,
        tokens: count,
        github_url: githubBlobUrl(repo.owner, repo.name, sha, entry.path),
        used_by: usedBy.get(entry.path) ?? { agents: [], skills: [] },
      });
    });
    return {
      ...empty,
      commit_sha: sha,
      docs,
      not_attachable: notAttachable,
      not_listed_count: notListedCount,
      totals: { files: docs.length, tokens: docs.reduce((sum, d) => sum + d.tokens, 0) },
    };
  }

  /** Only a path of the listing at the pinned commit is ever read (AC-19). */
  async file(workspaceId: string, repoId: string, path: string): Promise<ContextFilePreview> {
    const repo = await this.ownedRepo(workspaceId, repoId);
    const status = await this.repoStatus(workspaceId, repo);
    if (status.state !== 'ready') throw new NotFoundError('The repository clone is not available');
    const sha = status.commitSha;
    const { listed } = listDocuments(await this.container.git.listFilesAt(repo, sha));
    const entry = listed.find((d) => d.path === path);
    if (!entry) throw new NotFoundError('Document not found', { commit_sha: sha });
    const body = entry.tooLarge ? null : decodeDocument(await this.container.git.readFileAt(repo, sha, path));
    if (body === null) {
      throw new AppError('not_attachable', 'This file is too large or is not UTF-8 text', 422, {
        reason: entry.tooLarge ? 'too_large' : 'not_text',
      });
    }
    return {
      path,
      commit_sha: sha,
      body,
      tokens: countDocumentTokens(this.container.tokenizer, body),
      github_url: githubBlobUrl(repo.owner, repo.name, sha, path),
    };
  }

  // ---- attachments ----------------------------------------------------------

  async attachments(workspaceId: string, kind: OwnerKind, ownerId: string): Promise<ContextAttachments> {
    if (!(await this.repository.ownerExists(workspaceId, kind, ownerId))) throw ownerNotFound(kind);
    const rows = await this.repository.docs(workspaceId, kind, ownerId);
    const skills = kind === 'agent' ? await this.enabledSkillDocs(workspaceId, ownerId) : [];
    const repos = await this.container.reposRepo.list(workspaceId);

    const statuses = new Map<string, RepoStatus>();
    const documents = new Map<string, RepoDocuments>();
    const used = new Set([...rows, ...skills.flatMap((s) => s.docs)].map((d) => d.repoId));
    for (const repo of repos) {
      let status = await this.repoStatus(workspaceId, repo);
      if (status.state === 'ready' && used.has(repo.id)) {
        try {
          const entries = documentEntries(await this.container.git.listFilesAt(repo, status.commitSha));
          documents.set(repo.id, { sha: status.commitSha, byPath: new Map(entries.map((e) => [e.path, e])) });
        } catch {
          status = NOT_READY;
        }
      }
      statuses.set(repo.id, status);
    }
    const byId = new Map(repos.map((r) => [r.id, r]));
    const lookup = async (repoId: string, path: string) => {
      const found = documents.get(repoId);
      const entry = found?.byPath.get(path);
      if (!found || !entry) return { present: false, tokens: null };
      const tokens = entry.tooLarge
        ? null
        : await this.tokensOf(byId.get(repoId)!, found.sha, entry).catch(() => null);
      return { present: true, tokens };
    };

    const entries: ContextAttachmentEntry[] = [];
    for (const row of rows) {
      entries.push({ repo_id: row.repoId, path: row.path, position: row.position, ...(await lookup(row.repoId, row.path)) });
    }
    // What a run would take from skills: the same first-occurrence rule (AC-41),
    // so a document is not listed twice and totals match a run.
    const skillNames = new Map(skills.map((s) => [s.skillId, s.skillName]));
    const inherited: ContextInheritedEntry[] = [];
    for (const repoId of new Set(skills.flatMap((s) => s.docs.map((d) => d.repoId)))) {
      for (const { path, source } of buildCandidates(repoId, rows, skills)) {
        if (source === 'agent') continue;
        const skillId = source.slice('skill:'.length);
        inherited.push({
          repo_id: repoId,
          path,
          skill_id: skillId,
          skill_name: skillNames.get(skillId)!,
          ...(await lookup(repoId, path)),
        });
      }
    }

    const budget = this.container.config.projectContext;
    return {
      entries,
      inherited,
      repos: repos.map((repo) => {
        const status = statuses.get(repo.id)!;
        return { repo_id: repo.id, full_name: repo.fullName, state: status.state, commit_sha: status.commitSha };
      }),
      budget: { total_tokens: budget.totalTokens, per_document_tokens: budget.perDocumentTokens },
    };
  }

  /**
   * Replace the owner's ordered list in one transaction. The owner row is
   * locked first, so of two overlapping saves the later one wins (AC-30, 38).
   * Only entries not already stored are checked against `HEAD` (AC-32), and
   * nothing here touches a version (AC-35).
   *
   * Those checks run before the transaction, so git is not read under the lock.
   * Only an entry that a concurrent save removed in between is checked inside.
   */
  async save(
    workspaceId: string,
    kind: OwnerKind,
    ownerId: string,
    input: readonly ContextAttachmentInput[],
  ): Promise<ContextAttachments> {
    const next = input.map((d) => ({ repoId: d.repo_id.toLowerCase(), path: d.path }));
    const key = (d: AttachedDoc) => JSON.stringify([d.repoId, d.path]);
    const addedTo = (stored: readonly AttachedDoc[]) => {
      const kept = new Set(stored.map(key));
      return next.filter((d) => !kept.has(key(d)));
    };
    const repoIds = [...new Set(next.map((d) => d.repoId))];

    if (!(await this.repository.ownerExists(workspaceId, kind, ownerId))) throw ownerNotFound(kind);
    const repos = await this.workspaceRepos(workspaceId, repoIds);
    const added = addedTo(await this.repository.docs(workspaceId, kind, ownerId));
    await this.assertAllAttachable(repos, added);
    const checked = new Set(added.map(key));

    await this.repository.transaction(async (tx) => {
      if (!(await this.repository.lockOwner(tx, workspaceId, kind, ownerId))) throw ownerNotFound(kind);
      // Through `tx` only: a second pool connection here could deadlock with lock waiters.
      const current = await this.workspaceRepos(workspaceId, repoIds, tx);
      const stored = await this.repository.docs(workspaceId, kind, ownerId, tx);
      await this.assertAllAttachable(
        current,
        addedTo(stored).filter((d) => !checked.has(key(d))),
      );
      await this.repository.replaceDocs(tx, workspaceId, kind, ownerId, next);
    });
    return this.attachments(workspaceId, kind, ownerId);
  }

  // ---- review runs ----------------------------------------------------------

  /** What a run of this agent on a PR of `repoId` considers, in order (AC-41, 42). */
  async candidatesForRun(workspaceId: string, agentId: string, repoId: string): Promise<ContextCandidate[]> {
    const own = await this.repository.docs(workspaceId, 'agent', agentId);
    const skills = await this.enabledSkillDocs(workspaceId, agentId);
    return buildCandidates(repoId, own, skills);
  }

  /**
   * What a PR Brief of a PR of `repoId` considers: the documents of every enabled
   * agent of the workspace and of its enabled skills (SPEC-07 AC-33).
   */
  async candidatesForEnabledAgents(workspaceId: string, repoId: string): Promise<ContextCandidate[]> {
    const agents = (await this.container.agentsRepo.listEnabled(workspaceId)).sort(byNameThenId);
    const lists: ContextCandidate[][] = [];
    for (const agent of agents) lists.push(await this.candidatesForRun(workspaceId, agent.id, repoId));
    return mergeCandidates(lists);
  }

  // ---- internals ------------------------------------------------------------

  /** The documents of the agent's globally enabled skills, in skill link order (AC-41, 42). */
  private async enabledSkillDocs(workspaceId: string, agentId: string) {
    const links = await this.container.agentsRepo.enabledSkillsForPrompt(agentId);
    const rows = await this.repository.skillDocs(
      workspaceId,
      links.map((l) => l.skill.id),
    );
    return links.map(({ skill }) => ({
      skillId: skill.id,
      skillName: skill.name,
      docs: rows.filter((r) => r.skillId === skill.id),
    }));
  }

  /** The repositories by id; a 404 if any is not one of the workspace's (AC-36). */
  private async workspaceRepos(
    workspaceId: string,
    ids: readonly string[],
    tx?: Tx,
  ): Promise<Map<string, RepoRecord>> {
    const repos = await this.repository.reposByIds(workspaceId, ids, tx);
    const byId = new Map(repos.map((r) => [r.id, r]));
    if (ids.some((id) => !byId.has(id))) throw new NotFoundError('Repo not found');
    return byId;
  }

  private async assertAllAttachable(
    repos: ReadonlyMap<string, RepoRecord>,
    docs: readonly AttachedDoc[],
  ): Promise<void> {
    for (const repoId of new Set(docs.map((d) => d.repoId))) {
      await this.assertAttachable(
        repos.get(repoId)!,
        docs.filter((d) => d.repoId === repoId),
      );
    }
  }

  private async ownedRepo(workspaceId: string, repoId: string): Promise<RepoRecord> {
    const repo = await this.container.reposRepo.getById(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repo not found');
    return repo;
  }

  private async repoStatus(workspaceId: string, repo: RepoRecord): Promise<RepoStatus> {
    const clone = await this.repository.newestCloneStatus(workspaceId, repo.id);
    if (clone === 'queued' || clone === 'running') return { state: 'cloning', commitSha: null };
    if (clone === 'failed') return NOT_READY;
    try {
      return { state: 'ready', commitSha: await this.container.git.currentHead(repo) };
    } catch {
      return NOT_READY;
    }
  }

  private async assertAttachable(repo: RepoRecord, docs: readonly { repoId: string; path: string }[]): Promise<void> {
    let sha: string;
    let listed: Map<string, DocumentEntry>;
    try {
      sha = await this.container.git.currentHead(repo);
      listed = new Map(
        documentEntries(await this.container.git.listFilesAt(repo, sha)).map((d) => [d.path, d]),
      );
    } catch {
      throw new AppError('clone_unavailable', 'The repository clone cannot be read', 422, { repo_id: repo.id });
    }
    for (const { path } of docs) {
      const entry = listed.get(path);
      if (!entry) {
        throw new AppError('path_not_found', `Not a document at ${sha.slice(0, 7)}: ${path}`, 422, {
          repo_id: repo.id,
          path,
        });
      }
      if (entry.tooLarge || (await this.tokensOf(repo, sha, entry)) === null) {
        throw new AppError('not_attachable', `Too large or not UTF-8 text: ${path}`, 422, {
          repo_id: repo.id,
          path,
        });
      }
    }
  }

  /** Tokens of the full body at the commit (AC-22); null when it is not text. */
  private async tokensOf(repo: RepoRef, sha: string, entry: DocumentEntry): Promise<number | null> {
    const cached = this.tokenCache.get(entry.oid);
    if (cached !== undefined) {
      // Re-insert: the map's order is the eviction order.
      this.tokenCache.delete(entry.oid);
      this.tokenCache.set(entry.oid, cached);
      return cached;
    }
    const body = decodeDocument(await this.container.git.readFileAt(repo, sha, entry.path));
    const tokens = body === null ? null : countDocumentTokens(this.container.tokenizer, body);
    this.tokenCache.set(entry.oid, tokens);
    if (this.tokenCache.size > TOKEN_CACHE_SIZE) this.tokenCache.delete(this.tokenCache.keys().next().value!);
    return tokens;
  }
}

function ownerNotFound(kind: OwnerKind): NotFoundError {
  return new NotFoundError(kind === 'agent' ? 'Agent not found' : 'Skill not found');
}
