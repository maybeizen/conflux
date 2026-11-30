import { isAbsolute, join, relative, resolve, sep } from "node:path";

import type { CommandMiddleware, CommandRegistry, LoadedCommand } from "./types.js";

/**
 * Computes the ordered directory chain from `commandsDir` down to `commandDir`.
 *
 * @remarks
 * Uses `path.resolve` and `path.relative` so mismatched or external paths return
 * `[resolve(commandDir)]` without infinite traversal.
 *
 * @param commandsDir - Root commands directory.
 * @param commandDir - Directory containing the command file.
 * @returns Ordered list of absolute directory paths from root to target.
 */
export function computeDirectoryChain(commandsDir: string, commandDir: string): string[] {
  const root = resolve(commandsDir);
  const target = resolve(commandDir);
  if (target === root) {
    return [root];
  }
  const rel = relative(root, target);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    return [target];
  }
  const segments = rel.split(sep).filter(Boolean);
  const dirs = [root];
  let current = root;
  for (const segment of segments) {
    current = join(current, segment);
    dirs.push(current);
  }
  return dirs;
}

/**
 * Resolves the ordered middleware chain (global -\> directory chain -\> command-specific)
 * for a command at load time.
 *
 * @param registry - Registry middleware maps.
 * @param command - Target command's directory and metadata.
 * @param commandsDir - Root commands directory.
 * @returns Ordered array of middleware to run for `command`.
 */
export function resolveMiddlewareChain(
  registry: Pick<CommandRegistry, "globalMiddleware" | "directoryMiddleware" | "commandMiddleware">,
  command: Pick<LoadedCommand, "directory" | "data">,
  commandsDir: string,
): CommandMiddleware[] {
  const chain: CommandMiddleware[] = [];
  if (registry.globalMiddleware) {
    chain.push(registry.globalMiddleware);
  }
  for (const dir of computeDirectoryChain(commandsDir, command.directory)) {
    const middleware = registry.directoryMiddleware.get(dir);
    if (middleware) {
      chain.push(middleware);
    }
  }
  const commandKey = `${resolve(command.directory)}\0${command.data.name}`;
  const commandMiddleware = registry.commandMiddleware.get(commandKey);
  if (commandMiddleware) {
    chain.push(commandMiddleware);
  }
  return chain;
}
