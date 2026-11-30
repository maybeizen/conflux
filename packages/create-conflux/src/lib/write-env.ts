import { constants } from "node:fs";
import { access, chmod, writeFile } from "node:fs/promises";
import { join } from "node:path";

const ENV_EXAMPLE = "FLUXER_BOT_TOKEN=\n";

/**
 * Ensures `.env.example` exists in the scaffolded project and optionally writes a `.env` file containing the bot token.
 *
 * @param targetDir - Absolute or relative path to the scaffolded project directory.
 * @param token - Optional Fluxer bot token to persist into `.env`.
 * @returns A promise that resolves once environment files have been written.
 * @remarks
 * Line breaks (`\r` and `\n`) are stripped from `token` before writing to prevent `.env` key injection.
 * On POSIX platforms, `.env` is restricted to `0o600` permissions (owner read/write only).
 * If `token` is empty after sanitization, `.env` is not created.
 */
export async function writeEnvFiles(targetDir: string, token?: string): Promise<void> {
  const examplePath = join(targetDir, ".env.example");
  try {
    await access(examplePath, constants.F_OK);
  } catch {
    await writeFile(examplePath, ENV_EXAMPLE, "utf8");
  }

  if (token) {
    const sanitized = token.replace(/[\r\n]/g, "").trim();
    if (!sanitized) {
      return;
    }
    const envPath = join(targetDir, ".env");
    await writeFile(envPath, `FLUXER_BOT_TOKEN=${sanitized}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
    if (process.platform !== "win32") {
      try {
        await chmod(envPath, 0o600);
      } catch {
        // Best-effort permission hardening on filesystems that do not support chmod.
      }
    }
  }
}
