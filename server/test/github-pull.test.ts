/**
 * The real GitHub adapter with `fetch` replaced: nothing leaves the process.
 * The PR read asks for no issue, and after an abort no read starts again.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OctokitGitHubClient } from '../src/adapters/github/octokit.js';
import { withRetry } from '../src/platform/resilience.js';

const REPO = { owner: 'acme', name: 'payments-api' };

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

const pull = (body: string) => ({
  number: 7,
  title: 'Add limiter',
  user: { login: 'dev' },
  head: { ref: 'feat/rl', sha: 'sha-1' },
  base: { ref: 'main' },
  state: 'open',
  merged_at: null,
  additions: 1,
  deletions: 0,
  changed_files: 1,
  created_at: '2026-06-01T00:00:00Z',
  updated_at: '2026-06-01T01:00:00Z',
  body,
});

/** Replace global `fetch`; returns the requested URLs, in order. */
function fakeFetch(answer: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const urls: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    urls.push(String(url));
    return answer(String(url), init);
  });
  return urls;
}

const githubReply = (body: string) => (url: string) => {
  if (url.includes('/pulls/7/files')) {
    return json([{ filename: 'a.ts', additions: 1, deletions: 0, patch: '@@ -0,0 +1 @@\n+a' }]);
  }
  if (url.includes('/pulls/7/commits')) {
    return json([{ sha: 'sha-1', commit: { message: 'Add', author: { name: 'dev' } } }]);
  }
  if (url.endsWith('/pulls/7')) return json(pull(body));
  return json({ message: 'Not Found' }, 404);
};

const READS = [
  ['getPullRequest', (gh: OctokitGitHubClient, signal: AbortSignal) => gh.getPullRequest(REPO, 7, { signal })],
  ['getPullHeadSha', (gh: OctokitGitHubClient, signal: AbortSignal) => gh.getPullHeadSha(REPO, 7, { signal })],
  ['getIssue', (gh: OctokitGitHubClient, signal: AbortSignal) => gh.getIssue(REPO, 12, { signal })],
] as const;

