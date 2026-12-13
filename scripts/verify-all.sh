#!/usr/bin/env bash
# Run every package check ONCE and record the results against the working-tree
# hash, so reviewers can reuse them instead of re-running the same commands.
#
#   ./scripts/verify-all.sh [--it] [pkg ...]   run checks, write .devdigest/checks/latest.json
#   ./scripts/verify-all.sh --status           exit 0 = latest.json matches the current tree
#                                              exit 1 = stale or missing (re-run the checks)
#
# pkg: server | client | reviewer-core | mcp | e2e. Default: packages changed vs
# origin/main (committed, staged, unstaged and untracked).
# --it: also run server *.it.test.ts (needs Docker).
#
# The tree hash covers tracked AND untracked (non-ignored) files, so any edit
# after the run makes the results stale. Results are evidence only while fresh.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="$ROOT/.devdigest/checks"
OUT="$OUT_DIR/latest.json"
cd "$ROOT"

tree_hash() {
  local idx
  idx="$(mktemp)"
  [ -f .git/index ] && cp .git/index "$idx"
  GIT_INDEX_FILE="$idx" git add -A >/dev/null 2>&1
  GIT_INDEX_FILE="$idx" git write-tree
  rm -f "$idx"
}

if [ "${1:-}" = "--status" ]; then
  [ -f "$OUT" ] || { echo "missing: no $OUT — run ./scripts/verify-all.sh"; exit 1; }
  recorded="$(jq -r .tree "$OUT")"
  current="$(tree_hash)"
  if [ "$recorded" = "$current" ]; then
    echo "fresh: tree $current"
    jq -r '.results[] | "\(.exit)\t\(.package)\t\(.command)"' "$OUT"
    exit 0
  fi
  echo "stale: recorded $recorded, current $current — re-run the checks"
  exit 1
fi

RUN_IT=0
PKGS=()
for a in "$@"; do
  case "$a" in
    --it) RUN_IT=1 ;;
    server|client|reviewer-core|mcp|e2e) PKGS+=("$a") ;;
    *) echo "unknown argument: $a" >&2; exit 2 ;;
  esac
done

if [ ${#PKGS[@]} -eq 0 ]; then
  base="$(git merge-base HEAD origin/main 2>/dev/null || echo HEAD)"
  changed="$( { git diff --name-only "$base"; git ls-files --others --exclude-standard; } | cut -d/ -f1 | sort -u)"
  for p in server client reviewer-core mcp e2e; do
    grep -qx "$p" <<<"$changed" && PKGS+=("$p")
  done
fi
[ ${#PKGS[@]} -eq 0 ] && { echo "no package changes vs origin/main; pass packages explicitly"; exit 0; }

TREE="$(tree_hash)"
mkdir -p "$OUT_DIR"
RESULTS="$(mktemp)"
FAILED=0

run() { # run <package> <dir> <command...>
  local pkg="$1" dir="$2"; shift 2
  local cmd="$*" log code
  log="$(mktemp)"
  printf '▶ %-14s %s\n' "$pkg" "$cmd"
  (cd "$dir" && eval "$cmd") >"$log" 2>&1
  code=$?
  [ $code -ne 0 ] && FAILED=1
  printf '  exit %s\n' "$code"
  jq -n --arg p "$pkg" --arg c "$cmd" --argjson e "$code" --arg t "$(tail -n 15 "$log")" \
    '{package:$p, command:$c, exit:$e, tail:$t}' >>"$RESULTS"
  rm -f "$log"
}

for p in "${PKGS[@]}"; do
  case "$p" in
    server)
      run server server "pnpm typecheck"
      run server server "pnpm lint"
      run server server "pnpm lint:arch"
      run server server "pnpm exec vitest run --exclude '**/*.it.test.ts'"
      if [ $RUN_IT -eq 1 ]; then
        if docker info >/dev/null 2>&1; then
          run server server "TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run .it.test"
        else
          jq -n '{package:"server", command:"vitest run .it.test", exit:null, tail:"skipped: Docker is not running"}' >>"$RESULTS"
        fi
      fi
      ;;
    client)
      run client client "pnpm typecheck"
      run client client "pnpm lint"
      run client client "pnpm test"
      ;;
    reviewer-core)
      run reviewer-core reviewer-core "npm run typecheck"
      run reviewer-core reviewer-core "npm run lint"
      run reviewer-core reviewer-core "npm test"
      ;;
    mcp)
      run mcp mcp "npm run typecheck"
      run mcp mcp "npm run lint"
      run mcp mcp "npm test"
      ;;
    e2e)
      run e2e e2e "npm run typecheck"
      run e2e e2e "npm run lint"
      ;;
  esac
done

if printf '%s\n' "${PKGS[@]}" | grep -qxE 'server|client'; then
  run shared . "./scripts/sync-shared.sh --check"
fi

jq -s --arg tree "$TREE" --arg at "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  '{tree:$tree, ran_at:$at, results:.}' "$RESULTS" >"$OUT"
rm -f "$RESULTS"

echo "→ $OUT (tree $TREE)"
exit $FAILED
