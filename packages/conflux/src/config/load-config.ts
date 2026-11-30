import { existsSync, mkdirSync, rmSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { build } from "tsdown";

import { CONFIG_FILENAMES, resolveConfluxConfig } from "./defaults.js";
import type { ConfluxUserConfig, ResolvedConfluxConfig } from "./types.js";

const TS_CONFIG_EXTENSIONS = new Set([".ts", ".mts", ".cts"]);

function isResolvedConfig(value: unknown): value is ResolvedConfluxConfig {
  if (!value || typeof value !== "object") {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record.root === "string" &&
    typeof record.entry === "string" &&
    typeof record.outDir === "string" &&
    Array.isArray(record.prefix) &&
    typeof record.mentionPrefix === "boolean"
  );
}

/**
 * Finds the first matching `conflux.config.*` file in `root`.
 *
 * @param root - Project root directory to search.
 * @returns Absolute path to the discovered config file, or `null` if none exists.
 */
export function findConfigPath(root: string): string | null {
  for (const name of CONFIG_FILENAMES) {
    const filePath = resolve(root, name);
    if (existsSync(filePath)) {
      return filePath;
    }
  }
  return null;
}

async function importConfigModule(
  configPath: string,
  root: string,
): Promise<Record<string, unknown>> {
  const ext = extname(configPath).toLowerCase();
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  if (!TS_CONFIG_EXTENSIONS.has(ext)) {
    const url = `${pathToFileURL(configPath).href}?t=${stamp}`;
    return (await import(url)) as Record<string, unknown>;
  }

  const cacheDir = join(resolve(root), ".conflux", ".config-cache");
  mkdirSync(cacheDir, { recursive: true });
  const entryName = `conflux-config-${stamp}`;
  const outFile = join(cacheDir, `${entryName}.mjs`);

  try {
    await build({
      config: false,
      cwd: resolve(root),
      entry: { [entryName]: configPath },
      outDir: cacheDir,
      format: "esm",
      platform: "node",
      dts: false,
      clean: false,
      minify: false,
      sourcemap: false,
      logLevel: "silent",
      fixedExtension: true,
    });
    return (await import(pathToFileURL(outFile).href)) as Record<string, unknown>;
  } finally {
    rmSync(outFile, { force: true });
  }
}

/**
 * Loads and resolves `conflux.config.*` from `root`, falling back to defaults when no config file exists.
 *
 * @remarks
 * TypeScript config files (`.ts`, `.mts`, `.cts`) are bundled on the fly into a temporary
 * cache file and cleaned up immediately after import. Both plain object exports and
 * synchronous or asynchronous factory functions are supported.
 *
 * @param root - Project root directory.
 * @returns The fully resolved Conflux configuration.
 */
export async function loadConfluxConfig(root: string): Promise<ResolvedConfluxConfig> {
  const configPath = findConfigPath(root);
  if (!configPath) {
    return resolveConfluxConfig({}, root);
  }
  const imported = await importConfigModule(configPath, root);
  const exported = imported.default ?? imported;
  if (typeof exported === "function") {
    const result = await (exported as () => unknown | Promise<unknown>)();
    if (isResolvedConfig(result)) {
      return result;
    }
    return resolveConfluxConfig((result ?? {}) as ConfluxUserConfig, root);
  }
  if (isResolvedConfig(exported)) {
    return exported;
  }
  return resolveConfluxConfig((exported ?? {}) as ConfluxUserConfig, root);
}
