import { existsSync } from "node:fs";

import type { ResolvedConfluxConfig } from "../config/types.js";
import { sourceDirToOutputDir, sourceModuleToOutputPath } from "./paths.js";

/**
 * Resolves a configuration's `entry`, `eventsDir`, and `commandsDir` to their compiled
 * locations inside `config.outDir` if the compiled entry file (`.js` or `.mjs`) exists.
 *
 * @param config - Resolved Conflux configuration pointing to source paths.
 * @returns A new config pointing to compiled output paths, or `null` if the built entry does not exist.
 */
export function resolveBuiltConfig(config: ResolvedConfluxConfig): ResolvedConfluxConfig | null {
  const jsEntry = sourceModuleToOutputPath(config.outDir, config.entry, config.entry);
  const mjsEntry = jsEntry.replace(/\.js$/, ".mjs");
  const builtEntry = existsSync(jsEntry) ? jsEntry : existsSync(mjsEntry) ? mjsEntry : null;
  if (!builtEntry) {
    return null;
  }
  return {
    ...config,
    entry: builtEntry,
    eventsDir: sourceDirToOutputDir(config.outDir, config.entry, config.eventsDir),
    commandsDir: sourceDirToOutputDir(config.outDir, config.entry, config.commandsDir),
  };
}
