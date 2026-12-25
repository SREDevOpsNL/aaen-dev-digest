let lastStartMs = 0;

/**
 * Start time of an attempt, strictly increasing within this process. Writers
 * that keep the attempt which started last (the intent cache, the PR snapshot)
 * order by it, so it must not follow the wall clock backwards: an NTP step, a
 * VM resume or WSL2's periodic clock jumps would otherwise let an older attempt
 * overwrite a newer one. Two attempts never share a stamp either.
 *
 * `stored` are stamps already on the row being written: the result is later
 * than each of them too, also after a clock correction and a restart.
 */
export function nextStartStamp(...stored: (Date | null)[]): Date {
  const floor = stored.map((stamp) => (stamp ? stamp.getTime() + 1 : 0));
  lastStartMs = Math.max(Date.now(), lastStartMs + 1, ...floor);
  return new Date(lastStartMs);
}
