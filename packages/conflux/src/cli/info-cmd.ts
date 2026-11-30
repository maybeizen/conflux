import { existsSync } from "node:fs";

import pc from "picocolors";

import { discoverCommandPaths } from "../commands/discover-paths.js";
import { findConfigPath, loadConfluxConfig } from "../config/load-config.js";
import { collectEventDirectoryModulePaths } from "../loader/directory-modules.js";

/**
 * Current Conflux CLI and runtime version string.
 */
export const CONFLUX_VERSION = "2.0.0";

/**
 * Executes the `conflux info` CLI command and prints environment, config, and module summary.
 *
 * @param root - Optional project root directory (defaults to `process.cwd()`).
 */
export async function runInfoCommand(root?: string): Promise<void> {
  const projectRoot = root ?? process.cwd();
  const configPath = findConfigPath(projectRoot);
  const config = await loadConfluxConfig(projectRoot);
  const discovered = discoverCommandPaths(config.commandsDir);
  const eventPaths = collectEventDirectoryModulePaths(config.eventsDir);

  console.log(pc.bold(`\nConflux v${CONFLUX_VERSION}`));
  console.log(`  ${pc.cyan("Node.js:")}        ${process.version}`);
  console.log(`  ${pc.cyan("Project root:")}   ${config.root}`);
  console.log(`  ${pc.cyan("Config file:")}    ${configPath ?? "(none — using defaults)"}`);
  console.log(
    `  ${pc.cyan("Entry:")}          ${config.entry} ${existsSync(config.entry) ? pc.green("✓") : pc.yellow("(missing)")}`,
  );
  console.log(`  ${pc.cyan("Output dir:")}     ${config.outDir}`);
  console.log(
    `  ${pc.cyan("Prefixes:")}       ${config.prefix.join(", ")}${config.mentionPrefix ? " (+ @mention)" : ""}`,
  );
  console.log(`  ${pc.cyan("Commands:")}       ${discovered.commandPaths.length} file(s)`);
  console.log(
    `  ${pc.cyan("Middleware:")}     ${discovered.globalMiddlewarePaths.length} global, ${discovered.directoryMiddlewarePaths.size} dir, ${discovered.commandMiddlewarePaths.size} command`,
  );
  console.log(`  ${pc.cyan("Event handlers:")} ${eventPaths.length} file(s)\n`);
}
