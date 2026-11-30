import type { InlineConfig } from "tsdown";

/**
 * User-configurable `tsdown` bundler options forwarded from `conflux.config.ts`.
 * Internal keys managed by Conflux (`config`, `configLoader`, `cwd`, `entry`, `filter`, `outDir`, `watch`) are excluded.
 */
export type ConfluxTsdownOptions = Omit<
  InlineConfig,
  "config" | "configLoader" | "cwd" | "entry" | "filter" | "outDir" | "watch"
>;

/**
 * Scope at which command cooldowns are tracked.
 */
export type CooldownScope = "user" | "channel" | "guild" | "global";

/**
 * Default cooldown configuration for commands.
 */
export type CooldownConfig = {
  /** Cooldown duration in milliseconds. */
  duration: number;
  /** Scope for rate limiting (default: `"user"`). */
  scope?: CooldownScope;
};

/**
 * User-facing configuration accepted by `defineConfig()` in `conflux.config.ts`.
 */
export type ConfluxUserConfig = {
  /** Project root directory (defaults to current working directory). */
  root?: string;
  /** Output directory for production builds (defaults to `"dist"`). */
  outDir?: string;
  /** Bot entry file exporting `client` (defaults to `"src/index.ts"`). */
  entry?: string;
  /** Directory containing command and middleware files (defaults to `"src/commands"`). */
  commandsDir?: string;
  /** Directory containing Fluxer event folders (defaults to `"src/events"`). */
  eventsDir?: string;
  /** Explicit bot token (prefer `env` or `.env` files instead of hardcoding). */
  token?: string;
  /** Environment variable name holding the bot token. */
  env?: string;
  /** Custom `.env` file load order (relative to `root`, lowest-to-highest precedence). */
  envFiles?: string[];
  /** Static command prefix or list of prefixes (defaults to `["!"]`). */
  prefix?: string | string[];
  /** Allow mentioning the bot (`@Bot <command>`) as a prefix (defaults to `false`). */
  mentionPrefix?: boolean;
  /** Whether command names/aliases are case-sensitive (defaults to `false`). */
  caseSensitive?: boolean;
  /** Bot owner user IDs allowed to invoke `ownerOnly` commands. */
  owners?: string[];
  /** Global default cooldown applied to commands that don't override `cooldown`. */
  defaultCooldown?: CooldownConfig;
  /** Additional `tsdown` bundler options. */
  tsdown?: ConfluxTsdownOptions;
};

/**
 * Fully resolved Conflux configuration with absolute paths and normalized defaults.
 */
export type ResolvedConfluxConfig = {
  root: string;
  outDir: string;
  entry: string;
  commandsDir: string;
  eventsDir: string;
  token?: string;
  env?: string;
  envFiles?: string[];
  prefix: string[];
  mentionPrefix: boolean;
  caseSensitive: boolean;
  owners: string[];
  defaultCooldown?: CooldownConfig;
  tsdown?: ConfluxTsdownOptions;
};

/**
 * Options passed to `new Conflux(options)` or `createConflux(options)`.
 */
export type ConfluxOptions = {
  root?: string;
  config?: ResolvedConfluxConfig;
};
