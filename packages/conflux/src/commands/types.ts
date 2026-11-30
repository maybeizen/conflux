import type { Client, Message, PermissionResolvable } from "@fluxerjs/core";

import type { CooldownConfig } from "../config/types.js";
import type { Conflux } from "../core/conflux.js";

/**
 * Supported declarative argument types for prefix commands.
 */
export type CommandArgType = "string" | "number" | "integer" | "boolean" | "choice" | "rest";

/**
 * Single positional argument definition in a command schema.
 */
export type CommandArgDef<TChoices extends readonly string[] = readonly string[]> = {
  type: CommandArgType;
  description?: string;
  required?: boolean;
  default?: string | number | boolean;
  choices?: TChoices;
  min?: number;
  max?: number;
};

/**
 * Map of argument names to their schema definitions.
 */
export type CommandArgsSchema = Record<string, CommandArgDef>;

/**
 * Infers the TypeScript value type for a single `CommandArgDef`.
 */
export type InferArgValue<D extends CommandArgDef> = D["type"] extends "number" | "integer"
  ? D["required"] extends true
    ? number
    : D["default"] extends number
      ? number
      : number | undefined
  : D["type"] extends "boolean"
    ? D["required"] extends true
      ? boolean
      : D["default"] extends boolean
        ? boolean
        : boolean | undefined
    : D["type"] extends "choice"
      ? D["choices"] extends readonly (infer C)[]
        ? D["required"] extends true
          ? C
          : D["default"] extends C
            ? C
            : C | undefined
        : string | undefined
      : D["required"] extends true
        ? string
        : D["default"] extends string
          ? string
          : string | undefined;

/**
 * Infers the parsed `args` record from a `CommandArgsSchema`.
 */
export type InferArgs<S extends CommandArgsSchema | undefined> = S extends CommandArgsSchema
  ? { [K in keyof S]: InferArgValue<S[K]> }
  : Record<string, unknown>;

/**
 * Metadata and guard configuration for a command.
 */
export type CommandMetadata = {
  description?: string;
  usage?: string;
  category?: string;
  aliases?: string[];
  userPermissions?: PermissionResolvable[];
  botPermissions?: PermissionResolvable[];
  guilds?: string[];
  guildOnly?: boolean;
  dmOnly?: boolean;
  ownerOnly?: boolean;
  cooldown?: number | CooldownConfig;
  hidden?: boolean;
};

/**
 * Command data including its primary trigger `name`.
 */
export type CommandData = { name: string } & CommandMetadata;

/**
 * Reason a command invocation was denied before execution.
 */
export type CommandDeniedReason =
  | "guild-only"
  | "dm-only"
  | "owner-only"
  | "guild-restricted"
  | "user-permissions"
  | "bot-permissions";

/**
 * Context passed to `onCommandDenied` hooks.
 */
export type CommandDeniedContext = {
  reason: CommandDeniedReason;
  message: Message;
  client: Client;
  conflux: Conflux;
  command: CommandData;
  commandName: string;
};

/**
 * Context passed to `onCooldown` hooks.
 */
export type CommandCooldownContext = {
  message: Message;
  client: Client;
  conflux: Conflux;
  command: CommandData;
  commandName: string;
  remainingMs: number;
};

/**
 * Context passed to `onArgError` hooks when declarative argument parsing fails.
 */
export type CommandArgErrorContext = {
  message: Message;
  client: Client;
  conflux: Conflux;
  command: CommandData;
  commandName: string;
  argName: string;
  error: string;
};

/**
 * Per-invocation execution context passed to commands and middleware.
 */
export type CommandContext<TArgs = Record<string, unknown>> = {
  /** The triggering Fluxer message. */
  message: Message;
  /** The Fluxer `Client` instance. */
  client: Client;
  /** The `Conflux` runtime instance. */
  conflux: Conflux;
  /** Raw tokenized arguments (excluding command name / subcommand name). */
  rawArgs: string[];
  /** Parsed typed arguments when `args` schema is declared, or empty object. */
  args: TArgs;
  /** The matched prefix string. */
  prefix: string;
  /** Command metadata (`name`, `aliases`, `cooldown`, etc.). */
  data: CommandData;
  /** The trigger string actually typed by the user (command name or alias). */
  commandName: string;
  /** Matched subcommand name, if a subcommand was dispatched. */
  subcommandName?: string;
  /** Per-invocation key-value store for sharing data between middleware and handlers. */
  state: Map<string, unknown>;
  /** Convenience helper to set a value in `ctx.state`. */
  set<T = unknown>(key: string, value: T): void;
  /** Convenience helper to read a typed value from `ctx.state`. */
  get<T = unknown>(key: string): T | undefined;
  /** Halts further middleware and command execution cleanly without throwing an error. */
  stop(): void;
  /** Returns whether `stop()` has been called on this context. */
  readonly stopped: boolean;
};

export type MessageCommandAfter<TArgs = Record<string, unknown>> = (
  ctx: CommandContext<TArgs>,
) => void | Promise<void>;

export type MessageCommand<TArgs = Record<string, unknown>> = ((
  ctx: CommandContext<TArgs>,
) => void | Promise<void>) & {
  after?: MessageCommandAfter<TArgs>;
};

/**
 * Subcommand definition nested inside a parent command.
 */
export type SubcommandDefinition<
  S extends CommandArgsSchema | undefined = CommandArgsSchema | undefined,
> = {
  description?: string;
  aliases?: string[];
  args?: S;
  userPermissions?: PermissionResolvable[];
  botPermissions?: PermissionResolvable[];
  guildOnly?: boolean;
  dmOnly?: boolean;
  ownerOnly?: boolean;
  cooldown?: number | CooldownConfig;
  run: (ctx: CommandContext<InferArgs<S>>) => void | Promise<void>;
  after?: (ctx: CommandContext<InferArgs<S>>) => void | Promise<void>;
};

/**
 * Full command definition accepted by `defineCommand()`.
 */
export type CommandDefinition<
  S extends CommandArgsSchema | undefined = CommandArgsSchema | undefined,
> = CommandData & {
  args?: S;
  subcommands?: Record<string, SubcommandDefinition>;
  run?: (ctx: CommandContext<InferArgs<S>>) => void | Promise<void>;
  after?: (ctx: CommandContext<InferArgs<S>>) => void | Promise<void>;
};

/**
 * Middleware hooks for command execution. Both `beforeExecute` and `afterExecute` are optional.
 * Returning `false` or calling `ctx.stop()` from `beforeExecute` halts execution cleanly.
 */
export type CommandMiddleware = {
  beforeExecute?(ctx: CommandContext): boolean | void | Promise<boolean | void>;
  afterExecute?(ctx: CommandContext): void | Promise<void>;
};

/**
 * Loaded and validated command entry with precomputed middleware chain.
 */
export type LoadedCommand = {
  filePath: string;
  directory: string;
  data: CommandData;
  argsSchema?: CommandArgsSchema;
  subcommands: Map<string, { name: string; def: SubcommandDefinition }>;
  run?: MessageCommand;
  after?: MessageCommandAfter;
  /** Precomputed middleware chain (global -> directory chain -> command-specific). */
  middleware: CommandMiddleware[];
};

/**
 * Registry of all discovered commands and middleware.
 */
export type CommandRegistry = {
  commands: LoadedCommand[];
  byTrigger: Map<string, LoadedCommand>;
  globalMiddleware: CommandMiddleware | null;
  directoryMiddleware: Map<string, CommandMiddleware>;
  commandMiddleware: Map<string, CommandMiddleware>;
};
