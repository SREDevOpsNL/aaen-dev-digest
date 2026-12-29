import { simpleGit, type SimpleGit } from 'simple-git';
import { join } from 'node:path';
import { mkdir, readFile, access, rm } from 'node:fs/promises';
import { constants } from 'node:fs';
import type {
  GitClient,
  RepoRef,
  CloneOptions,
  UnifiedDiff,
  BlameLine,
  GitCommit,
  GitTreeEntry,
} from '@devdigest/shared';
import { parseUnifiedDiff } from './diff-parser.js';
import { GitPathNotFoundError } from './errors.js';

/** A full commit id (SHA-1 or SHA-256); nothing else is passed to git as a revision. */
const FULL_SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;

/** Modes of a regular file; `120000` is a symlink and `160000` a submodule. */
const REGULAR_FILE_MODES = new Set(['100644', '100755']);

/** How many `(repo, commit)` trees `readFileAt` keeps; a commit's tree never changes. */
const TREE_CACHE_SIZE = 8;

/**
 * Depth fetched by `sync()`. Deeper than the shallow clone (CLONE_DEPTH=1) so the
 * previously-indexed sha is usually reachable, keeping the resync diff incremental;
 * when it isn't, the indexer falls back to a full reindex.
 */
const RESYNC_FETCH_DEPTH = 50;

/**
 * Depths tried by `fetchPullHead` until the merge base is reliable. The first is
 * not below RESYNC_FETCH_DEPTH: `fetch --depth` can also shorten history.
 */
const PULL_FETCH_DEPTHS = [RESYNC_FETCH_DEPTH, 250, 1000];

/** A PR fetch that prints nothing for this long is killed. */
const PULL_FETCH_TIMEOUT_MS = 60_000;

