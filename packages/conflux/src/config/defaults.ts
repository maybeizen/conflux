import { resolve } from "node:path";

import type { ConfluxUserConfig, CooldownScope, ResolvedConfluxConfig } from "./types.js";

/**
 * Ordered list of supported `conflux.config.*` filenames checked at the project root.
 */
export const CONFIG_FILENAMES = [
  "conflux.config.ts",
  "conflux.config.mts",
  "conflux.config.cts",
  "conflux.config.js",
  "conflux.config.mjs",
  "conflux.config.cjs",
] as const;

const VALID_COOLDOWN_SCOPES = new Set<CooldownScope>(["user", "channel", "guild", "global"]);

/**
 * Normalizes a prefix option into a non-empty array of prefix strings.
 *
 * @param prefix - Single prefix string, array of prefix strings, or `undefined`.
 * @returns Normalized prefix list (defaults to `["!"]` when `prefix` is `undefined`).
 */
export function resolvePrefixList(prefix?: string | string[]): string[] {
  if (prefix === undefined) {
    return ["!"];
  }
  const list = Array.isArray(prefix) ? prefix : [prefix];
  return list.filter((p) => typeof p === "string" && p.length > 0);
}

/**
 * Validates user-supplied Conflux configuration fields.
 *
 * @param config - User configuration object to validate.
 * @throws Error if `prefix`, `owners`, or `defaultCooldown` has an invalid type or value.
 */
export function validateConfluxConfig(config: ConfluxUserConfig): void {
  if (config.prefix !== undefined) {
    const valid =
      typeof config.prefix === "string" ||
      (Array.isArray(config.prefix) && config.prefix.every((item) => typeof item === "string"));
    if (!valid) {
      throw new Error("conflux.config: `prefix` must be a string or an array of strings");
    }
  }
  if (
    config.owners !== undefined &&
    (!Array.isArray(config.owners) || !config.owners.every((id) => typeof id === "string"))
  ) {
    throw new Error("conflux.config: `owners` must be an array of user ID strings");
  }
  if (config.defaultCooldown !== undefined) {
    const { duration, scope } = config.defaultCooldown;
    if (typeof duration !== "number" || !Number.isFinite(duration) || duration < 0) {
      throw new Error("conflux.config: `defaultCooldown.duration` must be a non-negative number");
    }
    if (scope !== undefined && !VALID_COOLDOWN_SCOPES.has(scope)) {
      throw new Error(
        'conflux.config: `defaultCooldown.scope` must be one of "user", "channel", "guild", or "global"',
      );
    }
  }
}

/**
 * Validates a user configuration object and resolves all relative paths and defaults.
 *
 * @param config - User configuration object.
 * @param root - Base directory used to resolve relative paths.
 * @returns Fully resolved configuration with absolute paths and normalized defaults.
 * @throws Error if configuration validation fails.
 */
export function resolveConfluxConfig(
  config: ConfluxUserConfig,
  root: string,
): ResolvedConfluxConfig {
  validateConfluxConfig(config);
  const resolvedRoot = resolve(root, config.root ?? ".");
  return {
    root: resolvedRoot,
    outDir: resolve(resolvedRoot, config.outDir ?? "dist"),
    entry: resolve(resolvedRoot, config.entry ?? "src/index.ts"),
    commandsDir: resolve(resolvedRoot, config.commandsDir ?? "src/commands"),
    eventsDir: resolve(resolvedRoot, config.eventsDir ?? "src/events"),
    token: config.token,
    env: config.env,
    envFiles: config.envFiles,
    prefix: resolvePrefixList(config.prefix),
    mentionPrefix: config.mentionPrefix ?? false,
    caseSensitive: config.caseSensitive ?? false,
    owners: config.owners ?? [],
    defaultCooldown: config.defaultCooldown,
    tsdown: config.tsdown,
  };
}
