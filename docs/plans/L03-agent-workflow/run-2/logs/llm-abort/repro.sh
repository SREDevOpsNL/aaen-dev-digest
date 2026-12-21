#!/bin/bash
S=$SCRATCH/run2/work/T2
W=$SCRATCH/run2/repo/.claude/worktrees/agent-a7e9668cd0131707e
cd "$W" || exit 1
: > $S/summary.txt
trap 'kill $(jobs -p) 2>/dev/null' EXIT
one() { # name cmd...
  local n=$1; shift
  local t0=$SECONDS
  "$@" > $S/$n.log 2>&1
  local rc=$?
  echo "$n rc=$rc dur=$((SECONDS - t0))s" >> $S/summary.txt
}
FILE="pnpm --dir server exec vitest run test/llm-abort.test.ts --reporter=verbose"
SUITE="pnpm --dir server exec vitest run --exclude **/*.it.test.ts --reporter=verbose"
set -f
for i in $(seq 1 20); do one R1-$i $FILE; done
for i in 1 2; do one R2-$i $SUITE; done
for r in 1 2; do
  for k in 1 2 3; do one R3-$r-$k $SUITE & done
  wait
done
for k in $(seq 1 12); do timeout 300 sh -c 'while :; do :; done' & done
BUSY=$(jobs -p)
for i in $(seq 1 20); do one R4-$i $FILE; done
kill $BUSY 2>/dev/null
wait 2>/dev/null
echo DONE >> $S/summary.txt
