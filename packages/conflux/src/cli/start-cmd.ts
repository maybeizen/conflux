import { existsSync } from "node:fs";
import { join } from "node:path";

import { readBuildManifest } from "../build/manifest.js";
import { resolveBuiltConfig } from "../build/resolve-built-config.js";
import { loadConfluxConfig } from "../config/load-config.js";
import { runConflux } from "../runtime/run-conflux.js";

/**
 * Executes the `conflux start` CLI command in production mode.
 *
 * @remarks
 * Prefers the built artifact described in `conflux.manifest.json`, falls back to
 * auto-detected compiled output in `outDir`, and finally runs directly from source
 * if no build output is present.
 *
 * @param root - Optional project root directory (defaults to `process.cwd()`).
 */
export async function runStartCommand(root?: string): Promise<void> {
  const projectRoot = root ?? process.cwd();
  const config = await loadConfluxConfig(projectRoot);
  const manifest = readBuildManifest(config.outDir);
  if (manifest) {
    const entryPath = join(config.outDir, manifest.entry);
    if (existsSync(entryPath)) {
      await runConflux({
        root: projectRoot,
        config,
        entry: entryPath,
        eventsDir: join(config.outDir, manifest.eventsDir),
        commandsDir: join(config.outDir, manifest.commandsDir),
        production: true,
      });
      return;
    }
  }
  const built = resolveBuiltConfig(config);
  if (built) {
    await runConflux({
      root: projectRoot,
      config,
      entry: built.entry,
      eventsDir: built.eventsDir,
      commandsDir: built.commandsDir,
      production: true,
    });
    return;
  }
  await runConflux({ root: projectRoot, config, production: true });
}
