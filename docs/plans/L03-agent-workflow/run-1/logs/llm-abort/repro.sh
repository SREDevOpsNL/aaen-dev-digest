S=$SCRATCH/work/T2
cd /home/dmitri/projects/aaen-dev-digest/.claude/worktrees/agent-ab6dbf3b74b02542b/server
(
  echo nproc=$(nproc); node -v; pnpm exec vitest --version; uptime
  git rev-parse HEAD
  echo vitest-procs=$(ps -eo pid,args | grep -c '[v]itest')
  agent-browser --version
) > $S/env.txt 2>&1
H() { pnpm exec vitest run --exclude '**/*.it.test.ts' "$@"; }
F() { pnpm exec vitest run test/llm-abort.test.ts --reporter=verbose; }
echo R1 > $S/summary.txt
for i in $(seq 1 20); do s=$(date +%s); F > $S/r1-$i.log 2>&1; echo "r1-$i exit=$? $(($(date +%s)-s))s" >> $S/summary.txt; done
for i in 1 2; do s=$(date +%s); H --reporter=verbose > $S/r2-$i.log 2>&1; echo "r2-$i exit=$? $(($(date +%s)-s))s" >> $S/summary.txt; done
for r in 1 2; do
  s=$(date +%s)
  for k in 1 2 3; do
    ( H --reporter=json --outputFile=$S/r3-$r-$k.json > $S/r3-$r-$k.log 2>&1; echo "r3-$r-$k exit=$?" >> $S/summary.txt ) &
  done
  wait
  echo "r3 round $r $(($(date +%s)-s))s" >> $S/summary.txt
done
PIDS=""
trap 'kill $PIDS 2>/dev/null' EXIT
for i in $(seq 1 $(nproc)); do timeout 300 node -e 'for(;;);' & PIDS="$PIDS $!"; done
for i in $(seq 1 20); do s=$(date +%s); timeout 300 bash -c 'cd . && pnpm exec vitest run test/llm-abort.test.ts --reporter=verbose' > $S/r4-$i.log 2>&1; echo "r4-$i exit=$? $(($(date +%s)-s))s" >> $S/summary.txt; done
kill $PIDS 2>/dev/null
echo DONE >> $S/summary.txt
