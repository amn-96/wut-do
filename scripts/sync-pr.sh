#!/usr/bin/env bash
# Usage: bash scripts/sync-pr.sh <branch>, after squash merging its PR on GitHub.
# Needs remotes `origin` (Forgejo, over https) and `github`, and manual merge enabled on the Forgejo repo.
set -euo pipefail
branch=$1

github_api=https://api.github.com/repos/amn-96/wut-do
origin_url=$(git remote get-url origin)
forgejo_api=$(sed -E 's|(https://[^/]+)/(.+)\.git$|\1/api/v1/repos/\2|' <<<"$origin_url")
forgejo_cred=$(git credential fill <<<"url=$origin_url" |
  awk -F= '$1 == "username" { user = $2 } $1 == "password" { pass = $2 } END { print user ":" pass }')

squash_sha=$(curl -fsS "$github_api/pulls?state=closed&head=amn-96:$branch" |
  jq -r 'map(select(.merged_at))[0].merge_commit_sha // empty')
[ -n "$squash_sha" ] || { echo "No merged GitHub PR for $branch" >&2; exit 1; }

pr_number=$(curl -fsS -u "$forgejo_cred" "$forgejo_api/pulls?state=open&limit=50" |
  jq -r --arg branch "$branch" '.[] | select(.head.ref == $branch) | .number')
[ -n "$pr_number" ] || { echo "No open Forgejo PR for $branch" >&2; exit 1; }

# The commit must be on Forgejo's main before it can be recorded as the merge.
git fetch github main
git push origin github/main:refs/heads/main

curl -fsS -u "$forgejo_cred" -H "Content-Type: application/json" \
  -d "{\"Do\": \"manually-merged\", \"MergeCommitID\": \"$squash_sha\"}" \
  "$forgejo_api/pulls/$pr_number/merge"
echo "Forgejo PR #$pr_number marked merged at $squash_sha"
