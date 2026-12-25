#!/usr/bin/env bash
#
# Build the fixture clone of the seeded repository acme/payments-api for the
# browser flows: e2e/fixtures/project-context/ as one commit.
#
#   ./scripts/e2e-fixture-clone.sh <clone-dir>   # <clone-dir> = DEVDIGEST_CLONE_DIR
#
# The commit SHA is deterministic (fixed identity and dates, without the
# operator's git configuration), so a flow can assert it. Changing a fixture
# file changes the SHA and the token counts in e2e/specs/15-project-context.flow.json.
# Prints the full SHA. Used by scripts/e2e.sh and .github/workflows/e2e-web.yml.
#
# The fixture must contain no file listed in CONFIG_SAMPLE_PATHS
# (server/src/modules/conventions/constants.ts), or a conventions Run Scan on the
# hermetic or CI stack would reach the model.

set -euo pipefail

[ "$#" -eq 1 ] && [ -n "$1" ] || { echo "usage: $0 <clone-dir>" >&2; exit 2; }

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SOURCE="${ROOT}/e2e/fixtures/project-context"
TARGET="$1/acme/payments-api"

[ ! -e "$TARGET" ] || { echo "refusing: $TARGET already exists" >&2; exit 1; }

# Drop the caller's variables that redirect or configure git, and skip the
# global and system config and attributes files.
unset GIT_DIR GIT_COMMON_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_OBJECT_DIRECTORY GIT_NAMESPACE \
      GIT_CONFIG_PARAMETERS GIT_CONFIG_COUNT GIT_DEFAULT_HASH GIT_TEMPLATE_DIR
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 GIT_ATTR_NOSYSTEM=1
export GIT_AUTHOR_NAME="DevDigest e2e" GIT_AUTHOR_EMAIL="e2e@devdigest.invalid"
export GIT_COMMITTER_NAME="$GIT_AUTHOR_NAME" GIT_COMMITTER_EMAIL="$GIT_AUTHOR_EMAIL"
export GIT_AUTHOR_DATE="2026-01-01T00:00:00Z" GIT_COMMITTER_DATE="2026-01-01T00:00:00Z"

mkdir -p "$TARGET"
cp -R "${SOURCE}/." "$TARGET/"

# Excludes and attributes files are read from XDG paths even without a global
# config, and hooks from the init template, so each is switched off.
repo_git() {
  git -C "$TARGET" \
    -c core.hooksPath=/dev/null -c core.excludesFile=/dev/null -c core.attributesFile=/dev/null \
    -c core.autocrlf=false -c commit.gpgsign=false "$@"
}

repo_git init -q --template= --initial-branch=main
repo_git add -A
repo_git commit -q --no-verify -m "Project context fixture documents"
repo_git rev-parse HEAD
