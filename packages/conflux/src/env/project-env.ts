import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Options for loading `.env` files into `process.env`.
 */
export type LoadProjectEnvOptions = {
  /**
   * Environment mode used to resolve mode-specific files (`.env.<mode>`, `.env.<mode>.local`).
   *
   * @defaultValue `process.env.NODE_ENV ?? "development"`
   */
  mode?: string;
  /**
   * Explicit list of env files (relative to `root`) in lowest-to-highest priority order.
   */
  files?: string[];
};

function stripInlineComment(raw: string): string {
  for (let i = 0; i < raw.length; i += 1) {
    if (raw[i] === "#" && (i === 0 || /\s/.test(raw[i - 1]!))) {
      return raw.slice(0, i).trim();
    }
  }
  return raw.trim();
}

function unescapeDoubleQuoted(value: string): string {
  return value.replace(/\\([nrt"\\])/g, (_match, escaped: string) => {
    switch (escaped) {
      case "n":
        return "\n";
      case "r":
        return "\r";
      case "t":
        return "\t";
      case '"':
        return '"';
      case "\\":
        return "\\";
      /* v8 ignore next 2 */
      default:
        return escaped;
    }
  });
}

function isEscapedAt(text: string, index: number): boolean {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && text[i] === "\\"; i -= 1) {
    backslashes += 1;
  }
  return backslashes % 2 === 1;
}

/**
 * Parses `.env` file contents into key-value pairs.
 *
 * @remarks
 * Supports `export KEY=VALUE`, single-quoted literals, double-quoted values with
 * standard escape sequences (`\n`, `\r`, `\t`, `\"`, `\\`), and `#` inline comments
 * on unquoted values.
 *
 * @param content - Raw `.env` file text.
 * @returns A record mapping parsed environment variable names to their string values.
 */
export function parseEnvContent(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    const withoutExport = trimmed.replace(/^export\s+/, "");
    const eq = withoutExport.indexOf("=");
    if (eq <= 0) {
      continue;
    }
    const key = withoutExport.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      continue;
    }
    const rawValue = withoutExport.slice(eq + 1).trim();
    let value: string;
    if (rawValue.startsWith('"') && rawValue.length >= 2) {
      let endIdx = -1;
      for (let i = 1; i < rawValue.length; i += 1) {
        if (rawValue[i] === '"' && !isEscapedAt(rawValue, i)) {
          endIdx = i;
          break;
        }
      }
      value =
        endIdx !== -1
          ? unescapeDoubleQuoted(rawValue.slice(1, endIdx))
          : unescapeDoubleQuoted(rawValue.slice(1));
    } else if (rawValue.startsWith("'") && rawValue.length >= 2) {
      const endIdx = rawValue.indexOf("'", 1);
      value = endIdx !== -1 ? rawValue.slice(1, endIdx) : rawValue.slice(1);
    } else {
      value = stripInlineComment(rawValue);
    }
    result[key] = value;
  }
  return result;
}

/**
 * Loads `.env` files from `root` into `process.env` without overwriting variables
 * already present in the shell environment.
 *
 * @remarks
 * Default precedence (highest to lowest):
 * `process.env` (existing shell) \> `.env.<mode>.local` \> `.env.local` \> `.env.<mode>` \> `.env`.
 *
 * @param root - Project root directory containing `.env*` files.
 * @param options - Optional mode or explicit file list overrides.
 * @returns Absolute paths of the `.env` files that existed and were loaded.
 */
export function loadProjectEnv(root: string, options: LoadProjectEnvOptions = {}): string[] {
  const mode = options.mode ?? process.env.NODE_ENV ?? "development";
  const fileOrder = options.files ?? [
    ".env",
    ...(mode ? [`.env.${mode}`] : []),
    ".env.local",
    ...(mode ? [`.env.${mode}.local`] : []),
  ];

  const shellKeys = new Set(Object.keys(process.env));
  const merged: Record<string, string> = {};
  const loadedFiles: string[] = [];

  for (const relPath of fileOrder) {
    const fullPath = join(root, relPath);
    if (!existsSync(fullPath)) {
      continue;
    }
    const content = readFileSync(fullPath, "utf8");
    Object.assign(merged, parseEnvContent(content));
    loadedFiles.push(fullPath);
  }

  for (const [key, value] of Object.entries(merged)) {
    if (!shellKeys.has(key)) {
      process.env[key] = value;
    }
  }

  return loadedFiles;
}
