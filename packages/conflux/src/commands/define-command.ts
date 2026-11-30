import type { CommandArgsSchema, CommandDefinition } from "./types.js";

/**
 * Defines a strongly-typed Conflux v2 command with optional argument schemas,
 * subcommands, cooldowns, permission guards, and lifecycle hooks.
 *
 * @typeParam S - Optional declarative argument schema used to infer `ctx.args`.
 * @param definition - Command metadata, schema, subcommands, and handlers.
 * @returns The command definition unchanged with full TypeScript inference.
 *
 * @example
 * ```ts
 * import { defineCommand } from "@confluxjs/conflux";
 *
 * export default defineCommand({
 *   name: "ping",
 *   description: "Replies with Pong!",
 *   async run({ message }) {
 *     await message.reply("Pong!");
 *   },
 * });
 * ```
 */
export function defineCommand<S extends CommandArgsSchema | undefined = undefined>(
  definition: CommandDefinition<S>,
): CommandDefinition<S> {
  return definition;
}
