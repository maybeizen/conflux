import { dirname, join, relative } from "node:path";

const SOURCE_MODULE_PATTERN = /\.(tsx?|mts|cts)$/i;

/**
 * Maps a TypeScript/JavaScript source module path to its compiled `.js` path inside `outDir`.
 *
 * @param outDir - Build output directory.
 * @param entry - Source entry file path used as the relative root.
 * @param sourcePath - Source module file path.
 * @returns Corresponding compiled `.js` output path inside `outDir`.
 */
export function sourceModuleToOutputPath(
  outDir: string,
  entry: string,
  sourcePath: string,
): string {
  const entryDir = dirname(entry);
  const rel = relative(entryDir, sourcePath);
  const jsRel = rel.replace(SOURCE_MODULE_PATTERN, ".js");
  return join(outDir, jsRel);
}

/**
 * Maps a source directory (such as `src/commands` or `src/events`) to its compiled
 * output directory inside `outDir`.
 *
 * @param outDir - Build output directory.
 * @param entry - Source entry file path used as the relative root.
 * @param sourceDir - Source directory path.
 * @returns Corresponding compiled directory path inside `outDir`.
 */
export function sourceDirToOutputDir(outDir: string, entry: string, sourceDir: string): string {
  const entryDir = dirname(entry);
  const rel = relative(entryDir, sourceDir);
  return join(outDir, rel);
}
