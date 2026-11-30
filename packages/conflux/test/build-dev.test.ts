import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildBotProject,
  BuildFailedError,
  CONFLUX_MANIFEST_FILENAME,
  mergeTsdownOptions,
  readBuildManifest,
  resolveBuiltConfig,
  sourceDirToOutputDir,
  sourceModuleToOutputPath,
  writeBuildManifest,
} from "../src/build/index.js";
import { resolveConfluxConfig } from "../src/config/defaults.js";
import { ensureDevBootstrap } from "../src/dev/dev-bootstrap.js";
import { CONFLUX_DEV_OUT_DIR, resolveDevOutDir } from "../src/dev/dev-out-dir.js";
import {
  isIgnoredWatchFile,
  runProjectDevWatch,
  stopChildGracefully,
} from "../src/dev/watch-project.js";

function createMinimalBotProject(dir: string): void {
  mkdirSync(join(dir, "src", "commands"), { recursive: true });
  mkdirSync(join(dir, "src", "events", "ready"), { recursive: true });
  writeFileSync(
    join(dir, "src", "index.ts"),
    `export const client = { login: async () => {}, on: () => {}, once: () => {} };\n`,
  );
  writeFileSync(
    join(dir, "src", "commands", "ping.ts"),
    `export default { name: "ping", run() {} };\n`,
  );
  writeFileSync(join(dir, "src", "events", "ready", "01.ts"), `export default () => {};\n`);
}

