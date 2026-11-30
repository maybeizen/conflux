import type { Client } from "@fluxerjs/core";

import type { Conflux } from "../core/conflux.js";
import { dispatchPrefixCommand } from "./dispatch.js";
import type { CommandRegistry } from "./types.js";

/**
 * Attaches the `messageCreate` listener to `client` that dispatches prefix commands
 * through {@link dispatchPrefixCommand}.
 *
 * @param client - Active Fluxer client instance.
 * @param conflux - Active {@link Conflux} runtime instance.
 * @param registry - Loaded command and middleware registry.
 */
export function registerConfluxCommands(
  client: Client,
  conflux: Conflux,
  registry: CommandRegistry,
): void {
  client.on("messageCreate", (message) => {
    void dispatchPrefixCommand(message, client, conflux, registry).catch((error: unknown) => {
      void conflux.reportError(error, { scope: "command" });
    });
  });
}
