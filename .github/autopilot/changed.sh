#!/usr/bin/env bash
# Works out the merge base and the changed files for the review jobs.
# Writes BASE to GITHUB_ENV and the file list to $RUNNER_TEMP/changed.txt.
set -euo pipefail
git fetch --quiet origin "$DEFAULT_BRANCH" || true
tip=$(git rev-parse "origin/$DEFAULT_BRANCH")
if [ "$(git rev-parse HEAD)" = "$tip" ]; then
  # Dispatched on the default branch itself: review its last commit.
  base=$(git rev-parse HEAD~1 2>/dev/null || git hash-object -t tree /dev/null)
else
  base=$(git merge-base "$tip" HEAD)
fi
echo "BASE=$base" >> "$GITHUB_ENV"
git diff --name-only --diff-filter=ACMR "$base" HEAD > "$RUNNER_TEMP/changed.txt"
echo "reviewing $(wc -l < "$RUNNER_TEMP/changed.txt") changed file(s) since ${base:0:12}"
# Docs-only PRs still get the review jobs (they are required checks) but skip
# the heavy steps: Semgrep, dependency audit, project tests.
docs_only=true
if [ ! -s "$RUNNER_TEMP/changed.txt" ]; then
  docs_only=false
else
  while IFS= read -r f; do
    case "$f" in
      *.md|*.mdx|*.rst|LICENSE|LICENSE.*|COPYING|CHANGELOG|CHANGELOG.*|AUTHORS|NOTICE|docs/*) ;;
      *) docs_only=false; break ;;
    esac
  done < "$RUNNER_TEMP/changed.txt"
fi
echo "DOCS_ONLY=$docs_only" >> "$GITHUB_ENV"
echo "docs-only=$docs_only"
