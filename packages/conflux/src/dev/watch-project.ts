import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, watch } from "node:fs";
import { dirname, join } from "node:path";

import pc from "picocolors";

import { buildBotProject, BuildFailedError } from "../build/build-bot.js";
import { resolveBuiltConfig } from "../build/resolve-built-config.js";
import { findConfigPath, loadConfluxConfig } from "../config/load-config.js";
import { ensureDevBootstrap } from "./dev-bootstrap.js";
import { resolveDevOutDir } from "./dev-out-dir.js";

const RESTART_DEBOUNCE_MS = 200;
const CHILD_KILL_TIMEOUT_MS = 3000;
const IGNORED_DIRECTORY_SEGMENTS = new Set(["node_modules", ".git", ".conflux", "dist", ".turbo"]);
const IGNORED_FILE_PATTERNS = [/\.d\.(?:ts|mts|cts)$/i, /\.(?:test|spec)\.[^/]+$/i];

/**
 * Returns whether a changed path reported by `fs.watch` should be ignored by `conflux dev`.
 *
 * @param filename - Relative or absolute path reported by `fs.watch`, or `null`.
 * @returns `true` if the path belongs to an ignored directory or matches a declaration/test pattern.
 */
export function isIgnoredWatchFile(filename: string | null): boolean {
  if (!filename) {
    return true;
  }
  const normalized = filename.replaceAll("\\", "/");
  const segments = normalized.split("/");
  if (segments.some((segment) => IGNORED_DIRECTORY_SEGMENTS.has(segment))) {
    return true;
  }
  return IGNORED_FILE_PATTERNS.some((pattern) => pattern.test(normalized));
}

function watchDirectory(
  path: string,
  onChange: (filename: string) => void,
  watchers: ReturnType<typeof watch>[],
): void {
  if (!existsSync(path)) {
    return;
  }
  try {
    const watcher = watch(path, { recursive: true }, (_eventType, filename) => {
      if (isIgnoredWatchFile(filename)) {
        return;
      }
      onChange(filename!);
    });
    watcher.on("error", () => {});
    watchers.push(watcher);
  } catch {
    return;
  }
}

function watchFile(
  path: string,
  onChange: (filename: string) => void,
  watchers: ReturnType<typeof watch>[],
): void {
  if (!existsSync(path)) {
    return;
  }
  try {
    const watcher = watch(path, () => onChange(path));
    watcher.on("error", () => {});
    watchers.push(watcher);
  } catch {
    return;
  }
}

/**
 * Stops a child process gracefully with `SIGTERM`, escalating to `SIGKILL` after a timeout.
 *
 * @param child - Running child process handle, or `null`.
 * @param timeoutMs - Milliseconds to wait before sending `SIGKILL` (defaults to `3000`).
 */
export function stopChildGracefully(
  child: ChildProcess | null,
  timeoutMs = CHILD_KILL_TIMEOUT_MS,
): Promise<void> {
  if (!child || child.exitCode !== null || child.killed) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // Process already exited before escalation.
      }
      resolve();
    }, timeoutMs);

    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });

    try {
      child.kill("SIGTERM");
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

/**
 * Optional controls for {@link runProjectDevWatch}.
 */
export type DevWatchOptions = {
  /** Optional `AbortSignal` to stop watchers and child process programmatically. */
  signal?: AbortSignal;
  /** Whether `SIGINT`/`SIGTERM` should call `process.exit(0)` (default: `true`). */
  exitOnShutdown?: boolean;
};

/**
 * Starts the Conflux development watcher: bundles to `.conflux/`, spawns the bot
 * process, and rebuilds/restarts automatically when source, config, or `.env` files change.
 *
 * @param root - Project root directory (defaults to `process.cwd()`).
 * @param options - Optional programmatic shutdown controls.
 */
export async function runProjectDevWatch(
  root?: string,
  options: DevWatchOptions = {},
): Promise<void> {
  const projectRoot = root ?? process.cwd();
  const devOutDir = resolveDevOutDir(projectRoot);
  const watchers: ReturnType<typeof watch>[] = [];
  let child: ChildProcess | null = null;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let shuttingDown = false;
  let building = false;
  let rebuildQueued = false;

  const startChild = async (entryPath: string): Promise<void> => {
    const previous = child;
    child = null;
    await stopChildGracefully(previous);
    if (shuttingDown) {
      return;
    }
    const next = spawn(process.execPath, [entryPath], {
      cwd: projectRoot,
      stdio: "inherit",
      env: { ...process.env, NODE_ENV: "development" },
    });
    child = next;
    next.on("exit", (code, signal) => {
      if (shuttingDown || child !== next) {
        return;
      }
      if (signal === "SIGTERM" || signal === "SIGKILL") {
        return;
      }
      if (code !== 0 && code !== null) {
        console.error(
          pc.red(`[conflux dev] Process exited with code ${code}. Waiting for changes...`),
        );
      }
    });
  };

  const rebuildAndRestart = async (changedFile?: string): Promise<void> => {
    if (building) {
      rebuildQueued = true;
      return;
    }
    building = true;
    try {
      if (changedFile) {
        console.log(pc.dim(`[conflux dev] Change detected (${changedFile}), rebuilding...`));
      }
      const result = await buildBotProject({
        root: projectRoot,
        outDir: devOutDir,
        minify: false,
        sourcemap: true,
      });
      const config = await loadConfluxConfig(projectRoot);
      const built = resolveBuiltConfig({ ...config, outDir: devOutDir });
      if (!built) {
        throw new Error(`Dev build missing entry in ${devOutDir}`);
      }
      const runnerPath = ensureDevBootstrap(projectRoot, built);
      console.log(
        pc.green(`[conflux dev] Built ${result.entryCount} module(s) in ${result.durationMs}ms`),
      );
      await startChild(runnerPath);
    } catch (error: unknown) {
      if (error instanceof BuildFailedError) {
        console.error(
          pc.red(
            `\n[conflux dev] Build failed (exit ${error.exitCode}). Fix the error above and save to retry.`,
          ),
        );
      } else {
        const message = error instanceof Error ? error.message : String(error);
        console.error(pc.red(`\n[conflux dev] ${message}`));
      }
    } finally {
      building = false;
      if (rebuildQueued && !shuttingDown) {
        rebuildQueued = false;
        await rebuildAndRestart();
      }
    }
  };

  const scheduleRestart = (changedFile: string): void => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      void rebuildAndRestart(changedFile);
    }, RESTART_DEBOUNCE_MS);
  };

  const config = await loadConfluxConfig(projectRoot);
  const watchTargets = new Set<string>([
    dirname(config.entry),
    config.eventsDir,
    config.commandsDir,
  ]);
  const configPath = findConfigPath(projectRoot);
  if (configPath) {
    watchFile(configPath, scheduleRestart, watchers);
  }
  for (const envName of [".env", ".env.local", ".env.development", ".env.development.local"]) {
    watchFile(join(projectRoot, envName), scheduleRestart, watchers);
  }
  for (const target of watchTargets) {
    watchDirectory(target, scheduleRestart, watchers);
  }

  const shutdown = (): void => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    process.off("SIGINT", shutdown);
    process.off("SIGTERM", shutdown);
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    for (const watcher of watchers) {
      watcher.close();
    }
    void stopChildGracefully(child).finally(() => {
      if (options.exitOnShutdown !== false) {
        process.exit(0);
      }
    });
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  options.signal?.addEventListener("abort", shutdown, { once: true });

  await rebuildAndRestart();
}
