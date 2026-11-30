import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

import pc from "picocolors";

import { buildBotProject } from "../build/build-bot.js";
import { loadConfluxConfig } from "../config/load-config.js";
import { loadProjectEnv, resolveBotToken } from "../env/index.js";

/**
 * Options for the `conflux check` CLI command.
 */
export type CheckCommandOptions = {
  /** Project root directory (defaults to `process.cwd()`). */
  root?: string;
  /** When `true`, prints loaded `.env` file paths. */
  verbose?: boolean;
};

/**
 * Validates Conflux project configuration, environment/token resolution, entry file,
 * commands, middleware, and event handlers without logging into Fluxer.
 *
 * @param options - Project root and verbosity options.
 * @throws Error if any validation check fails.
 */
export async function runCheckCommand(options: CheckCommandOptions = {}): Promise<void> {
  const projectRoot = options.root ?? process.cwd();
  const config = await loadConfluxConfig(projectRoot);
  const loadedEnv = loadProjectEnv(config.root, { files: config.envFiles });

  const checks: { label: string; ok: boolean; detail: string }[] = [];

  const entryOk = existsSync(config.entry);
  checks.push({
    label: "Entry file",
    ok: entryOk,
    detail: entryOk ? config.entry : `Missing entry file: ${config.entry}`,
  });

  let tokenOk = true;
  let tokenDetail = "Resolved";
  try {
    resolveBotToken(config);
  } catch (error) {
    tokenOk = false;
    tokenDetail = error instanceof Error ? error.message : String(error);
  }
  checks.push({ label: "Bot token", ok: tokenOk, detail: tokenDetail });

  const checkOutDir = join(config.root, ".conflux", ".check-tmp");
  let buildOk = true;
  let buildDetail: string;
  try {
    if (entryOk) {
      const result = await buildBotProject({
        root: projectRoot,
        outDir: checkOutDir,
        minify: false,
        sourcemap: false,
        validate: true,
      });
      buildDetail = `${result.entryCount} module(s) validated in ${result.durationMs}ms`;
    } else {
      buildOk = false;
      buildDetail = "Skipped (entry file missing)";
    }
  } catch (error) {
    buildOk = false;
    buildDetail = error instanceof Error ? error.message : String(error);
  } finally {
    rmSync(checkOutDir, { recursive: true, force: true });
  }
  checks.push({ label: "Build & module validation", ok: buildOk, detail: buildDetail });

  console.log(pc.bold("\nConflux Check"));
  if (options.verbose && loadedEnv.length > 0) {
    console.log(pc.dim(`Loaded env files: ${loadedEnv.join(", ")}`));
  }
  for (const item of checks) {
    const icon = item.ok ? pc.green("✓") : pc.red("✗");
    console.log(
      `  ${icon} ${pc.bold(item.label)}: ${item.ok ? pc.dim(item.detail) : pc.red(item.detail)}`,
    );
  }
  console.log("");

  if (checks.some((c) => !c.ok)) {
    throw new Error("Conflux check failed");
  }
}
