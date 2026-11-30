import { existsSync } from "node:fs";
import { dirname, relative } from "node:path";

import { build } from "tsdown";

import { loadCommandRegistry } from "../commands/load-registry.js";
import { loadConfluxConfig } from "../config/load-config.js";
import { collectCommandTreeModulePaths } from "../loader/command-paths.js";
import { collectEventDirectoryModulePaths } from "../loader/directory-modules.js";
import { loadEventHandlerRegistry } from "../loader/event-handlers.js";
import { writeBuildManifest } from "./manifest.js";
import { mergeTsdownOptions } from "./merge-tsdown-options.js";
import { resolveBuiltConfig } from "./resolve-built-config.js";

const SOURCE_EXT = /\.(tsx?|mts|cts)$/i;

/**
 * Options for building a Conflux bot project via {@link buildBotProject}.
 */
export type BuildBotOptions = {
  /** Project root directory (defaults to `process.cwd()`). */
  root?: string;
  /** Override build output directory. */
  outDir?: string;
  /** Enable or disable minification (defaults to `true`). */
  minify?: boolean;
  /** Emit source maps (defaults to `true` when `minify` is `false`, otherwise `false`). */
  sourcemap?: boolean;
  /** Validate compiled command and event modules post-build (defaults to `true`). */
  validate?: boolean;
};

/**
 * Summary returned after a successful bot build.
 */
export type BuildBotResult = {
  /** Absolute path to the build output directory. */
  outDir: string;
  /** Total build duration in milliseconds. */
  durationMs: number;
  /** Number of bundled entrypoints (bot entry, commands, middleware, and event handlers). */
  entryCount: number;
  /** Absolute path to the emitted `conflux.manifest.json` file. */
  manifestPath: string;
};

/**
 * Error thrown when the underlying `tsdown` bundle step fails.
 */
export class BuildFailedError extends Error {
  /** Process exit code associated with the build failure. */
  readonly exitCode: number;

  /**
   * Creates a new {@link BuildFailedError}.
   *
   * @param exitCode - Non-zero exit code.
   * @param cause - Optional underlying bundler error.
   */
  constructor(exitCode: number, cause?: unknown) {
    super(`tsdown build failed with exit code ${exitCode}`);
    this.name = "BuildFailedError";
    this.exitCode = exitCode;
    if (cause !== undefined) {
      this.cause = cause;
    }
  }
}

function toEntryName(entryFile: string, sourcePath: string): string {
  return relative(dirname(entryFile), sourcePath).replaceAll("\\", "/").replace(SOURCE_EXT, "");
}

/**
 * Bundles a Conflux bot project using `tsdown`, validates compiled command and event
 * modules, and emits `conflux.manifest.json`.
 *
 * @param options - Build root, output directory, minification, sourcemap, and validation options.
 * @returns Build metadata including output directory, duration, entrypoint count, and manifest path.
 * @throws Error if the configured entry file does not exist or post-build validation fails.
 * @throws {@link BuildFailedError} if `tsdown` bundling fails.
 */
export async function buildBotProject(options: BuildBotOptions = {}): Promise<BuildBotResult> {
  const startedAt = performance.now();
  const projectRoot = options.root ?? process.cwd();
  const config = await loadConfluxConfig(projectRoot);
  if (!config.entry || !existsSync(config.entry)) {
    throw new Error(`Conflux entry not found: ${config.entry || "(not configured)"}`);
  }

  const targetOutDir = options.outDir ?? config.outDir;
  const entrypoints = [
    config.entry,
    ...collectEventDirectoryModulePaths(config.eventsDir),
    ...collectCommandTreeModulePaths(config.commandsDir),
  ];

  const entry: Record<string, string> = {};
  for (const filePath of entrypoints) {
    entry[toEntryName(config.entry, filePath)] = filePath;
  }

  try {
    await build(
      mergeTsdownOptions(
        {
          format: "esm",
          platform: "node",
          dts: false,
          exports: false,
          sourcemap: options.sourcemap ?? options.minify === false,
          minify: options.minify !== false,
          clean: true,
          hash: false,
          fixedExtension: false,
        },
        config.tsdown,
        {
          config: false,
          cwd: config.root,
          entry,
          outDir: targetOutDir,
        },
      ),
    );
  } catch (error: unknown) {
    throw new BuildFailedError(1, error);
  }

  const built = resolveBuiltConfig({ ...config, outDir: targetOutDir });
  if (!built) {
    throw new Error(`Build completed but expected entry was not found in ${targetOutDir}`);
  }

  if (options.validate !== false) {
    await Promise.all([
      loadCommandRegistry(built.commandsDir, { caseSensitive: config.caseSensitive }),
      loadEventHandlerRegistry(built.eventsDir),
    ]);
  }

  const manifestPath = writeBuildManifest(targetOutDir, {
    version: 2,
    builtAt: new Date().toISOString(),
    entry: relative(targetOutDir, built.entry).replaceAll("\\", "/"),
    commandsDir: relative(targetOutDir, built.commandsDir).replaceAll("\\", "/"),
    eventsDir: relative(targetOutDir, built.eventsDir).replaceAll("\\", "/"),
    entries: Object.keys(entry),
  });

  return {
    outDir: targetOutDir,
    durationMs: Math.round(performance.now() - startedAt),
    entryCount: entrypoints.length,
    manifestPath,
  };
}
