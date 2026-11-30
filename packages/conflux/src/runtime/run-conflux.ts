import { existsSync } from "node:fs";

import { loadCommandRegistry } from "../commands/load-registry.js";
import { registerConfluxCommands } from "../commands/register-commands.js";
import { loadConfluxConfig } from "../config/load-config.js";
import type { ConfluxOptions } from "../config/types.js";
import { Conflux } from "../core/conflux.js";
import { loadProjectEnv, resolveBotToken } from "../env/index.js";
import { registerConfluxEventHandlers } from "../events/register-handlers.js";
import { loadEntryModule, loadEventHandlerRegistry } from "../loader/index.js";

/**
 * Options for booting a Conflux bot via {@link runConflux}.
 */
export type RunConfluxOptions = ConfluxOptions & {
  /** Override the resolved bot entry module path. */
  entry?: string;
  /** Override the resolved events directory path. */
  eventsDir?: string;
  /** Override the resolved commands directory path. */
  commandsDir?: string;
  /** When `true`, sets `NODE_ENV="production"` and loads production `.env` files. */
  production?: boolean;
  /** Attach `SIGINT`/`SIGTERM` graceful shutdown listeners (default: `true`). */
  handleSignals?: boolean;
};

/**
 * Boots a Conflux v2 bot: loads `.env` files, resolves `conflux.config.*`, loads the entry
 * module, commands, middleware, and event handlers, registers them on the Fluxer client,
 * and logs in.
 *
 * @param options - Optional runtime path, config, mode, and signal handling overrides.
 * @returns The booted {@link Conflux} runtime instance.
 * @throws Error if the bot token is missing, the entry file does not exist, or module validation fails.
 */
export async function runConflux(options: RunConfluxOptions = {}): Promise<Conflux> {
  const root = options.root ?? process.cwd();
  if (options.production) {
    process.env.NODE_ENV = "production";
  }

  const loaded = options.config ?? (await loadConfluxConfig(root));
  loadProjectEnv(loaded.root, {
    mode: options.production ? "production" : process.env.NODE_ENV,
    files: loaded.envFiles,
  });

  const config = {
    ...loaded,
    entry: options.entry ?? loaded.entry,
    eventsDir: options.eventsDir ?? loaded.eventsDir,
    commandsDir: options.commandsDir ?? loaded.commandsDir,
  };

  const token = resolveBotToken(config);
  if (!existsSync(config.entry)) {
    throw new Error(`Conflux entry not found: ${config.entry}`);
  }

  const { client, configure } = await loadEntryModule(config.entry);
  const conflux = new Conflux({ root: config.root, config });
  conflux.registerSecret(token);
  conflux.client = client;
  conflux.setPrefix(() => config.prefix);

  await configure?.(conflux);

  const [commandRegistry, eventHandlers] = await Promise.all([
    loadCommandRegistry(config.commandsDir, { caseSensitive: config.caseSensitive }),
    loadEventHandlerRegistry(config.eventsDir),
  ]);

  conflux.commands = commandRegistry;
  registerConfluxEventHandlers(client, conflux, eventHandlers);
  registerConfluxCommands(client, conflux, commandRegistry);

  if (options.handleSignals !== false) {
    const onSignal = (): void => {
      void conflux.stop().finally(() => {
        process.exit(0);
      });
    };
    process.once("SIGINT", onSignal);
    process.once("SIGTERM", onSignal);
  }

  await client.login(token);
  return conflux;
}
