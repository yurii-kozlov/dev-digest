#!/usr/bin/env bash
# Run every package check ONCE and record the results against the working-tree
# hash, so reviewers can reuse them instead of re-running the same commands.
#
#   ./scripts/verify-all.sh [--it] [pkg ...]   FULL checks, write .devdigest/checks/latest.json
#   ./scripts/verify-all.sh --quick [pkg ...]  QUICK checks for implementer/test-writer loops:
#                                              typecheck, lint, lint:arch (server), sync-shared --check
#                                              and only the tests related to changed files
#                                              (`vitest related`); writes quick.json, never latest.json
#   ./scripts/verify-all.sh --status           exit 0 = latest.json matches the current tree
#                                              exit 1 = stale or missing (re-run the checks)
#   ./scripts/verify-all.sh --status-quick     same for quick.json (static checks evidence only)
#   ./scripts/verify-all.sh --tree             print the working-tree hash (tracked + untracked);
#                                              diff two snapshots with `git diff --stat <tree1> <tree2>`
#
# Output is compact: one line per command; failing commands also print the last
# 30 lines of their output, so there is no need to re-run them to see the error.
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
QUICK_OUT="$OUT_DIR/quick.json"
cd "$ROOT"

tree_hash() {
  local idx
  idx="$(mktemp)"
  [ -f .git/index ] && cp .git/index "$idx"
  GIT_INDEX_FILE="$idx" git add -A >/dev/null 2>&1
  GIT_INDEX_FILE="$idx" git write-tree
  rm -f "$idx"
}

status() { # status <file> <how to refresh>
  [ -f "$1" ] || { echo "missing: no $1 — run $2"; exit 1; }
  local recorded current
  recorded="$(jq -r .tree "$1")"
  current="$(tree_hash)"
  if [ "$recorded" = "$current" ]; then
    echo "fresh: tree $current ($(jq -r '.mode // "full"' "$1"))"
    jq -r '.results[] | "\(.exit)\t\(.package)\t\(.command)"' "$1"
    exit 0
  fi
  echo "stale: recorded $recorded, current $current — run $2"
  exit 1
}
[ "${1:-}" = "--tree" ] && { tree_hash; exit 0; }
[ "${1:-}" = "--status" ] && status "$OUT" "./scripts/verify-all.sh"
[ "${1:-}" = "--status-quick" ] && status "$QUICK_OUT" "./scripts/verify-all.sh --quick"

# Asserts a 300 ms limit, so it runs alone: with every suite in parallel it measures the load.
TIMED_IT=project-context-run.it.test.ts
RUN_IT=0
QUICK=0
PKGS=()
for a in "$@"; do
  case "$a" in
    --it) RUN_IT=1 ;;
    --quick) QUICK=1 ;;
    server|client|reviewer-core|mcp|e2e) PKGS+=("$a") ;;
    *) echo "unknown argument: $a" >&2; exit 2 ;;
  esac
done

base="$(git merge-base HEAD origin/main 2>/dev/null || echo HEAD)"
if [ ${#PKGS[@]} -eq 0 ]; then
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
  if [ $code -ne 0 ]; then
    tail -n 30 "$log" | sed 's/^/  │ /'
  fi
  jq -n --arg p "$pkg" --arg c "$cmd" --argjson e "$code" --arg t "$(tail -n 15 "$log")" \
    '{package:$p, command:$c, exit:$e, tail:$t}' >>"$RESULTS"
  rm -f "$log"
}

# Changed source files of one package, relative to its dir (deleted files excluded).
changed_src() { # changed_src <pkg>
  { git diff --name-only --diff-filter=d "$base"; git ls-files --others --exclude-standard; } \
    | grep "^$1/" | sed "s|^$1/||" | grep -E '\.(ts|tsx|mts)$' | sort -u | tr '\n' ' '
}

related() { # related <pkg> <runner> [extra vitest args]: tests affected by the changed files only
  local pkg="$1" runner="$2"; shift 2
  local files
  files="$(changed_src "$pkg")"
  if [ -z "$files" ]; then
    jq -n --arg p "$pkg" '{package:$p, command:"vitest related", exit:null, tail:"skipped: no changed source files"}' >>"$RESULTS"
    return
  fi
  run "$pkg" "$pkg" "$runner vitest related --run --reporter=dot --passWithNoTests $* $files"
}

quick_checks() {
  for p in "${PKGS[@]}"; do
    case "$p" in
      server)
        run server server "pnpm typecheck"
        run server server "pnpm lint"
        run server server "pnpm lint:arch"
        related server "pnpm exec" "--exclude '**/*.it.test.ts'"
        ;;
      client)
        run client client "pnpm typecheck"
        run client client "pnpm lint"
        related client "pnpm exec"
        ;;
      reviewer-core|mcp)
        run "$p" "$p" "npm run typecheck"
        run "$p" "$p" "npm run lint"
        related "$p" "npx"
        ;;
      e2e)
        run e2e e2e "npm run typecheck"
        run e2e e2e "npm run lint"
        ;;
    esac
  done
}

full_checks() {
  for p in "${PKGS[@]}"; do
    case "$p" in
      server)
        run server server "pnpm typecheck"
        run server server "pnpm lint"
        run server server "pnpm lint:arch"
        run server server "pnpm exec vitest run --exclude '**/*.it.test.ts'"
        if [ $RUN_IT -eq 1 ]; then
          if docker info >/dev/null 2>&1; then
            run server server "TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run .it.test --exclude '**/$TIMED_IT'"
            run server server "TESTCONTAINERS_RYUK_DISABLED=true pnpm exec vitest run test/$TIMED_IT"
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
}

if [ $QUICK -eq 1 ]; then quick_checks; MODE=quick; DEST="$QUICK_OUT"; else full_checks; MODE=full; DEST="$OUT"; fi

if printf '%s\n' "${PKGS[@]}" | grep -qxE 'server|client'; then
  run shared . "./scripts/sync-shared.sh --check"
fi

jq -s --arg tree "$TREE" --arg at "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --arg mode "$MODE" \
  '{tree:$tree, ran_at:$at, mode:$mode, results:.}' "$RESULTS" >"$DEST"
rm -f "$RESULTS"

echo "→ $DEST ($MODE, tree $TREE)"
exit $FAILED
