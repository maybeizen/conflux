import { spawnSync } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { join } from "node:path";

/**
 * Supported Node.js package managers for scaffolding and installing dependencies.
 */
export type PackageManager = "npm" | "pnpm" | "yarn" | "bun";

function fileExists(path: string): boolean {
  try {
    accessSync(path, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

function commandOnPath(command: string): boolean {
  const probe = process.platform === "win32" ? "where" : "which";
  const result = spawnSync(probe, [command], { stdio: "ignore" });
  return result.status === 0;
}

function detectFromUserAgent(): PackageManager | undefined {
  const ua = process.env.npm_config_user_agent ?? "";
  if (ua.includes("pnpm")) return "pnpm";
  if (ua.includes("yarn")) return "yarn";
  if (ua.includes("bun")) return "bun";
  if (ua.includes("npm")) return "npm";
  return undefined;
}

function detectFromLockfiles(cwd: string): PackageManager | undefined {
  if (fileExists(join(cwd, "pnpm-lock.yaml"))) return "pnpm";
  if (fileExists(join(cwd, "bun.lock")) || fileExists(join(cwd, "bun.lockb"))) {
    return "bun";
  }
  if (fileExists(join(cwd, "yarn.lock"))) return "yarn";
  if (fileExists(join(cwd, "package-lock.json"))) return "npm";
  return undefined;
}

function detectFromPath(): PackageManager | undefined {
  const order: PackageManager[] = ["pnpm", "bun", "yarn", "npm"];
  for (const pm of order) {
    if (commandOnPath(pm)) return pm;
  }
  return undefined;
}

/**
 * Detects the active or preferred package manager for a working directory.
 *
 * @param cwd - Working directory to inspect for lockfiles; defaults to `process.cwd()`.
 * @returns The detected {@link PackageManager}, falling back to `"npm"` if none can be inferred.
 * @remarks
 * Detection runs in priority order:
 * 1. `npm_config_user_agent` environment variable.
 * 2. Lockfiles in `cwd` (`pnpm-lock.yaml`, `bun.lock`/`bun.lockb`, `yarn.lock`, `package-lock.json`).
 * 3. Executables available on `PATH` (`pnpm`, `bun`, `yarn`, `npm`).
 */
export function detectPackageManager(cwd: string = process.cwd()): PackageManager {
  return detectFromUserAgent() ?? detectFromLockfiles(cwd) ?? detectFromPath() ?? "npm";
}

/**
 * Formats the development script invocation command for a given package manager.
 *
 * @param pm - The target package manager.
 * @returns A shell command string that runs the project's `dev` script (e.g. `"pnpm run dev"`).
 */
export function packageManagerRunCommand(pm: PackageManager): string {
  return `${pm} run dev`;
}
