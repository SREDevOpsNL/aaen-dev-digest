#!/usr/bin/env bash
# usage: run-agent.sh <tag> <agent> <prompt-file> [extra-delegation-args] [-- extra claude flags...]
set -u
S=$(dirname "$0"); tag=$1; agent=$2; pf=$3; extra=${4:-}; shift 4 || shift $#
[ "${1:-}" = "--" ] && shift
inner=$(cat "$pf")
prompt="Delegate to the ${agent} subagent with your subagent tool (subagent_type \"${agent}\", run_in_background false${extra}), passing exactly the text between the markers as its prompt. Wait for it in the foreground. When it returns, answer only the word DONE. Do nothing else yourself: no other tool calls.
<<<
${inner}
>>>"
cd /home/dmitri/projects/aaen-dev-digest/.claude/worktrees/l03-harness-pr-b-1bc8ef
start=$(date -u +%FT%TZ)
claude -p "$prompt" --model sonnet --output-format stream-json --verbose "$@" </dev/null >"$S/logs/$tag.jsonl" 2>"$S/logs/$tag.err"
echo "exit=$? start=$start end=$(date -u +%FT%TZ)" > "$S/logs/$tag.meta"
cat "$S/logs/$tag.meta"
