import { readdir, stat } from "node:fs/promises";
import { join, relative } from "node:path";

/**
 * URL to the Conflux v2 manual installation guide shown when scaffolding is aborted.
 */
export const MANUAL_INSTALL_URL = "https://conflux.js.org/guides/manual-installation";

/**
 * Assessment of existing filesystem entries in the target scaffolding directory.
 */
export type OverwriteRisk = {
  /** Whether the target path currently exists on disk. */
  targetExists: boolean;
  /** Whether the target path exists as a non-directory entry (such as a regular file). */
  targetIsFile: boolean;
  /** Whether the target exists and contains at least one entry (or is a file). */
  isNonEmpty: boolean;
  /** POSIX-style relative paths of template files that already exist inside the target directory. */
  conflictingPaths: string[];
  /** Whether writing a bot token would overwrite an existing `.env` file in the target directory. */
  willOverwriteEnv: boolean;
};

async function walkFiles(root: string, dir: string, out: string[]): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      await walkFiles(root, full, out);
      continue;
    }
    if (entry.isFile()) {
      out.push(relative(root, full).split("\\").join("/"));
    }
  }
}

async function directoryIsEmpty(dir: string): Promise<boolean> {
  const entries = await readdir(dir);
  return entries.length === 0;
}

/**
 * Recursively lists all file paths inside `templateRoot` relative to `templateRoot`, excluding `.env`.
 *
 * @param templateRoot - Absolute path to the template directory to walk.
 * @returns A promise resolving to POSIX-normalized relative file paths (with `_gitignore` normalized to `.gitignore`).
 */
export async function listTemplateRelativeFiles(templateRoot: string): Promise<string[]> {
  const files: string[] = [];
  await walkFiles(templateRoot, templateRoot, files);
  return files
    .filter((file) => file !== ".env")
    .map((file) => (file === "_gitignore" ? ".gitignore" : file));
}

/**
 * Inspects `targetDir` against `templateRoot` to determine whether scaffolding would conflict with existing files.
 *
 * @param targetDir - Target project directory to inspect.
 * @param templateRoot - Path to the template directory whose files will be copied.
 * @param options - Additional scaffolding flags affecting conflict detection.
 * @returns A promise resolving to an {@link OverwriteRisk} summary.
 */
export async function assessOverwriteRisk(
  targetDir: string,
  templateRoot: string,
  options: { writeEnv: boolean },
): Promise<OverwriteRisk> {
  let targetExists: boolean;
  let targetIsFile = false;
  let isNonEmpty = false;
  const conflictingPaths: string[] = [];

  try {
    const targetStat = await stat(targetDir);
    targetExists = true;
    if (!targetStat.isDirectory()) {
      targetIsFile = true;
      isNonEmpty = true;
    } else {
      isNonEmpty = !(await directoryIsEmpty(targetDir));
      const templateFiles = await listTemplateRelativeFiles(templateRoot);
      for (const relPath of templateFiles) {
        try {
          await stat(join(targetDir, relPath));
          conflictingPaths.push(relPath);
        } catch {
          // Entry does not exist in targetDir.
        }
      }
    }
  } catch {
    targetExists = false;
  }

  let willOverwriteEnv = false;
  if (options.writeEnv && targetExists && !targetIsFile) {
    try {
      await stat(join(targetDir, ".env"));
      willOverwriteEnv = true;
    } catch {
      // No existing .env in targetDir.
    }
  }

  return {
    targetExists,
    targetIsFile,
    isNonEmpty,
    conflictingPaths,
    willOverwriteEnv,
  };
}

/**
 * Determines whether the assessed {@link OverwriteRisk} requires explicit user confirmation before proceeding.
 *
 * @param risk - The overwrite risk assessment returned by {@link assessOverwriteRisk}.
 * @returns `true` if the target is non-empty, a non-directory file, has conflicting paths, or would overwrite `.env`.
 */
export function requiresOverwriteConfirmation(risk: OverwriteRisk): boolean {
  return (
    risk.targetIsFile ||
    risk.isNonEmpty ||
    risk.conflictingPaths.length > 0 ||
    risk.willOverwriteEnv
  );
}

/**
 * Returns a human-readable hint pointing users to the manual installation documentation.
 *
 * @returns A formatted multi-line message containing {@link MANUAL_INSTALL_URL}.
 */
export function manualInstallationHint(): string {
  return `Quit and set up the project manually instead:\n  ${MANUAL_INSTALL_URL}`;
}

/**
 * Formats an {@link OverwriteRisk} assessment into a readable summary for display before overwrite confirmation.
 *
 * @param risk - The overwrite risk assessment to summarize.
 * @param targetDir - Target project path shown in the summary header.
 * @returns A formatted multi-paragraph warning string.
 */
export function formatConflictSummary(risk: OverwriteRisk, targetDir: string): string {
  const lines: string[] = [];
  if (risk.targetIsFile) {
    lines.push(`${targetDir} already exists and is not a directory.`);
    return lines.join("\n\n");
  }
  if (risk.isNonEmpty) {
    lines.push(`${targetDir} is not empty.`);
  }
  if (risk.conflictingPaths.length > 0) {
    const shown = risk.conflictingPaths.slice(0, 12);
    const extra =
      risk.conflictingPaths.length > shown.length
        ? `\n  …and ${risk.conflictingPaths.length - shown.length} more`
        : "";
    lines.push(
      `These paths would be overwritten:\n${shown.map((p) => `  · ${p}`).join("\n")}${extra}`,
    );
  }
  if (risk.willOverwriteEnv) {
    lines.push("An existing .env file would be replaced with your bot token.");
  }
  if (risk.isNonEmpty && risk.conflictingPaths.length === 0 && !risk.willOverwriteEnv) {
    lines.push("Proceeding will clear existing files in this directory before scaffolding.");
  }
  return lines.join("\n\n");
}
