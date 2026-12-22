// node --test .claude/hooks/spec-scope-guard.test.mjs
// Hermetic: builds a throwaway repo dir with spec files; no git, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkBash, checkWrite } from "./spec-scope-guard.mjs";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "spec-scope-guard.mjs");

function repo() {
  const root = mkdtempSync(join(tmpdir(), "spec-guard-"));
  const write = (p, s) => { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), s); };
  write("client/specs/README.md", "# index\n");
  write("client/specs/M5-draft-one.md", "# Spec\nSpec ID: SPEC-01\nStatus: draft\n");
  write("server/specs/M5-approved-one.md", "# Spec\nSpec ID: SPEC-02\nStatus: approved\n");
  write("server/specs/M4-legacy.md", "# M4 legacy\n## Goal\n");
  write("server/src/app.ts", "x\n");
  return root;
}

test("allows new specs, drafts and the index", () => {
  const root = repo();
  for (const p of ["client/specs/M5-draft-one.md", "mcp/specs/M6-new-thing.md", "client/specs/README.md", "reviewer-core/specs/M7-a.md"])
    assert.equal(checkWrite(join(root, p), root), null, p);
  assert.equal(checkWrite("server/specs/M9-relative.md", root), null);
});

test("blocks everything outside the scope", () => {
  const root = repo();
  for (const p of ["server/src/app.ts", "docs/x.md", ".claude/agents/spec-creator.md", "e2e/specs/M5-x.md",
    "client/specs/notes.md", "client/specs/M5_Bad.md", "client/specs/sub/M5-x.md", "client/specs/../src/M5-x.md", "../outside/M5-x.md"])
    assert.ok(checkWrite(join(root, p), root), p);
  assert.ok(checkWrite("/etc/passwd", root));
});

test("blocks frozen and legacy specs", () => {
  const root = repo();
  assert.match(checkWrite(join(root, "server/specs/M5-approved-one.md"), root), /frozen/);
  assert.match(checkWrite(join(root, "server/specs/M4-legacy.md"), root), /legacy/);
});

test("a symlinked specs dir cannot escape", () => {
  const root = repo();
  mkdirSync(join(root, "mcp"), { recursive: true });
  symlinkSync(join(root, "server/src"), join(root, "mcp/specs"));
  assert.ok(checkWrite(join(root, "mcp/specs/M5-x.md"), root));
});

test("bash: read-only commands pass", () => {
  for (const c of [
    "git status --porcelain", "git log --oneline -5", "git diff --stat", "ls client/specs",
    "rg -o 'Spec ID: SPEC-[0-9]+' server/specs client/specs", "cat README.md | head -40",
    "curl -s -o /dev/null -w '%{http_code}' http://localhost:3000", "find . -name '*.md' 2>/dev/null",
    "agent-browser snapshot", "agent-browser screenshot \"$TMPDIR/devdigest-spec-home.png\"",
    "rg 'a > b' docs", "jq '.x' f.json 2>&1", "grep -n \"=>\" x.ts", "echo hi > /dev/null", "wc -l x >> \"$TMPDIR/n.txt\"",
  ])
    assert.equal(checkBash(c), null, c);
});

test("bash: mutating commands are blocked", () => {
  for (const c of [
    "rm -rf client", "mv a b", "git add -A", "git commit -m x", "git checkout main", "pnpm install", "npm i",
    "docker compose down -v", "sed -i '' s/a/b/ f", "echo x > client/specs/M5-a.md", "cat a >> server/x.ts",
    "ls && touch x", "x; git push", "echo $(rm f)", "printf x >f", "curl -X POST http://localhost:3001/agents",
  ])
    assert.ok(checkBash(c), c);
});

test("cli exits 2 with a reason on stderr", () => {
  const root = repo();
  const run = (input) => spawnSync("node", [SCRIPT], { input: JSON.stringify(input), encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: root } });
  const bad = run({ tool_name: "Write", tool_input: { file_path: join(root, "server/src/app.ts") } });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /outside the spec write scope/);
  assert.equal(run({ tool_name: "Edit", tool_input: { file_path: join(root, "client/specs/M5-draft-one.md") } }).status, 0);
  assert.equal(run({ tool_name: "Read", tool_input: { file_path: "/etc/hosts" } }).status, 0);
  assert.equal(spawnSync("node", [SCRIPT], { input: "nope", encoding: "utf8" }).status, 2);
});
