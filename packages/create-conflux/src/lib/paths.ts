import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const FALLBACK_VERSION = "2.0.0";

/**
 * Resolves the absolute path to the bundled default Conflux v2 project template.
 *
 * @param baseDir - Optional directory to resolve candidate template paths from; defaults to the current module directory.
 * @returns The absolute filesystem path to the `templates/default` directory.
 * @throws \{Error\} Thrown when no `templates/default` directory can be found in the expected relative locations.
 * @remarks
 * Checks both `../templates/default` (bundled `dist/` layout) and `../../templates/default` (source `src/lib/` layout).
 */
export function getDefaultTemplateRoot(baseDir?: string): string {
  const moduleDir = baseDir ?? dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(moduleDir, "../templates/default"),
    join(moduleDir, "../../templates/default"),
  ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    `Conflux template directory not found. Looked for:\n${candidates.map((c) => `  - ${c}`).join("\n")}`,
  );
}

/**
 * Reads the `@confluxjs/create-conflux` package version from its `package.json`.
 *
 * @param baseDir - Optional directory to search relative `package.json` paths from; defaults to the current module directory.
 * @returns The semantic version string from `package.json`, or a fallback version if unreadable.
 */
export function getPackageVersion(baseDir?: string): string {
  const moduleDir = baseDir ?? dirname(fileURLToPath(import.meta.url));
  const candidates = [join(moduleDir, "../package.json"), join(moduleDir, "../../package.json")];

  for (const candidate of candidates) {
    if (!existsSync(candidate)) {
      continue;
    }
    try {
      const parsed = JSON.parse(readFileSync(candidate, "utf8")) as { version?: unknown };
      if (typeof parsed.version === "string" && parsed.version.trim().length > 0) {
        return parsed.version.trim();
      }
    } catch {
      // Ignore malformed package.json and continue checking candidates.
    }
  }

  return FALLBACK_VERSION;
}
