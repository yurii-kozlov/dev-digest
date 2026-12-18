#!/usr/bin/env node
// PreToolUse guard for the spec-creator subagent (wired in its frontmatter `hooks:`).
// Blocks (exit 2, reason on stderr) any Write/Edit outside the spec write scope,
// edits to frozen (approved/implemented) or legacy specs, and mutating Bash commands.
// Test: node --test .claude/hooks/spec-scope-guard.test.mjs
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const PKGS = "(?:server|client|reviewer-core|mcp)";
export const SPEC_FILE = new RegExp(`^${PKGS}/specs/M\\d+-[a-z0-9]+(?:-[a-z0-9]+)*\\.md$`);
export const SPEC_INDEX = new RegExp(`^${PKGS}/specs/README\\.md$`);

// Commands that change files, the repo, the DB or installed packages. Matched at a
// command position (start, after ; & | && || or $( ), so mentions inside quotes rarely hit.
const CMD_START = String.raw`(?:^|[;&|]\s*|\$\(\s*|\b(?:then|do|xargs)\s+)`;
export const MUTATING = new RegExp(
  CMD_START +
    String.raw`(?:sudo\s+)?(?:` +
    [
      String.raw`rm|rmdir|mv|cp|ln|tee|touch|mkdir|chmod|chown|truncate|dd|install`,
      String.raw`sed\s+(?:-[a-zA-Z]*\s+)*-[a-zA-Z]*i`,
      String.raw`perl\s+(?:-\S+\s+)*-\S*i`,
      String.raw`git\s+(?:-C\s+\S+\s+)?(?:add|commit|push|pull|fetch|reset|checkout|switch|stash|restore|rebase|merge|clean|apply|am|cherry-pick|revert|rm|mv|tag|branch\s+-[dDmM]|worktree|config)`,
      String.raw`pnpm|npm|npx|yarn|bun|pip3?|brew|docker|psql|node|tsx|python3?`,
      String.raw`curl\s+.*(?:-X\s*(?:POST|PUT|PATCH|DELETE)|--data|-d\s)`,
    ].join("|") +
    String.raw`)\b`,
);

// Output redirection that is not to /dev/null, a file descriptor or a temp dir.
const TEMP_TARGET = String.raw`(?:/dev/null|&\d|"?\$\{?TMPDIR|/tmp/|/private/tmp/|/var/folders/)`;
export const REDIRECT = new RegExp(String.raw`(?:^|[^<>&\d=-])\d?>{1,2}(?!>)\|?\s*(?!${TEMP_TARGET})\S`);

function stripQuoted(cmd) {
  // Drop heredoc bodies and quoted strings so arguments like 'a > b' are not read as
  // redirects or commands. A quoted redirect target (> "$TMPDIR/x") is kept.
  const keepIfTarget = (m, off, s) => (/>\s*$/.test(s.slice(0, off)) ? m : '""');
  return cmd
    .replace(/<<-?\s*['"]?(\w+)['"]?[\s\S]*?\n\1\b/g, "")
    .replace(/'[^']*'/g, keepIfTarget)
    .replace(/"(?:[^"\\]|\\.)*"/g, keepIfTarget);
}

export function checkBash(command) {
  const cmd = stripQuoted(command);
  if (MUTATING.test(cmd)) return "mutating command (spec-creator Bash is read-only; write specs with Write/Edit)";
  if (REDIRECT.test(cmd)) return "output redirection into a file (allowed only to /dev/null or $TMPDIR)";
  return null;
}

function real(p) {
  // Resolve symlinks of the deepest existing ancestor, so a link cannot escape the scope.
  let dir = p;
  while (!existsSync(dir) && dirname(dir) !== dir) dir = dirname(dir);
  const rest = relative(dir, p);
  return resolve(realpathSync(dir), rest);
}

export function checkWrite(filePath, root) {
  if (!filePath) return "no file_path";
  const abs = real(isAbsolute(filePath) ? filePath : resolve(root, filePath));
  const rel = relative(real(root), abs).split(sep).join("/");
  if (rel.startsWith("..") || isAbsolute(rel)) return `${filePath} is outside the repository`;
  if (SPEC_INDEX.test(rel)) return null;
  if (!SPEC_FILE.test(rel)) return `${rel} is outside the spec write scope (<pkg>/specs/M<N>-<slug>.md, <pkg>/specs/README.md)`;
  if (existsSync(abs)) {
    const text = readFileSync(abs, "utf8");
    if (!/^Spec ID: SPEC-\d+/m.test(text)) return `${rel} is a legacy spec (no Spec ID): read-only`;
    const status = text.match(/^Status: (\w+)/m)?.[1];
    if (status && status !== "draft") return `${rel} is ${status}: frozen, write a new spec with Supersedes:`;
  }
  return null;
}

export function decide(input, root) {
  const tool = input.tool_name;
  if (tool === "Write" || tool === "Edit" || tool === "MultiEdit" || tool === "NotebookEdit")
    return checkWrite(input.tool_input?.file_path ?? input.tool_input?.notebook_path, root);
  if (tool === "Bash") return checkBash(input.tool_input?.command ?? "");
  return null;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let raw = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (c) => (raw += c));
  process.stdin.on("end", () => {
    let input;
    try {
      input = JSON.parse(raw);
    } catch {
      process.stderr.write("spec-scope-guard: unreadable hook input\n");
      process.exit(2);
    }
    const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
    const reason = decide(input, root);
    if (reason) {
      process.stderr.write(`spec-scope-guard: blocked: ${reason}\n`);
      process.exit(2);
    }
    process.exit(0);
  });
}
