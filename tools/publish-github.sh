#!/usr/bin/env bash
# Publishes origin's main to a public remote with its history rewritten by git filter-repo. The rules hold private strings,
# so they live outside the repo in $PUBLISH_RULES:
#   mailmap            author/committer identities to map (git mailmap format)
#   replacements.txt   filter-repo --replace-text rules, applied to file contents and commit messages
#   drop-paths.txt     paths removed from all history, one per line
#   path-renames.txt   old_prefix:new_prefix per line
#   check-patterns.txt grep -E patterns that must not appear in the rewritten history
# The rewrite is deterministic, so each run reproduces the published commits and only appends new ones; the push is a
# plain fast-forward and fails rather than overwrite if the rules changed.
# --force replaces the remote's main, but only if it still is the commit it had when the run started (after Forgejo history was reworded).
# Usage: PUBLISH_RULES=<dir> PUBLISH_REMOTE=<url> tools/publish-github.sh [--dry-run | --force]
set -euo pipefail
: "${PUBLISH_RULES:?set PUBLISH_RULES}" "${PUBLISH_REMOTE:?set PUBLISH_REMOTE}"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git clone --quiet --single-branch --branch main "$(git -C "$(dirname "$0")" remote get-url origin)" "$work/repo"
cd "$work/repo"

git filter-repo --quiet --force --invert-paths --paths-from-file "$PUBLISH_RULES/drop-paths.txt"
renames=()
while IFS= read -r line; do [ -n "$line" ] && renames+=(--path-rename "$line"); done < "$PUBLISH_RULES/path-renames.txt"
git filter-repo --quiet --force --mailmap "$PUBLISH_RULES/mailmap" "${renames[@]}" \
  --replace-text "$PUBLISH_RULES/replacements.txt" --replace-message "$PUBLISH_RULES/replacements.txt"

leaks=$( { git log --all -p --format='%an %ae %cn %ce%n%B'; git log --all --name-only --format=; } \
  | grep -c -i -E -f "$PUBLISH_RULES/check-patterns.txt" || true)
if [ "$leaks" -ne 0 ]; then
  echo "refusing to publish: $leaks lines still match check-patterns.txt (inspect $work/repo)" >&2
  trap - EXIT
  exit 1
fi

echo "rewritten main: $(git rev-parse --short HEAD), $(git rev-list --count HEAD) commits, no check-pattern matches"
[ "${1:-}" = --dry-run ] && exit 0
if [ "${1:-}" = --force ]; then
  git push --force-with-lease="main:$(git ls-remote "$PUBLISH_REMOTE" refs/heads/main | cut -f1)" "$PUBLISH_REMOTE" main:main
else
  git push "$PUBLISH_REMOTE" main:main
fi
