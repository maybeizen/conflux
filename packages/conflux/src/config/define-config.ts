import { validateConfluxConfig } from "./defaults.js";
import type { ConfluxUserConfig } from "./types.js";

/**
 * Authoring helper for a type-safe `conflux.config.ts` file.
 *
 * @remarks
 * Validates configuration values eagerly and returns the object unchanged.
 * Relative paths are resolved against the project root (or `--root` CLI flag) at load time.
 *
 * @param config - User configuration options.
 * @returns The validated configuration object.
 * @throws Error if any configuration field is invalid.
 *
 * @example
 * ```ts
 * import { defineConfig } from "@confluxjs/conflux";
 *
 * export default defineConfig({
 *   prefix: ["!", "?"],
 *   mentionPrefix: true,
 *   owners: ["123456789"],
 * });
 * ```
 */
export function defineConfig(config: ConfluxUserConfig = {}): ConfluxUserConfig {
  validateConfluxConfig(config);
  return config;
}
