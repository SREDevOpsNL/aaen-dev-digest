let lastStartMs = 0;

/**
 * Start time of an attempt, strictly increasing within this process. Writers
 * that keep the attempt which started last (the intent cache, the PR snapshot)
 * order by it, so it must not follow the wall clock backwards: an NTP step, a
 * VM resume or WSL2's periodic clock jumps would otherwise let an older attempt
 * overwrite a newer one. Two attempts never share a stamp either.
 */
export function nextStartStamp(): Date {
  lastStartMs = Math.max(Date.now(), lastStartMs + 1);
  return new Date(lastStartMs);
}
