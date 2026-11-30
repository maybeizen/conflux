import { spawn } from "node:child_process";

import type { PackageManager } from "./detect-package-manager.js";

const INSTALL_ARGS: Record<PackageManager, { command: string; args: string[] }> = {
  bun: { command: "bun", args: ["install"] },
  pnpm: { command: "pnpm", args: ["install"] },
  yarn: { command: "yarn", args: ["install"] },
  npm: { command: "npm", args: ["install"] },
};

/**
 * Installs project dependencies in `cwd` using the specified package manager.
 *
 * @param pm - Package manager to invoke (`npm`, `pnpm`, `yarn`, or `bun`).
 * @param cwd - Project directory in which to run the install command.
 * @returns A promise that resolves when the install command exits with status `0`.
 * @throws \{Error\} Thrown if the package manager cannot be spawned or exits with a non-zero status code or signal.
 */
export function runInstall(pm: PackageManager, cwd: string): Promise<void> {
  const { command, args } = INSTALL_ARGS[pm];
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: "inherit",
      shell: process.platform === "win32",
    });
    child.on("error", reject);
    child.on("close", (code, signal) => {
      if (code === 0) {
        resolve();
      } else if (signal) {
        reject(new Error(`${command} install was terminated by signal ${signal}`));
      } else {
        reject(new Error(`${command} install failed with exit code ${String(code)}`));
      }
    });
  });
}
