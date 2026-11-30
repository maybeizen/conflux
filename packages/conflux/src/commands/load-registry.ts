import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { discoverCommandPaths, type DiscoveredCommandPaths } from "./discover-paths.js";
import { resolveMiddlewareChain } from "./resolve-middleware.js";
import type {
  CommandArgsSchema,
  CommandData,
  CommandDefinition,
  CommandMiddleware,
  CommandRegistry,
  LoadedCommand,
  MessageCommand,
  MessageCommandAfter,
  SubcommandDefinition,
} from "./types.js";
import { validateCommandTriggers, validateDiscoveredMiddleware } from "./validate-registry.js";

function isCommandData(value: unknown): value is CommandData {
  if (!value || typeof value !== "object") {
    return false;
  }
  const data = value as CommandData;
  return typeof data.name === "string" && data.name.trim().length > 0;
}

function readMiddleware(module: Record<string, unknown>): CommandMiddleware {
  const candidate = module.middleware ?? module.default;
  if (!candidate || typeof candidate !== "object") {
    throw new Error("Middleware module must default-export or export `middleware`");
  }
  const middleware = candidate as CommandMiddleware;
  if (
    typeof middleware.beforeExecute !== "function" &&
    typeof middleware.afterExecute !== "function"
  ) {
    throw new Error("Middleware must define at least one of `beforeExecute` or `afterExecute`");
  }
  return middleware;
}

async function loadMiddlewareFile(filePath: string): Promise<CommandMiddleware> {
  const module = (await import(pathToFileURL(filePath).href)) as Record<string, unknown>;
  try {
    return readMiddleware(module);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${message}: ${filePath}`, { cause: error });
  }
}

function buildSubcommandMap(
  subcommands: Record<string, SubcommandDefinition> | undefined,
  caseSensitive: boolean,
): Map<string, { name: string; def: SubcommandDefinition }> {
  const map = new Map<string, { name: string; def: SubcommandDefinition }>();
  if (!subcommands) {
    return map;
  }
  for (const [name, def] of Object.entries(subcommands)) {
    const key = caseSensitive ? name : name.toLowerCase();
    map.set(key, { name, def });
    for (const alias of def.aliases ?? []) {
      const aliasKey = caseSensitive ? alias : alias.toLowerCase();
      map.set(aliasKey, { name, def });
    }
  }
  return map;
}

async function loadCommandFile(filePath: string, caseSensitive: boolean): Promise<LoadedCommand> {
  const module = (await import(pathToFileURL(filePath).href)) as Record<string, unknown>;

  const defaultExport = module.default;
  if (
    defaultExport &&
    typeof defaultExport === "object" &&
    isCommandData(defaultExport) &&
    (typeof (defaultExport as CommandDefinition).run === "function" ||
      (defaultExport as CommandDefinition).subcommands !== undefined)
  ) {
    const def = defaultExport as CommandDefinition;
    const { args, subcommands, run, after, ...data } = def;
    return {
      filePath,
      directory: resolve(dirname(filePath)),
      data,
      argsSchema: args,
      subcommands: buildSubcommandMap(subcommands, caseSensitive),
      run: run as MessageCommand | undefined,
      after: after as MessageCommandAfter | undefined,
      middleware: [],
    };
  }

  const data = module.data;
  if (!isCommandData(data)) {
    throw new Error(
      `Command module must default-export defineCommand(...) or export \`data\` with a non-empty name: ${filePath}`,
    );
  }
  const runCandidate = module.run ?? module.message;
  const subcommands = module.subcommands as Record<string, SubcommandDefinition> | undefined;
  if (typeof runCandidate !== "function" && !subcommands) {
    throw new Error(
      `Command module must export \`run\` (or \`message\`) function or \`subcommands\`: ${filePath}`,
    );
  }
  const run = typeof runCandidate === "function" ? (runCandidate as MessageCommand) : undefined;
  const namedAfter = module.after;
  const after: MessageCommandAfter | undefined =
    typeof namedAfter === "function"
      ? (namedAfter as MessageCommandAfter)
      : typeof run?.after === "function"
        ? run.after
        : undefined;

  return {
    filePath,
    directory: resolve(dirname(filePath)),
    data,
    argsSchema: module.args as CommandArgsSchema | undefined,
    subcommands: buildSubcommandMap(subcommands, caseSensitive),
    run,
    after,
    middleware: [],
  };
}

async function loadMiddlewareMaps(discovered: DiscoveredCommandPaths): Promise<{
  globalMiddleware: CommandMiddleware | null;
  directoryMiddleware: Map<string, CommandMiddleware>;
  commandMiddleware: Map<string, CommandMiddleware>;
}> {
  const [globalMiddleware, dirEntries, cmdEntries] = await Promise.all([
    discovered.globalMiddlewarePaths.length === 1
      ? loadMiddlewareFile(discovered.globalMiddlewarePaths[0]!)
      : Promise.resolve(null),
    Promise.all(
      Array.from(discovered.directoryMiddlewarePaths.entries()).map(
        async ([dir, filePath]) => [resolve(dir), await loadMiddlewareFile(filePath)] as const,
      ),
    ),
    Promise.all(
      Array.from(discovered.commandMiddlewarePaths.entries()).map(async ([key, filePath]) => {
        const [dir, cmdName] = key.split("\0");
        return [`${resolve(dir!)}\0${cmdName!}`, await loadMiddlewareFile(filePath)] as const;
      }),
    ),
  ]);

  return {
    globalMiddleware,
    directoryMiddleware: new Map(dirEntries),
    commandMiddleware: new Map(cmdEntries),
  };
}

/**
 * Options for loading a command registry from disk.
 */
export type LoadCommandRegistryOptions = {
  /** Whether command names, aliases, and subcommands are matched case-sensitively (default `false`). */
  caseSensitive?: boolean;
};

/**
 * Discovers, loads in parallel, validates, and precomputes middleware chains
 * for all commands under `commandsDir`.
 *
 * @param commandsDir - Root commands directory.
 * @param options - Optional case-sensitivity settings.
 * @returns Populated {@link CommandRegistry}.
 * @throws Error if any command or middleware module is invalid or triggers collide.
 */
export async function loadCommandRegistry(
  commandsDir: string,
  options: LoadCommandRegistryOptions = {},
): Promise<CommandRegistry> {
  const caseSensitive = options.caseSensitive ?? false;
  const discovered = discoverCommandPaths(commandsDir);
  validateDiscoveredMiddleware(discovered, commandsDir);

  const [commands, middleware] = await Promise.all([
    Promise.all(
      discovered.commandPaths.map((filePath) => loadCommandFile(filePath, caseSensitive)),
    ),
    loadMiddlewareMaps(discovered),
  ]);

  validateCommandTriggers(commands, caseSensitive);

  const byTrigger = new Map<string, LoadedCommand>();
  for (const command of commands) {
    command.middleware = resolveMiddlewareChain(middleware, command, commandsDir);
    const primaryKey = caseSensitive ? command.data.name : command.data.name.toLowerCase();
    byTrigger.set(primaryKey, command);
    for (const alias of command.data.aliases ?? []) {
      const aliasKey = caseSensitive ? alias : alias.toLowerCase();
      byTrigger.set(aliasKey, command);
    }
  }

  return {
    commands,
    byTrigger,
    ...middleware,
  };
}