describe("build & dev modules", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    vi.restoreAllMocks();
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("maps source paths to output paths and resolves built config", () => {
    const dir = mkdtempSync(join(tmpdir(), "conflux-paths-"));
    tempDirs.push(dir);
    const outDir = join(dir, "dist");
    const entry = join(dir, "src", "index.ts");

    expect(sourceModuleToOutputPath(outDir, entry, join(dir, "src", "commands", "ping.ts"))).toBe(
      join(outDir, "commands", "ping.js"),
    );
    expect(sourceDirToOutputDir(outDir, entry, join(dir, "src", "events"))).toBe(
      join(outDir, "events"),
    );

    const cfg = resolveConfluxConfig({}, dir);
    expect(resolveBuiltConfig(cfg)).toBeNull();

    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, "index.js"), "export {};\n");
    const built = resolveBuiltConfig(cfg);
    expect(built?.entry).toBe(join(outDir, "index.js"));
  });

  it("merges tsdown options while stripping reserved keys", () => {
    const required = {
      config: false as const,
      cwd: "/app",
      entry: { index: "src/index.ts" },
      outDir: "dist",
    };
    expect(mergeTsdownOptions({ minify: true }, undefined, required)).toEqual({
      minify: true,
      ...required,
    });

    const merged = mergeTsdownOptions(
      { minify: true, sourcemap: false },
      { sourcemap: true, cwd: "/evil", outDir: "/evil", watch: true } as never,
      required,
    );
    expect(merged.sourcemap).toBe(true);
    expect(merged.cwd).toBe("/app");
    expect(merged.outDir).toBe("dist");
    expect(merged.watch).toBeUndefined();
  });

  it("writes, reads, and validates build manifests", () => {
    const dir = mkdtempSync(join(tmpdir(), "conflux-manifest-"));
    tempDirs.push(dir);

    expect(readBuildManifest(dir)).toBeNull();

    const manifest = {
      version: 2 as const,
      builtAt: new Date().toISOString(),
      entry: "index.js",
      commandsDir: "commands",
      eventsDir: "events",
      entries: ["index"],
    };
    const path = writeBuildManifest(dir, manifest);
    expect(path).toBe(join(dir, CONFLUX_MANIFEST_FILENAME));
    expect(readBuildManifest(dir)).toEqual(manifest);

    // Invalid schema returns null
    writeFileSync(path, JSON.stringify({ version: 2, entry: "index.js" }));
    expect(readBuildManifest(dir)).toBeNull();

    // Corrupt JSON returns null
    writeFileSync(path, "{invalid json");
    expect(readBuildManifest(dir)).toBeNull();
  });

  it("builds a bot project end-to-end, emits manifest, and handles build errors", async () => {
    const dir = mkdtempSync(join(tmpdir(), "conflux-build-"));
    tempDirs.push(dir);
    createMinimalBotProject(dir);

    const result = await buildBotProject({ root: dir, minify: false, sourcemap: false });
    expect(result.entryCount).toBe(3);
    expect(existsSync(result.manifestPath)).toBe(true);
    expect(readBuildManifest(result.outDir)?.entries).toHaveLength(3);

    // Build without validation
    const result2 = await buildBotProject({ root: dir, validate: false });
    expect(result2.entryCount).toBe(3);

    // Missing entry throws clear error
    const emptyDir = mkdtempSync(join(tmpdir(), "conflux-build-empty-"));
    tempDirs.push(emptyDir);
    await expect(buildBotProject({ root: emptyDir })).rejects.toThrow(/Conflux entry not found/);

    // Syntax error wraps into BuildFailedError
    const brokenDir = mkdtempSync(join(tmpdir(), "conflux-build-broken-"));
    tempDirs.push(brokenDir);
    mkdirSync(join(brokenDir, "src"), { recursive: true });
    writeFileSync(join(brokenDir, "src", "index.ts"), "export const x = {{{;\n");
    await expect(buildBotProject({ root: brokenDir })).rejects.toBeInstanceOf(BuildFailedError);
    const err = new BuildFailedError(2, new Error("cause"));
    expect(err.exitCode).toBe(2);
    expect(err.cause).toBeInstanceOf(Error);
  });

  it("generates dev bootstrap idempotently and filters watch paths accurately", () => {
    const dir = mkdtempSync(join(tmpdir(), "conflux-dev-boot-"));
    tempDirs.push(dir);
    expect(resolveDevOutDir(dir)).toBe(join(dir, CONFLUX_DEV_OUT_DIR));

    const built = resolveConfluxConfig({}, dir);
    const first = ensureDevBootstrap(dir, built);
    const content = readFileSync(first, "utf8");
    expect(content).toContain("runConflux");
    // Second call skips rewrite when unchanged
    const second = ensureDevBootstrap(dir, built);
    expect(second).toBe(first);

    expect(isIgnoredWatchFile(null)).toBe(true);
    expect(isIgnoredWatchFile("node_modules/pkg/index.js")).toBe(true);
    expect(isIgnoredWatchFile("dist/index.js")).toBe(true);
    expect(isIgnoredWatchFile("src/types.d.ts")).toBe(true);
    expect(isIgnoredWatchFile("src/ping.test.ts")).toBe(true);
    expect(isIgnoredWatchFile("src/ping.spec.js")).toBe(true);
    // Regression check: filename containing "dist" as substring must NOT be ignored
    expect(isIgnoredWatchFile("src/commands/distribute.ts")).toBe(false);
    expect(isIgnoredWatchFile("src/commands/ping.ts")).toBe(false);
  });

  it("stops child processes gracefully via SIGTERM or SIGKILL fallback", async () => {
    await expect(stopChildGracefully(null)).resolves.toBeUndefined();

    const alreadyExited = { exitCode: 0, killed: false } as unknown as ChildProcess;
    await expect(stopChildGracefully(alreadyExited)).resolves.toBeUndefined();

    // SIGTERM triggers exit
    const emitter1 = new EventEmitter();
    const child1 = Object.assign(emitter1, {
      exitCode: null,
      killed: false,
      kill: vi.fn(() => {
        emitter1.emit("exit");
        return true;
      }),
    }) as unknown as ChildProcess;
    await stopChildGracefully(child1, 50);
    expect(child1.kill).toHaveBeenCalledWith("SIGTERM");

    // Timeout escalates to SIGKILL
    const emitter2 = new EventEmitter();
    const child2 = Object.assign(emitter2, {
      exitCode: null,
      killed: false,
      kill: vi.fn(),
    }) as unknown as ChildProcess;
    await stopChildGracefully(child2, 15);
    expect(child2.kill).toHaveBeenCalledWith("SIGTERM");
    expect(child2.kill).toHaveBeenCalledWith("SIGKILL");

    // Synchronous throw on kill resolves cleanly
    const emitter3 = new EventEmitter();
    const child3 = Object.assign(emitter3, {
      exitCode: null,
      killed: false,
      kill: vi.fn(() => {
        throw new Error("ESRCH");
      }),
    }) as unknown as ChildProcess;
    await expect(stopChildGracefully(child3, 50)).resolves.toBeUndefined();
  });

  it("runs dev watcher with AbortController shutdown", async () => {
    const dir = mkdtempSync(join(tmpdir(), "conflux-dev-watch-"));
    tempDirs.push(dir);
    createMinimalBotProject(dir);
    writeFileSync(join(dir, "conflux.config.mjs"), "export default { prefix: '!' };\n");
    writeFileSync(join(dir, ".env"), "FLUXER_BOT_TOKEN=dev_watch_token\n");

    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});

    const controller = new AbortController();
    await runProjectDevWatch(dir, { signal: controller.signal, exitOnShutdown: false });
    expect(existsSync(join(dir, ".conflux", "dev.mjs"))).toBe(true);

    // Trigger file change debounce and rebuild
    writeFileSync(
      join(dir, "src", "commands", "ping.ts"),
      `export default { name: "ping", run() { /* updated */ } };\n`,
    );
    await new Promise((r) => setTimeout(r, 350));

    // Trigger build error path during dev watch
    writeFileSync(join(dir, "src", "commands", "ping.ts"), `export default {{{ broken;\n`);
    await new Promise((r) => setTimeout(r, 350));

    controller.abort();
    // Second abort is a no-op
    controller.abort();
    await new Promise((r) => setTimeout(r, 30));

    // Dev watch with missing entry logs non-BuildFailedError cleanly
    const emptyDir = mkdtempSync(join(tmpdir(), "conflux-dev-empty-"));
    tempDirs.push(emptyDir);
    const controller2 = new AbortController();
    await runProjectDevWatch(emptyDir, { signal: controller2.signal, exitOnShutdown: false });
    controller2.abort();
  });
});
