import { constants } from "node:fs";
import { access, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, parse, relative, resolve, sep } from "node:path";

import * as p from "@clack/prompts";
import pc from "picocolors";
import validatePackageName from "validate-npm-package-name";

import {
  detectPackageManager,
  type PackageManager,
  packageManagerRunCommand,
} from "./detect-package-manager.js";
import {
  assessOverwriteRisk,
  formatConflictSummary,
  manualInstallationHint,
  requiresOverwriteConfirmation,
} from "./overwrite-risk.js";
import { getDefaultTemplateRoot } from "./paths.js";
import { runGitInit } from "./run-git-init.js";
import { runInstall } from "./run-install.js";
import { scaffoldTemplate } from "./scaffold-template.js";
import { writeEnvFiles } from "./write-env.js";

/**
 * Configuration options for programmatic or CLI-driven project scaffolding via {@link runCreateConflux}.
 */
export type CreateConfluxOptions = {
  /** Target project directory name or path (defaults to `"my-conflux-bot"` in non-interactive mode). */
  name?: string;
  /** Base working directory used to resolve relative target paths; defaults to `process.cwd()`. */
  cwd?: string;
  /** When `true`, skips interactive prompts and applies defaults. */
  yes?: boolean;
  /** Whether to run `git init` in the scaffolded project; prompted interactively when omitted. */
  git?: boolean;
  /** Whether to install dependencies after scaffolding; prompted interactively when omitted. */
  install?: boolean;
  /** Package manager to use for dependency installation; auto-detected when omitted. */
  packageManager?: PackageManager;
};

function validatePackageNameValue(value: string): string | undefined {
  const result = validatePackageName(value);
  if (!result.validForNewPackages) {
    return result.errors?.[0] ?? result.warnings?.[0] ?? "Invalid package name";
  }
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Checks whether `targetDir` may be safely removed recursively prior to scaffolding.
 *
 * @param targetDir - Candidate directory to remove.
 * @param baseCwd - Base working directory that must strictly contain `targetDir`.
 * @returns `true` only when `targetDir` is a strict subdirectory of `baseCwd` and is neither the filesystem root nor the user's home directory.
 */
export function isSafeToRemove(targetDir: string, baseCwd: string): boolean {
  const normalizedTarget = resolve(targetDir);
  const normalizedBase = resolve(baseCwd);
  if (normalizedTarget === normalizedBase) {
    return false;
  }
  if (normalizedTarget === parse(normalizedTarget).root) {
    return false;
  }
  if (normalizedTarget === resolve(homedir())) {
    return false;
  }
  const rel = relative(normalizedBase, normalizedTarget);
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    return false;
  }
  return true;
}

/**
 * Scaffolds a new Conflux v2 bot project interactively or non-interactively.
 *
 * @param options - Scaffolding options controlling target directory, prompts, Git initialization, and dependency installation.
 * @returns A promise resolving to an exit code (`0` on success, `1` on cancellation or error).
 * @example
 * ```ts
 * import { runCreateConflux } from "@confluxjs/create-conflux";
 *
 * const exitCode = await runCreateConflux({
 *   name: "my-bot",
 *   yes: true,
 *   git: false,
 *   install: false,
 * });
 * ```
 * @remarks
 * In non-interactive mode (`yes: true`), scaffolding aborts if the target directory is non-empty.
 * Before clearing an existing non-empty directory in interactive mode, {@link isSafeToRemove} enforces strict path containment inside `baseCwd`.
 */
