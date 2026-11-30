import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { buildBotProject } from "../src/build/build-bot.js";
import { runBuildCommand } from "../src/cli/build-cmd.js";
import { runCheckCommand } from "../src/cli/check-cmd.js";
import { runDevCommand } from "../src/cli/dev-cmd.js";
import { CONFLUX_VERSION, runInfoCommand } from "../src/cli/info-cmd.js";
import { CLI_USAGE, parseArgs } from "../src/cli/parse-args.js";
import { runCli } from "../src/cli/run.js";
import { runStartCommand } from "../src/cli/start-cmd.js";
import * as watchModule from "../src/dev/watch-project.js";
import * as runtimeModule from "../src/runtime/run-conflux.js";

function createProject(dir: string): void {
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
  writeFileSync(join(dir, ".env"), "FLUXER_BOT_TOKEN=cli_test_token_1234\n");
}

describe("conflux CLI", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    vi.restoreAllMocks();
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
    delete process.env.FLUXER_BOT_TOKEN;
  });

  it("parses commands and all v2 flags safely", () => {
    expect(
      parseArgs(["build", "--root", "./bot", "--out-dir=out", "--no-minify", "--sourcemap"]),
    ).toEqual({
      command: "build",
      root: "./bot",
      outDir: "out",
      minify: false,
      sourcemap: true,
      help: false,
      version: false,
      verbose: false,
    });

    expect(
      parseArgs([
        "check",
        "--root=./app",
        "-o",
        "custom-dist",
        "--minify",
        "--no-sourcemap",
        "--verbose",
      ]),
    ).toEqual({
      command: "check",
      root: "./app",
      outDir: "custom-dist",
      minify: true,
      sourcemap: false,
      help: false,
      version: false,
      verbose: true,
    });

    // Does not consume next flag as value for --root or --out-dir
    expect(parseArgs(["--root", "--help", "--out-dir", "-v"])).toMatchObject({
      root: null,
      outDir: null,
      help: true,
      version: true,
    });
  });

  it("runs build, check, and info commands", async () => {
    const dir = mkdtempSync(join(tmpdir(), "conflux-cli-"));
    tempDirs.push(dir);
    createProject(dir);

    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    await runBuildCommand({ root: dir, minify: false, sourcemap: false });
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining("[conflux build]"));

    await runCheckCommand({ root: dir, verbose: true });
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining("Conflux Check"));

    await runInfoCommand(dir);
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining(`Conflux v${CONFLUX_VERSION}`));

    // Failing check (missing entry & token)
    const emptyDir = mkdtempSync(join(tmpdir(), "conflux-cli-empty-"));
    tempDirs.push(emptyDir);
    delete process.env.FLUXER_BOT_TOKEN;
    await expect(runCheckCommand({ root: emptyDir })).rejects.toThrow(/Conflux check failed/);
    await runInfoCommand(emptyDir);

    // Failing check (build error with valid entry)
    const brokenDir = mkdtempSync(join(tmpdir(), "conflux-cli-broken-"));
    tempDirs.push(brokenDir);
    mkdirSync(join(brokenDir, "src"), { recursive: true });
    writeFileSync(join(brokenDir, "src", "index.ts"), "export const x = {{{;\n");
    writeFileSync(join(brokenDir, ".env"), "FLUXER_BOT_TOKEN=ok_token_1234\n");
    await expect(runCheckCommand({ root: brokenDir })).rejects.toThrow(/Conflux check failed/);
  });

  it("runs start command across manifest, built fallback, and source fallback", async () => {
    const dir = mkdtempSync(join(tmpdir(), "conflux-start-"));
    tempDirs.push(dir);
    createProject(dir);

    const runSpy = vi.spyOn(runtimeModule, "runConflux").mockResolvedValue({} as never);

    // 1. Source fallback (no build yet)
    await runStartCommand(dir);
    expect(runSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ root: dir, production: true }),
    );

    // 2. Built + manifest path
    await buildBotProject({ root: dir, minify: false });
    await runStartCommand(dir);
    expect(runSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        entry: join(dir, "dist", "index.mjs"),
        production: true,
      }),
    );

    // 3. Built without manifest fallback
    rmSync(join(dir, "dist", "conflux.manifest.json"));
    await runStartCommand(dir);
    expect(runSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        entry: join(dir, "dist", "index.mjs"),
        production: true,
      }),
    );
  });

  it("handles runDevCommand errors cleanly", async () => {
    vi.spyOn(watchModule, "runProjectDevWatch").mockRejectedValue(new Error("watch-boom"));
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const exitSpy = vi.spyOn(process, "exit").mockImplementation((() => {}) as never);

    runDevCommand("/tmp");
    await new Promise((r) => setTimeout(r, 10));
    expect(errSpy).toHaveBeenCalledWith("watch-boom");
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it("dispatches all subcommands and flags in runCli", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await runCli(["--version"])).toBe(0);
    expect(logSpy).toHaveBeenCalledWith(CONFLUX_VERSION);

    expect(await runCli(["--help"])).toBe(0);
    expect(logSpy).toHaveBeenCalledWith(CLI_USAGE);

    expect(await runCli(["not-a-command"])).toBe(1);
    expect(errSpy).toHaveBeenCalledWith(expect.stringContaining("Unknown command: not-a-command"));

    const watchSpy = vi.spyOn(watchModule, "runProjectDevWatch").mockResolvedValue();
    expect(await runCli(["dev", "--root", "/tmp"])).toBe(0);
    expect(await runCli(["run"])).toBe(0);
    expect(await runCli([])).toBe(0);
    expect(watchSpy).toHaveBeenCalledTimes(3);

    const dir = mkdtempSync(join(tmpdir(), "conflux-runcli-"));
    tempDirs.push(dir);
    createProject(dir);

    vi.spyOn(runtimeModule, "runConflux").mockResolvedValue({} as never);
    expect(await runCli(["build", "--root", dir, "--no-minify"])).toBe(0);
    expect(await runCli(["check", "--root", dir])).toBe(0);
    expect(await runCli(["info", "--root", dir])).toBe(0);
    expect(await runCli(["start", "--root", dir])).toBe(0);
  });
});
