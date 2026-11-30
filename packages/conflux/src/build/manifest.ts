import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Filename of the build manifest emitted into a bot's output directory.
 */
export const CONFLUX_MANIFEST_FILENAME = "conflux.manifest.json";

/**
 * Schema of the `conflux.manifest.json` file written by `conflux build`.
 */
export type ConfluxBuildManifest = {
  /** Manifest schema version (always `2`). */
  version: 2;
  /** ISO-8601 timestamp when the build completed. */
  builtAt: string;
  /** Relative path to the compiled entry file inside `outDir`. */
  entry: string;
  /** Relative path to the compiled commands directory inside `outDir`. */
  commandsDir: string;
  /** Relative path to the compiled events directory inside `outDir`. */
  eventsDir: string;
  /** Bundled entrypoint keys produced by `tsdown`. */
  entries: string[];
};

/**
 * Writes a {@link ConfluxBuildManifest} to `<outDir>/conflux.manifest.json`.
 *
 * @param outDir - Build output directory.
 * @param manifest - Manifest payload to serialize.
 * @returns Absolute path to the written manifest file.
 */
export function writeBuildManifest(outDir: string, manifest: ConfluxBuildManifest): string {
  const filePath = join(outDir, CONFLUX_MANIFEST_FILENAME);
  writeFileSync(filePath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return filePath;
}

/**
 * Reads and validates `<outDir>/conflux.manifest.json`.
 *
 * @param outDir - Build output directory to inspect.
 * @returns The validated {@link ConfluxBuildManifest}, or `null` if missing, unreadable, or malformed.
 */
export function readBuildManifest(outDir: string): ConfluxBuildManifest | null {
  const filePath = join(outDir, CONFLUX_MANIFEST_FILENAME);
  if (!existsSync(filePath)) {
    return null;
  }
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as Partial<ConfluxBuildManifest>;
    if (
      parsed.version !== 2 ||
      typeof parsed.builtAt !== "string" ||
      typeof parsed.entry !== "string" ||
      typeof parsed.commandsDir !== "string" ||
      typeof parsed.eventsDir !== "string" ||
      !Array.isArray(parsed.entries) ||
      !parsed.entries.every((item) => typeof item === "string")
    ) {
      return null;
    }
    return parsed as ConfluxBuildManifest;
  } catch {
    return null;
  }
}