export async function runCreateConflux(options: CreateConfluxOptions = {}): Promise<number> {
  const baseCwd = options.cwd ?? process.cwd();
  const packageManager = options.packageManager ?? detectPackageManager(baseCwd);
  const templateRoot = getDefaultTemplateRoot();
  const nonInteractive = Boolean(options.yes);

  p.intro(pc.bgCyan(pc.black(" create-conflux v2 ")));

  const trimmedName = options.name?.trim();
  const directoryDefault = trimmedName
    ? isAbsolute(trimmedName) || trimmedName.startsWith(".")
      ? trimmedName
      : `./${trimmedName}`
    : "my-conflux-bot";
  let directoryInput: string;

  if (nonInteractive) {
    directoryInput = trimmedName || "my-conflux-bot";
  } else {
    const prompted = await p.text({
      message: "Project directory",
      placeholder: "my-conflux-bot",
      defaultValue: trimmedName ? directoryDefault : undefined,
      validate(value) {
        if (!value?.trim()) return "Directory is required";
      },
    });

    if (p.isCancel(prompted)) {
      p.cancel("Cancelled");
      return 1;
    }
    directoryInput = prompted;
  }

  const targetDir = resolve(baseCwd, directoryInput.trim());

  const parentDir = dirname(targetDir);
  if (!(await pathExists(parentDir))) {
    p.log.error(`Parent directory does not exist: ${parentDir}`);
    return 1;
  }

  let packageName = basename(targetDir);
  const derivedValidation = validatePackageNameValue(packageName);
  if (derivedValidation) {
    if (nonInteractive) {
      packageName = "my-conflux-bot";
    } else {
      const nameInput = await p.text({
        message: "Package name",
        placeholder: "my-conflux-bot",
        validate(value) {
          if (!value) return "Name is required";
          return validatePackageNameValue(value);
        },
      });
      if (p.isCancel(nameInput)) {
        p.cancel("Cancelled");
        return 1;
      }
      packageName = nameInput.trim();
    }
  }

  let botToken = "";
  if (!nonInteractive) {
    const tokenInput = await p.password({
      message: "Fluxer bot token (optional — press Enter to skip)",
      validate() {
        return undefined;
      },
    });

    if (p.isCancel(tokenInput)) {
      p.cancel("Cancelled");
      return 1;
    }

    botToken = typeof tokenInput === "string" ? tokenInput.trim() : "";
  }

  const overwriteRisk = await assessOverwriteRisk(targetDir, templateRoot, {
    writeEnv: Boolean(botToken),
  });

  if (overwriteRisk.targetIsFile) {
    p.log.error(`Target path "${targetDir}" exists and is not a directory.`);
    return 1;
  }

  if (requiresOverwriteConfirmation(overwriteRisk)) {
    if (nonInteractive) {
      p.log.error(
        `Target directory "${targetDir}" is not empty. Aborting in non-interactive mode to avoid overwriting files.`,
      );
      return 1;
    }
    p.note(formatConflictSummary(overwriteRisk, targetDir), "Existing files");
    const proceed = await p.confirm({
      message: "Overwrite and continue scaffolding this directory?",
      initialValue: false,
    });
    if (p.isCancel(proceed)) {
      p.cancel("Cancelled");
      p.log.info(manualInstallationHint());
      return 1;
    }
    if (!proceed) {
      p.cancel("Cancelled — no files were changed.");
      p.log.info(manualInstallationHint());
      return 1;
    }
  }

  let initGit: boolean;
  if (options.git !== undefined) {
    initGit = options.git;
  } else if (nonInteractive) {
    initGit = true;
  } else {
    const prompted = await p.confirm({
      message: "Initialize a Git repository?",
      initialValue: true,
    });
    if (p.isCancel(prompted)) {
      p.cancel("Cancelled");
      return 1;
    }
    initGit = prompted;
  }

  let runDepsInstall: boolean;
  if (options.install !== undefined) {
    runDepsInstall = options.install;
  } else if (nonInteractive) {
    runDepsInstall = true;
  } else {
    const prompted = await p.confirm({
      message: `Install dependencies with ${packageManager}?`,
      initialValue: true,
    });
    if (p.isCancel(prompted)) {
      p.cancel("Cancelled");
      return 1;
    }
    runDepsInstall = prompted;
  }

  try {
    if (overwriteRisk.targetExists && overwriteRisk.isNonEmpty) {
      if (!isSafeToRemove(targetDir, baseCwd)) {
        throw new Error(`Refusing to clear unsafe target directory: ${targetDir}`);
      }
      await rm(targetDir, { recursive: true, force: true });
    }

    await p.tasks([
      {
        title: "Copy project template",
        async task() {
          await scaffoldTemplate(targetDir, packageName);
        },
      },
      {
        title: "Configure environment",
        async task() {
          await writeEnvFiles(targetDir, botToken || undefined);
        },
      },
      ...(initGit
        ? [
            {
              title: "Initialize Git repository",
              async task() {
                await runGitInit(targetDir);
              },
            },
          ]
        : []),
      ...(runDepsInstall
        ? [
            {
              title: `Install dependencies (${packageManager})`,
              async task() {
                await runInstall(packageManager, targetDir);
              },
            },
          ]
        : []),
    ]);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    p.log.error(message);
    return 1;
  }

  const normalizedBase = resolve(baseCwd);
  const relToBase = relative(normalizedBase, targetDir);
  const relativeTarget = !relToBase
    ? "."
    : relToBase === ".." || relToBase.startsWith(`..${sep}`) || isAbsolute(relToBase)
      ? targetDir
      : relToBase;

  const nextSteps = [
    `cd ${relativeTarget}`,
    ...(botToken ? [] : ["Set FLUXER_BOT_TOKEN in .env (see .env.example)"]),
    packageManagerRunCommand(packageManager),
  ];

  p.outro(
    `${pc.green("Project created!")}\n\n${nextSteps.map((step) => `  ${pc.cyan(step)}`).join("\n")}`,
  );
  return 0;
}