/** A branch name that is safe inside a refspec. */
const BRANCH_NAME = /^(?!.*\.\.)[^\s:*?[\\^~]+$/;

/**
 * GitClient over simple-git. Repos clone to
 * `<cloneDir>/<owner>/<repo>`. We NEVER execute repo code — only git ops.
 */
export class SimpleGitClient implements GitClient {
  constructor(private cloneDir: string) {
    // Force non-interactive auth so an unauthenticated/private clone fails in
    // ~1s with a clear error instead of hanging on a credential prompt until the
    // job timeout. Set on process.env (inherited by git subprocesses) rather
    // than via simple-git's .env(), which inspects and rejects vars like
    // PAGER/EDITOR present in the shell environment.
    process.env.GIT_TERMINAL_PROMPT ??= '0';
    process.env.GCM_INTERACTIVE ??= 'never';
  }

  clonePathFor(repo: RepoRef): string {
    return join(this.cloneDir, repo.owner, repo.name);
  }

  private git(repo: RepoRef): SimpleGit {
    return simpleGit(this.clonePathFor(repo));
  }

  private async exists(path: string): Promise<boolean> {
    try {
      await access(path, constants.F_OK);
      return true;
    } catch {
      return false;
    }
  }

  private readonly locks = new Map<string, Promise<unknown>>();

  /**
   * One history-changing operation per clone at a time: two concurrent shallow
   * fetches fail on `.git/shallow`.
   */
  private locked<T>(repo: RepoRef, fn: () => Promise<T>): Promise<T> {
    const key = this.clonePathFor(repo);
    const run = (this.locks.get(key) ?? Promise.resolve()).then(fn, fn);
    this.locks.set(key, run.catch(() => undefined));
    return run;
  }

  async clone(repo: RepoRef, url: string, opts?: CloneOptions): Promise<{ path: string }> {
    const dest = this.clonePathFor(repo);
    await mkdir(join(this.cloneDir, repo.owner), { recursive: true });
    if (await this.exists(join(dest, '.git'))) {
      // already cloned → fetch latest
      await this.locked(repo, async () => simpleGit(dest).fetch());
      return { path: dest };
    }
    // A prior clone may have timed out mid-write, leaving a partial dir without
    // a .git — git clone refuses a non-empty dest, so clear it first.
    if (await this.exists(dest)) await rm(dest, { recursive: true, force: true });
    const args: string[] = [];
    if (opts?.depth) args.push('--depth', String(opts.depth));
    if (opts?.branch) args.push('--branch', opts.branch);
    await simpleGit(this.cloneDir).clone(url, dest, args);
    return { path: dest };
  }

  async fetchPullHead(
    repo: RepoRef,
    n: number,
    { baseBranch, headSha, signal }: { baseBranch: string; headSha: string; signal?: AbortSignal },
  ): Promise<{ baseSha: string }> {
    assertFullSha(headSha);
    if (!Number.isInteger(n) || n <= 0) throw new Error('Expected a PR number');
    if (!BRANCH_NAME.test(baseBranch)) throw new Error('Expected a branch name');
    const path = this.clonePathFor(repo);
    // Without its own `.git`, git would search parent directories and fetch into
    // whichever repository contains the clone directory.
    if (!(await this.exists(join(path, '.git')))) throw new Error('No local clone of the repository');

    return this.locked(repo, async () => {
      // It may have waited for the lock longer than its caller did.
      signal?.throwIfAborted();
      const g = simpleGit(path, { timeout: { block: PULL_FETCH_TIMEOUT_MS }, ...(signal ? { abort: signal } : {}) });
      const git = (...args: string[]) => g.raw([`--git-dir=${join(path, '.git')}`, ...args]);
      const baseRef = `refs/devdigest/pull/${n}/base`;
      // `+`: a force-pushed PR (or a rewritten base) must still update the ref.
      const refspecs = [
        `+refs/heads/${baseBranch}:${baseRef}`,
        `+refs/pull/${n}/head:refs/devdigest/pull/${n}/head`,
      ];
      const shallow = (await git('rev-parse', '--is-shallow-repository')).trim() === 'true';
      let problem = '';
      // A full clone is never given `--depth`, which would truncate it.
      for (const depth of shallow ? PULL_FETCH_DEPTHS : [null]) {
        await git(
          'fetch',
          '--no-tags',
          '--no-recurse-submodules',
          ...(depth ? [`--depth=${depth}`] : []),
          'origin',
          ...refspecs,
        );
        const baseSha = (await git('rev-parse', baseRef)).trim();
        // `--quiet` commands that find nothing print nothing.
        if (!(await git('rev-parse', '--verify', '--quiet', `${headSha}^{commit}`)).trim()) {
          problem = 'The stored head commit is not in the fetched PR (was it force-pushed? refresh the PR)';
          continue;
        }
        if (await this.hasReliableMergeBase(path, git, baseSha, headSha)) return { baseSha };
        problem = 'No reliable merge base within the fetched history';
      }
      throw new Error(problem);
    });
  }

  /**
   * In a shallow clone git may find no merge base, or an older one than the real
   * one, which would put base-branch changes into the diff. The answer is exact
   * when no commit between the two tips and the merge base is a shallow boundary.
   */
  private async hasReliableMergeBase(
    path: string,
    git: (...args: string[]) => Promise<string>,
    base: string,
    head: string,
  ): Promise<boolean> {
    const mergeBase = (await git('merge-base', base, head)).trim();
    if (!mergeBase) return false;
    const shallowFile = join(path, '.git', 'shallow');
    if (!(await this.exists(shallowFile))) return true;
    const boundary = new Set((await readFile(shallowFile, 'utf8')).split('\n').filter(Boolean));
    const outside = await git('rev-list', base, head, `^${mergeBase}`);
    return !outside.split('\n').some((commit) => boundary.has(commit));
  }

  async sync(repo: RepoRef, branch: string): Promise<{ head: string }> {
    // Resync the read-only mirror to upstream. A bare `fetch` only moves
    // `origin/<branch>`, so we `reset --hard` to advance local HEAD + worktree —
    // safe here because we never commit to or run code from the clone.
    // Fetch a bounded depth (> the shallow CLONE_DEPTH) so the prior indexed sha
    // is usually reachable for an incremental diff; the indexer falls back to a
    // full reindex when it isn't.
    return this.locked(repo, async () => {
      const g = this.git(repo);
      await g.fetch(['origin', branch, '--depth', String(RESYNC_FETCH_DEPTH)]);
      await g.reset(['--hard', `origin/${branch}`]);
      return { head: (await g.revparse(['HEAD'])).trim() };
    });
  }

  async currentHead(repo: RepoRef): Promise<string> {
    return (await this.git(repo).revparse(['HEAD'])).trim();
  }

  async diff(repo: RepoRef, base: string, head: string): Promise<UnifiedDiff> {
    // The flags keep user git config from changing the format the parser reads.
    const raw = await this.git(repo).raw([
      `--git-dir=${join(this.clonePathFor(repo), '.git')}`,
      '-c',
      'core.quotePath=false',
      'diff',
      '--no-color',
      '--no-ext-diff',
      '--no-textconv',
      '--src-prefix=a/',
      '--dst-prefix=b/',
      `${base}...${head}`,
      '--',
    ]);
    return parseUnifiedDiff(raw);
  }

  /**
   * `git diff --name-only base..head` — used by the incremental indexer to
   * pick the file set that changed since `last_indexed_sha`. Two-dot is
   * intentional (commits reachable from `head` but not `base`), unlike the
   * three-dot symmetric form `diff()` uses for review diffs.
   */
  async diffNameOnly(repo: RepoRef, base: string, head: string): Promise<string[]> {
    if (base === head) return [];
    const raw = await this.git(repo).raw(['diff', '--name-only', `${base}..${head}`]);
    return raw
      .split('\n')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
  }

  async blame(repo: RepoRef, path: string): Promise<BlameLine[]> {
    const raw = await this.git(repo).raw(['blame', '--line-porcelain', path]);
    return parseBlamePorcelain(raw);
  }

  async log(repo: RepoRef, path?: string): Promise<GitCommit[]> {
    const log = await this.git(repo).log(path ? { file: path } : undefined);
    return log.all.map((c) => ({
      sha: c.hash,
      message: c.message,
      author: c.author_name,
      date: c.date,
    }));
  }

  async readFile(repo: RepoRef, path: string): Promise<string> {
    return readFile(join(this.clonePathFor(repo), path), 'utf8');
  }

  async listFilesAt(repo: RepoRef, sha: string): Promise<GitTreeEntry[]> {
    assertFullSha(sha);
    // `--git-dir` stops git from searching parent directories: a clone without
    // its own `.git` must fail, not list whichever repository contains it.
    const raw = await this.git(repo).raw([
      `--git-dir=${join(this.clonePathFor(repo), '.git')}`,
      'ls-tree',
      '-r',
      '-z',
      '--long',
      '--full-tree',
      sha,
    ]);
    return parseLsTree(raw);
  }

  private readonly trees = new Map<string, Promise<Map<string, GitTreeEntry>>>();

  private tree(repo: RepoRef, sha: string): Promise<Map<string, GitTreeEntry>> {
    const key = `${this.clonePathFor(repo)}@${sha}`;
    let tree = this.trees.get(key);
    if (tree) this.trees.delete(key);
    else {
      tree = this.listFilesAt(repo, sha).then((entries) => new Map(entries.map((e) => [e.path, e])));
      // A failed listing is not cached.
      tree.catch(() => this.trees.delete(key));
    }
    this.trees.set(key, tree);
    if (this.trees.size > TREE_CACHE_SIZE) this.trees.delete(this.trees.keys().next().value!);
    return tree;
  }

  async readFileAt(repo: RepoRef, sha: string, path: string): Promise<Buffer> {
    assertFullSha(sha);
    // Only a listed regular file is ever passed to `git show`.
    const entry = (await this.tree(repo, sha)).get(path);
    if (!entry || entry.type !== 'blob' || !REGULAR_FILE_MODES.has(entry.mode)) {
      throw new GitPathNotFoundError(path, sha);
    }
    return this.git(repo).showBuffer([`${sha}:${path}`]);
  }
}

function assertFullSha(sha: string): void {
  if (!FULL_SHA.test(sha)) throw new Error('Expected a full commit id');
}

/** `<mode> <type> <oid> <size>\t<path>\0` records; the size of a submodule is `-`. */
function parseLsTree(raw: string): GitTreeEntry[] {
  const entries: GitTreeEntry[] = [];
  for (const record of raw.split('\0')) {
    const tab = record.indexOf('\t');
    if (tab < 0) continue;
    const [mode, type, oid, size] = record.slice(0, tab).split(/ +/);
    entries.push({
      path: record.slice(tab + 1),
      mode: mode!,
      type: type as GitTreeEntry['type'],
      oid: oid!,
      size: size === '-' ? null : Number(size),
    });
  }
  return entries;
}

function parseBlamePorcelain(raw: string): BlameLine[] {
  const out: BlameLine[] = [];
  const lines = raw.split('\n');
  let sha = '';
  let author = '';
  let date = '';
  let summary = '';
  let lineNo = 0;
  for (const line of lines) {
    const header = line.match(/^([0-9a-f]{40})\s+\d+\s+(\d+)/);
    if (header) {
      sha = header[1]!;
      lineNo = Number(header[2]);
    } else if (line.startsWith('author ')) author = line.slice(7);
    else if (line.startsWith('author-time '))
      date = new Date(Number(line.slice(12)) * 1000).toISOString();
    else if (line.startsWith('summary ')) summary = line.slice(8);
    else if (line.startsWith('\t')) {
      out.push({ line: lineNo, sha, author, date, summary });
    }
  }
  return out;
}
