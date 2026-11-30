import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const MODULE_EXTENSIONS = [".ts", ".js", ".mts", ".mjs", ".cjs"] as const;
const IGNORED_MODULE_PATTERNS = [
  /\.d\.(?:ts|mts|cts)$/i,
  /\.(?:test|spec)\.(?:ts|js|mts|mjs|cjs)$/i,
  /^_/,
];

/**
 * Returns whether a filename is a loadable Conflux command, middleware, or event module.
 *
 * @remarks
 * Excludes TypeScript declaration files (`.d.ts`, `.d.mts`, `.d.cts`),
 * test files (`*.test.*`, `*.spec.*`), and underscore-prefixed helper files (`_utils.ts`).
 *
 * @param name - Basename of the file to inspect.
 * @returns `true` if the file should be loaded as a Conflux module.
 */
export function isLoadableModule(name: string): boolean {
  if (IGNORED_MODULE_PATTERNS.some((pattern) => pattern.test(name))) {
    return false;
  }
  return MODULE_EXTENSIONS.some((ext) => name.endsWith(ext));
}

/**
 * Collects all loadable top-level module files inside `dir`, sorted lexicographically.
 *
 * @param dir - Directory to scan.
 * @returns Sorted array of absolute file paths, or an empty array if `dir` does not exist.
 */
export function collectDirectoryModulePaths(dir: string): string[] {
  if (!existsSync(dir)) {
    return [];
  }
  const entries = readdirSync(dir, { withFileTypes: true });
  const paths: string[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || !isLoadableModule(entry.name)) {
      continue;
    }
    paths.push(join(dir, entry.name));
  }
  return paths.sort((a, b) => a.localeCompare(b));
}

/**
 * Collects all loadable event handler module paths across event subdirectories of `dir`.
 *
 * @remarks
 * Subdirectories starting with `_` are ignored.
 *
 * @param dir - Root events directory.
 * @returns Ordered array of absolute event handler module paths.
 */
export function collectEventDirectoryModulePaths(dir: string): string[] {
  if (!existsSync(dir)) {
    return [];
  }
  const paths: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith("_")) {
      continue;
    }
    const eventDir = join(dir, entry.name);
    const files = readdirSync(eventDir, { withFileTypes: true })
      .filter((file) => file.isFile() && isLoadableModule(file.name))
      .map((file) => file.name)
      .sort((a, b) => a.localeCompare(b));
    for (const file of files) {
      paths.push(join(eventDir, file));
    }
  }
  return paths;
}

/**
 * Dynamically imports all loadable top-level modules in `dir` in parallel.
 *
 * @param dir - Directory containing modules to import.
 */
export async function loadDirectoryModules(dir: string): Promise<void> {
  const paths = collectDirectoryModulePaths(dir);
  await Promise.all(paths.map((filePath) => import(pathToFileURL(filePath).href)));
}
