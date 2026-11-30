import { spawn } from "node:child_process";

/**
 * Initializes a new Git repository in the specified directory by running `git init`.
 *
 * @param cwd - Directory in which to initialize the Git repository.
 * @returns A promise that resolves when `git init` exits with status `0`.
 * @throws \{Error\} Thrown if `git` cannot be spawned or exits with a non-zero status code or signal.
 */
export function runGitInit(cwd: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("git", ["init"], {
      cwd,
      stdio: "inherit",
      shell: process.platform === "win32",
    });
    child.on("error", reject);
    child.on("close", (code, signal) => {
      if (code === 0) {
        resolve();
      } else if (signal) {
        reject(new Error(`git init was terminated by signal ${signal}`));
      } else {
        reject(new Error(`git init failed with exit code ${String(code)}`));
      }
    });
  });
}
