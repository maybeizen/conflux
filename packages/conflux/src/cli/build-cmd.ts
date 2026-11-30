import pc from "picocolors";

import { type BuildBotOptions, buildBotProject } from "../build/build-bot.js";

/**
 * Executes the `conflux build` CLI command and prints a summary to stdout.
 *
 * @param options - Build configuration overrides from CLI flags.
 */
export async function runBuildCommand(options: BuildBotOptions = {}): Promise<void> {
  const result = await buildBotProject(options);
  console.log(
    pc.green(
      `[conflux build] Built ${result.entryCount} module(s) to ${result.outDir} in ${result.durationMs}ms`,
    ),
  );
}
