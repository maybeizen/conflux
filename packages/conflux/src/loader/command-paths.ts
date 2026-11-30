import { discoverCommandPaths } from "../commands/discover-paths.js";

/**
 * Collects all unique command and middleware module file paths under `commandsDir`,
 * sorted lexicographically.
 *
 * @param commandsDir - Root commands directory.
 * @returns Sorted array of unique absolute module paths.
 */
export function collectCommandTreeModulePaths(commandsDir: string): string[] {
  const discovered = discoverCommandPaths(commandsDir);
  const paths = [
    ...discovered.commandPaths,
    ...discovered.globalMiddlewarePaths,
    ...discovered.directoryMiddlewarePaths.values(),
    ...discovered.commandMiddlewarePaths.values(),
  ];
  return [...new Set(paths)].sort((a, b) => a.localeCompare(b));
}
