import type { InlineConfig } from "tsdown";

import type { ConfluxTsdownOptions } from "../config/types.js";

const RESERVED_TSDOWN_KEYS = [
  "config",
  "configLoader",
  "cwd",
  "entry",
  "filter",
  "outDir",
  "watch",
] as const satisfies readonly (keyof InlineConfig)[];

/**
 * Merges Conflux default `tsdown` options, user-supplied `tsdown` overrides, and
 * Conflux-managed required keys (stripping reserved keys from user overrides).
 *
 * @param defaults - Default `tsdown` options.
 * @param user - Optional user overrides from `conflux.config`.
 * @param required - Internal keys controlled exclusively by Conflux.
 * @returns Final `InlineConfig` passed to `tsdown.build()`.
 */
export function mergeTsdownOptions(
  defaults: InlineConfig,
  user: ConfluxTsdownOptions | undefined,
  required: Pick<InlineConfig, "config" | "cwd" | "entry" | "outDir">,
): InlineConfig {
  if (!user) {
    return { ...defaults, ...required };
  }
  const extra = { ...(user as InlineConfig) };
  for (const key of RESERVED_TSDOWN_KEYS) {
    delete extra[key];
  }
  return { ...defaults, ...extra, ...required };
}
