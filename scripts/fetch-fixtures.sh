#!/bin/sh
# The provider tests' fixtures are third-party pages, kept on the test-fixtures branch of the private remote only.
# No argument copies them into the tree; `publish` replaces the branch with the local set, so old copies don't pile up.
set -eu
cd "$(dirname "$0")/.."
dir=packages/core/test/fixtures

case "$(git remote get-url origin)" in
  *github.com*) echo 'The fixtures are not published on GitHub.' >&2; exit 1 ;;
esac

case "${1:-}" in
  '')
    git fetch -q origin test-fixtures
    mkdir -p "$dir"
    git archive FETCH_HEAD | tar -x -C "$dir"
    ;;
  publish)
    scratch=$(mktemp -d)
    trap 'rm -rf "$scratch"' EXIT
    # -f because the folder is ignored on main.
    GIT_INDEX_FILE="$scratch/index" git --work-tree="$dir" add -f -A .
    tree=$(GIT_INDEX_FILE="$scratch/index" git write-tree)
    git push -f origin "$(git commit-tree "$tree" -m 'Test fixtures'):refs/heads/test-fixtures"
    ;;
  *) echo "usage: $0 [publish]" >&2; exit 2 ;;
esac
