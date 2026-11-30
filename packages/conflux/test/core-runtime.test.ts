import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Client } from "@fluxerjs/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MemoryCooldownStore } from "../src/commands/cooldown.js";
import { resolveConfluxConfig } from "../src/config/defaults.js";
import { Conflux, createConflux } from "../src/core/conflux.js";
import * as mainEntry from "../src/entries/index.js";
import * as runtimeEntry from "../src/entries/runtime.js";
import {
  defaultConfluxErrorHandler,
  invokeConfluxErrorHandler,
  runConflux,
} from "../src/runtime/index.js";

describe("core Conflux & runtime", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    vi.restoreAllMocks();
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("exports expected public API from entries/index and entries/runtime", () => {
    expect(mainEntry.Conflux).toBe(Conflux);
    expect(mainEntry.createConflux).toBe(createConflux);
    expect(runtimeEntry.runConflux).toBe(runConflux);
    expect(runtimeEntry.defaultConfluxErrorHandler).toBe(defaultConfluxErrorHandler);
  });

  it("manages prefixes, secrets, cooldown store, event halting, hooks, and shutdown", async () => {
    const conflux = createConflux({
      config: resolveConfluxConfig({ prefix: [] }, "/tmp"),
    });

    // Empty config prefix falls back to ["!"]
    expect(await conflux.resolvePrefixes()).toEqual(["!"]);

    conflux.setPrefix(() => ["", "?", "!!"]);
    expect(await conflux.resolvePrefixes()).toEqual(["?", "!!"]);

    conflux.setPrefix(() => "$");
    expect(await conflux.resolvePrefixes()).toEqual(["$"]);

    const store = new MemoryCooldownStore(5);
    conflux.setCooldownStore(store);
    expect(conflux.cooldowns).toBe(store);

    conflux.registerSecret("ab");
    conflux.registerSecret("super_secret_token");
    conflux.registerSecret("super_secret_token");

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    await conflux.reportError(new Error("leaked super_secret_token"), {
      scope: "command",
      commandName: "ping",
    });
    expect(errorSpy).toHaveBeenCalledWith(
      "[conflux:command] command=ping",
      expect.stringContaining("[REDACTED]"),
    );

    // Custom error handler that throws falls back to default handler
    conflux.setErrorHandler(() => {
      throw new Error("handler-crash");
    });
    await conflux.reportError("plain-string-error", { scope: "event", eventName: "ready" });
    expect(errorSpy).toHaveBeenCalledWith("[conflux:event] event=ready", "plain-string-error");
    expect(errorSpy).toHaveBeenCalledWith(
      "[conflux:lifecycle]",
      expect.stringContaining("handler-crash"),
    );

    // Notify hooks: no-op when unset, reportError when throwing
    const reported: unknown[] = [];
    conflux.setErrorHandler((err) => {
      reported.push(err);
    });

    const baseCtx = {
      message: {} as never,
      client: {} as never,
      conflux,
      command: { name: "test" },
      commandName: "test",
    };

    await conflux.notifyCommandDenied({ ...baseCtx, reason: "owner-only" });
    await conflux.notifyCooldown({ ...baseCtx, remainingMs: 1000 });
    await conflux.notifyArgError({ ...baseCtx, argName: "x", error: "bad" });
    expect(reported).toHaveLength(0);

    conflux.onCommandDenied(() => {
      throw new Error("denied-err");
    });
    conflux.onCooldown(() => {
      throw new Error("cooldown-err");
    });
    conflux.onArgError(() => {
      throw new Error("arg-err");
    });
    await conflux.notifyCommandDenied({ ...baseCtx, reason: "owner-only" });
    await conflux.notifyCooldown({ ...baseCtx, remainingMs: 1000 });
    await conflux.notifyArgError({ ...baseCtx, argName: "x", error: "bad" });
    expect(reported).toHaveLength(3);

    // Shutdown hooks + client.destroy() error reporting + idempotency
    const hookOrder: string[] = [];
    conflux.onShutdown(() => {
      hookOrder.push("hook-1");
    });
    conflux.onShutdown(() => {
      hookOrder.push("hook-2");
      throw new Error("shutdown-hook-err");
    });
    const destroy = vi.fn().mockRejectedValue(new Error("destroy-err"));
    conflux.client = { destroy } as unknown as Client;

    await conflux.stop();
    await conflux.stop(); // idempotent second call
    expect(conflux.isEventsHalted()).toBe(true);
    expect(hookOrder).toEqual(["hook-1", "hook-2"]);
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(reported).toHaveLength(5);
  });

  it("handles Error without stack in defaultConfluxErrorHandler and invokeConfluxErrorHandler", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const noStackErr = new Error("no-stack");
    noStackErr.stack = undefined;
    defaultConfluxErrorHandler(noStackErr, { scope: "lifecycle" });
    expect(errorSpy).toHaveBeenCalledWith("[conflux:lifecycle]", "no-stack");

    const okHandler = vi.fn();
    await invokeConfluxErrorHandler(okHandler, "boom", { scope: "command", commandName: "x" });
    expect(okHandler).toHaveBeenCalledWith("boom", { scope: "command", commandName: "x" });
  });

  it("boots a complete bot project with runConflux", async () => {
    const dir = mkdtempSync(join(tmpdir(), "conflux-run-"));
    tempDirs.push(dir);
    mkdirSync(join(dir, "src", "commands"), { recursive: true });
    mkdirSync(join(dir, "src", "events", "ready"), { recursive: true });

    writeFileSync(
      join(dir, "src", "index.mjs"),
      `
      export const client = {
        user: { id: "bot-1" },
        handlers: new Map(),
        on(ev, fn) { this.handlers.set(ev, fn); },
        once() {},
        async login(token) { this.loggedInToken = token; },
        async destroy() { this.destroyed = true; },
      };
      export function configure(conflux) {
        conflux.onShutdown(() => {});
      }
      `,
    );
    writeFileSync(
      join(dir, "src", "commands", "ping.mjs"),
      `export default { name: "ping", run() {} };\n`,
    );
    writeFileSync(join(dir, "src", "events", "ready", "01.mjs"), `export default () => {};\n`);
    writeFileSync(join(dir, ".env"), "FLUXER_BOT_TOKEN=test_run_token_9999\n");

    const prevNodeEnv = process.env.NODE_ENV;
    const prevToken = process.env.FLUXER_BOT_TOKEN;
    delete process.env.FLUXER_BOT_TOKEN;

    try {
      const conflux = await runConflux({
        root: dir,
        entry: join(dir, "src", "index.mjs"),
        commandsDir: join(dir, "src", "commands"),
        eventsDir: join(dir, "src", "events"),
        production: true,
        handleSignals: false,
      });
      expect(process.env.NODE_ENV).toBe("production");
      expect(conflux.commands?.commands).toHaveLength(1);
      expect((conflux.client as unknown as { loggedInToken: string }).loggedInToken).toBe(
        "test_run_token_9999",
      );
      await conflux.stop();

      // Signal handling attaches SIGINT/SIGTERM and stops cleanly
      const onceSpy = vi.spyOn(process, "once");
      const exitSpy = vi.spyOn(process, "exit").mockImplementation((() => {}) as never);
      const confluxSig = await runConflux({
        root: dir,
        entry: join(dir, "src", "index.mjs"),
        commandsDir: join(dir, "src", "commands"),
        eventsDir: join(dir, "src", "events"),
      });
      const sigintCall = onceSpy.mock.calls.find(([ev]) => ev === "SIGINT");
      expect(sigintCall).toBeDefined();
      (sigintCall![1] as () => void)();
      await new Promise((r) => setTimeout(r, 20));
      expect(confluxSig.isEventsHalted()).toBe(true);
      expect(exitSpy).toHaveBeenCalledWith(0);

      // Missing entry throws
      await expect(
        runConflux({
          root: dir,
          entry: join(dir, "src", "missing.mjs"),
          handleSignals: false,
        }),
      ).rejects.toThrow(/Conflux entry not found/);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      if (prevToken === undefined) {
        delete process.env.FLUXER_BOT_TOKEN;
      } else {
        process.env.FLUXER_BOT_TOKEN = prevToken;
      }
    }
  });
});
