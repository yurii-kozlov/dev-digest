/**
 * manifests adapter — turns the text of a repo's manifest files into typed data.
 *
 * Pure text → data: the caller reads the files. The input is untrusted repo
 * content, so every parser returns null on malformed input and never throws.
 * Library types (`yaml`, `smol-toml`) stay inside this file, and parse errors are
 * dropped because their messages quote the file.
 */
import { parse as parseToml } from 'smol-toml';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';

const PACKAGE_MANAGERS = ['pnpm', 'yarn', 'npm', 'bun'] as const;
export type PackageManager = (typeof PACKAGE_MANAGERS)[number];

export interface PackageJsonManifest {
  name: string | null;
  main: string | null;
  /** File paths named by `bin` (string or map form). */
  bin: string[];
  scripts: Record<string, string>;
  /** `packageManager` without its version; null when missing or unknown. */
  packageManager: PackageManager | null;
  dependencies: string[];
  devDependencies: string[];
}

export interface PyprojectManifest {
  name: string | null;
  /** Names under `[project.scripts]`. */
  scripts: string[];
  /** Package names from `[project].dependencies` and Poetry's tables. */
  dependencies: string[];
}

export interface ComposeService {
  name: string;
  /** Built from the repo (has a `build` key, inherited ones included). */
  build: boolean;
}

export interface ComposeManifest {
  services: ComposeService[];
}

export interface ManifestParser {
  parsePackageJson(text: string): PackageJsonManifest | null;
  parsePyproject(text: string): PyprojectManifest | null;
  /** Explicit target names, in file order. */
  parseMakeTargets(text: string): string[];
  parseCompose(text: string): ComposeManifest | null;
  /** Variable NAMES of an env example file. Values are never returned. */
  parseEnvNames(text: string): string[];
}

// ---- package.json ----
const optionalString = z.string().optional().catch(undefined);
const looseRecord = z.record(z.unknown()).catch({});

const PackageJsonShape = z.object({
  name: optionalString,
  main: optionalString,
  bin: z.union([z.string(), z.record(z.unknown())]).optional().catch(undefined),
  scripts: looseRecord,
  packageManager: optionalString,
  dependencies: looseRecord,
  devDependencies: looseRecord,
});

function stringValues(record: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(record).filter((e): e is [string, string] => typeof e[1] === 'string'),
  );
}

function packageManagerOf(field: string | undefined): PackageManager | null {
  const name = field?.split('@')[0];
  return PACKAGE_MANAGERS.find((pm) => pm === name) ?? null;
}

// ---- pyproject.toml ----
const PyprojectShape = z.object({
  project: z
    .object({
      name: optionalString,
      scripts: looseRecord,
      dependencies: z.array(z.unknown()).catch([]),
    })
    .partial()
    .optional()
    .catch(undefined),
  tool: z
    .object({
      poetry: z
        .object({ name: optionalString, dependencies: looseRecord })
        .partial()
        .optional()
        .catch(undefined),
    })
    .optional()
    .catch(undefined),
});

/** `django[bcrypt]>=4; python_version > "3"` → `django`. */
function requirementName(requirement: unknown): string | null {
  if (typeof requirement !== 'string') return null;
  return /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)/.exec(requirement)?.[1] ?? null;
}

// ---- Makefile ----
/** `a b: deps` — no `=` before the colon, and not a `:=` / `::=` assignment. */
const MAKE_RULE = /^([^\s#:=][^#:=]*)::?(?![:=])/;

// ---- env example ----
const ENV_NAME = /^([A-Za-z_][A-Za-z0-9_]*)=/;
const ENV_OPENING_QUOTE = /^[^=#]*=\s*(["'`])/;

/** Whether `text` holds the closing `quote` (a backslash escapes inside `"`). */
function closesQuote(text: string, quote: string): boolean {
  for (let i = 0; i < text.length; i++) {
    if (quote === '"' && text[i] === '\\') i++;
    else if (text[i] === quote) return true;
  }
  return false;
}

// ---- Compose ----
function isMap(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export class LibManifestParser implements ManifestParser {
  parsePackageJson(text: string): PackageJsonManifest | null {
    let json: unknown;
    try {
      json = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch {
      return null;
    }
    const parsed = PackageJsonShape.safeParse(json);
    if (!parsed.success) return null;
    const { name, main, bin, scripts, packageManager, dependencies, devDependencies } = parsed.data;
    return {
      name: name ?? null,
      main: main ?? null,
      bin: typeof bin === 'string' ? [bin] : Object.values(stringValues(bin ?? {})),
      scripts: stringValues(scripts),
      packageManager: packageManagerOf(packageManager),
      dependencies: Object.keys(dependencies),
      devDependencies: Object.keys(devDependencies),
    };
  }

  parsePyproject(text: string): PyprojectManifest | null {
    let toml: unknown;
    try {
      toml = parseToml(text);
    } catch {
      return null;
    }
    const parsed = PyprojectShape.safeParse(toml);
    if (!parsed.success) return null;
    const project = parsed.data.project;
    const poetry = parsed.data.tool?.poetry;
    const dependencies = [
      ...(project?.dependencies ?? []).map(requirementName),
      ...Object.keys(poetry?.dependencies ?? {}).filter((d) => d !== 'python'),
    ].filter((d): d is string => d !== null);
    return {
      name: project?.name ?? poetry?.name ?? null,
      scripts: Object.keys(project?.scripts ?? {}),
      dependencies: [...new Set(dependencies)],
    };
  }

  parseMakeTargets(text: string): string[] {
    const targets = new Set<string>();
    let inDefine = false;
    for (const line of text.split(/\r?\n/)) {
      if (/^(override\s+)?define\s/.test(line)) inDefine = true;
      else if (/^endef\b/.test(line)) inDefine = false;
      else if (!inDefine) {
        const names = MAKE_RULE.exec(line)?.[1];
        // A variable or function call can expand to anything: not a literal name.
        if (!names || names.includes('$')) continue;
        for (const name of names.trim().split(/\s+/)) {
          // `.PHONY`-style special targets and `%` pattern rules are not runnable.
          if (!name.startsWith('.') && !name.includes('%')) targets.add(name);
        }
      }
    }
    return [...targets];
  }

  parseCompose(text: string): ComposeManifest | null {
    let doc: unknown;
    try {
      // `merge` resolves `<<:` so an inherited `build` counts. The default alias
      // limit stays; `logLevel` keeps warnings (which quote the file) out of logs.
      doc = parseYaml(text, { merge: true, logLevel: 'error' });
    } catch {
      return null;
    }
    if (!isMap(doc)) return null;
    const services = doc['services'] ?? {};
    if (!isMap(services)) return null;
    return {
      services: Object.entries(services).map(([name, service]) => ({
        name,
        build: isMap(service) && service['build'] !== undefined,
      })),
    };
  }

  parseEnvNames(text: string): string[] {
    const names = new Set<string>();
    let openQuote: string | null = null;
    for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
      // Inside a multi-line quoted value nothing is a name, whatever it looks like.
      if (openQuote) {
        if (closesQuote(line, openQuote)) openQuote = null;
        continue;
      }
      const name = ENV_NAME.exec(line)?.[1];
      if (name) names.add(name);
      const opening = ENV_OPENING_QUOTE.exec(line);
      if (opening && !closesQuote(line.slice(opening[0].length), opening[1]!)) {
        openQuote = opening[1]!;
      }
    }
    return [...names];
  }
}