// Octokit's throttling plugin keeps one limiter for the whole process, which
// schedules requests by `Date.now()`. A clock that steps back (WSL2 does, every
// few seconds) makes it hold the next request, so each test gets a clock later
// than every test before it.
let clock = Date.now();
beforeEach(() => {
  clock += 3_600_000;
  vi.useFakeTimers({ now: clock, shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('OctokitGitHubClient PR reads', () => {
  it.each(['Follow-up of #12.', 'This closes #12.'])(
    'getPullRequest requests no issue for the description %j',
    async (body) => {
      const urls = fakeFetch(githubReply(body));
      const detail = await new OctokitGitHubClient('test-token').getPullRequest(REPO, 7);

      expect(detail).toMatchObject({ head_sha: 'sha-1', body, files: [{ path: 'a.ts' }] });
      expect(detail.linked_issue).toBeUndefined();
      expect(urls).toHaveLength(3);
      expect(urls.filter((u) => u.includes('/issues/'))).toEqual([]);
    },
  );

  it('getPullHeadSha returns the head SHA from one request', async () => {
    const urls = fakeFetch(githubReply(''));
    await expect(new OctokitGitHubClient('test-token').getPullHeadSha(REPO, 7)).resolves.toBe('sha-1');
    expect(urls).toHaveLength(1);
  });
});

describe.each(READS)('%s after an abort', (_name, read) => {
  it('sends nothing when the signal has already fired', async () => {
    const urls = fakeFetch(githubReply(''));
    const controller = new AbortController();
    controller.abort(new Error('deadline'));

    await expect(read(new OctokitGitHubClient('test-token'), controller.signal)).rejects.toThrow('deadline');
    expect(urls).toHaveLength(0);
  });

  // Octokit reports an aborted request as status 500, which counts as retryable.
  // Both kinds of abort reason take different paths inside Octokit.
  it.each([
    ['the default AbortError', undefined],
    ['an error as reason', new Error('deadline')],
  ])('cancels the open request and starts no other one (%s)', async (_label, reason) => {
    let cancelled = false;
    const urls = fakeFetch(
      (_url, init) =>
        new Promise<Response>((_, reject) => {
          init.signal!.addEventListener('abort', () => {
            cancelled = true;
            reject(init.signal!.reason);
          });
        }),
    );
    const controller = new AbortController();
    const outcome = read(new OctokitGitHubClient('test-token'), controller.signal).then(
      () => 'resolved',
      () => 'rejected',
    );
    await vi.waitFor(() => expect(urls).toHaveLength(1));

    controller.abort(reason);
    await expect(outcome).resolves.toBe('rejected');
    await vi.advanceTimersByTimeAsync(120_000);
    expect(cancelled).toBe(true);
    expect(urls).toHaveLength(1);
  });

  it('ends the backoff wait after a 500 and starts no other attempt', async () => {
    const urls = fakeFetch(() => json({ message: 'boom' }, 500));
    const controller = new AbortController();
    const outcome = read(new OctokitGitHubClient('test-token'), controller.signal).catch(
      (err: Error) => err.message,
    );
    await vi.waitFor(() => expect(urls).toHaveLength(1));

    controller.abort(new Error('deadline'));
    await expect(outcome).resolves.toBe('deadline');
    await vi.advanceTimersByTimeAsync(120_000);
    expect(urls).toHaveLength(1);
  });
});

describe('getPullRequest read order', () => {
  // The head SHA it reports must be the one from before files and commits.
  it('requests files and commits only after the PR metadata has arrived', async () => {
    let reply!: () => void;
    const metadata = new Promise<void>((r) => (reply = r));
    const urls = fakeFetch(async (url) => {
      if (url.endsWith('/pulls/7')) await metadata;
      return githubReply('')(url);
    });
    const paths = () => urls.map((u) => new URL(u).pathname.replace('/repos/acme/payments-api', ''));

    const reading = new OctokitGitHubClient('test-token').getPullRequest(REPO, 7);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(paths()).toEqual(['/pulls/7']);

    reply();
    await vi.advanceTimersByTimeAsync(1_000);
    await reading;
    expect(paths()).toEqual(['/pulls/7', '/pulls/7/files', '/pulls/7/commits']);
  });
});

describe('getPullRequest aborted between its requests', () => {
  it('does not request files after the signal fired during the metadata read', async () => {
    const controller = new AbortController();
    const urls = fakeFetch((url) => {
      controller.abort(new Error('deadline'));
      return githubReply('')(url);
    });
    await expect(
      new OctokitGitHubClient('test-token').getPullRequest(REPO, 7, { signal: controller.signal }),
    ).rejects.toThrow('deadline');
    // Let the abandoned read settle before counting.
    await new Promise((r) => setImmediate(r));
    expect(urls).toHaveLength(1);
  });
});

describe('withRetry signal', () => {
  const retryable = () => Object.assign(new Error('server error'), { status: 500 });

  it('checks the signal before the status of the error', async () => {
    const controller = new AbortController();
    let attempts = 0;
    const work = withRetry(
      async () => {
        attempts += 1;
        controller.abort(new Error('deadline'));
        throw retryable();
      },
      { signal: controller.signal, baseDelayMs: 1 },
    );
    await expect(work).rejects.toThrow('deadline');
    expect(attempts).toBe(1);
  });

  it('decides no retry for an error that arrived after the signal fired', async () => {
    const controller = new AbortController();
    const onRetry = vi.fn();
    const work = withRetry(
      async () => {
        controller.abort(new Error('deadline'));
        throw retryable();
      },
      { signal: controller.signal, baseDelayMs: 1, onRetry },
    );
    await expect(work).rejects.toThrow('deadline');
    expect(onRetry).not.toHaveBeenCalled();
  });

  it('without a signal still retries a 500', async () => {
    let attempts = 0;
    const work = withRetry(
      async () => {
        attempts += 1;
        if (attempts < 3) throw retryable();
        return 'ok';
      },
      { baseDelayMs: 1 },
    );
    await expect(work).resolves.toBe('ok');
    expect(attempts).toBe(3);
  });
});
