import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Client } from "@fluxerjs/core";
import { afterEach, describe, expect, it } from "vitest";

import { Conflux } from "../src/core/conflux.js";
import * as eventsEntry from "../src/entries/events.js";
import { defineEvent } from "../src/events/define-event.js";
import { EventPipelineController } from "../src/events/pipeline.js";
import { registerConfluxEventHandlers } from "../src/events/register-handlers.js";
import type { EventHandlerRegistry } from "../src/events/types.js";
import { isLoadableModule } from "../src/loader/directory-modules.js";
import {
  collectCommandTreeModulePaths,
  collectDirectoryModulePaths,
  collectEventDirectoryModulePaths,
  loadDirectoryModules,
  loadEntryClient,
  loadEntryModule,
  loadEventHandlerRegistry,
} from "../src/loader/index.js";

describe("events v2 & loaders", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("exports event helpers from entries/events", () => {
    expect(eventsEntry.defineEvent).toBe(defineEvent);
    expect(eventsEntry.EventPipelineController).toBe(EventPipelineController);
    expect(eventsEntry.registerConfluxEventHandlers).toBe(registerConfluxEventHandlers);
  });

  it("ignores .d.ts, test/spec files, and _-prefixed helpers", () => {
    expect(isLoadableModule("ping.ts")).toBe(true);
    expect(isLoadableModule("ping.js")).toBe(true);
    expect(isLoadableModule("types.d.ts")).toBe(false);
    expect(isLoadableModule("ping.test.ts")).toBe(false);
    expect(isLoadableModule("ping.spec.js")).toBe(false);
    expect(isLoadableModule("_shared.ts")).toBe(false);
  });

  it("supports once, stopPropagation, haltEvents, resumeEvents, and error reporting", async () => {
    const emitter = new EventEmitter();
    const client = emitter as unknown as Client;
    const conflux = new Conflux();
    const calls: string[] = [];
    const reported: unknown[] = [];
    conflux.setErrorHandler((err, ctx) => {
      reported.push({ err, ctx });
    });

    const ev1 = defineEvent<"ready">(
      (ctx) => {
        calls.push("first-once");
        ctx.stopPropagation();
      },
      { once: true, priority: 1 },
    );

    const ev2 = defineEvent<"ready">(
      () => {
        calls.push("second");
        throw new Error("event-handler-fail");
      },
      { priority: 2 },
    );

    const ev3 = defineEvent<"ready">(
      (ctx) => {
        calls.push("third-halt");
        ctx.haltEvents();
      },
      { priority: 3 },
    );

    const registry: EventHandlerRegistry = new Map([
      [
        "ready",
        [
          {
            filePath: "01.ts",
            once: ev1.once,
            priority: ev1.priority,
            handler: ev1.handler as never,
          },
          {
            filePath: "02.ts",
            once: ev2.once,
            priority: ev2.priority,
            handler: ev2.handler as never,
          },
          {
            filePath: "03.ts",
            once: ev3.once,
            priority: ev3.priority,
            handler: ev3.handler as never,
          },
        ],
      ],
    ]);

    registerConfluxEventHandlers(client, conflux, registry);

    // First emit: ev1 runs and stops propagation
    emitter.emit("ready");
    await new Promise((r) => setTimeout(r, 10));
    expect(calls).toEqual(["first-once"]);

    // Second emit: ev1 skipped (once), ev2 throws (reported), ev3 halts pipeline
    emitter.emit("ready");
    await new Promise((r) => setTimeout(r, 10));
    expect(calls).toEqual(["first-once", "second", "third-halt"]);
    expect(reported).toHaveLength(1);
    expect(conflux.isEventsHalted()).toBe(true);

    // Halted instance skips all events until resumed
    emitter.emit("ready");
    await new Promise((r) => setTimeout(r, 10));
    expect(calls).toEqual(["first-once", "second", "third-halt"]);

    conflux.resumeEvents();
    emitter.emit("ready");
    await new Promise((r) => setTimeout(r, 10));
    expect(calls).toEqual(["first-once", "second", "third-halt", "second", "third-halt"]);
  });

  it("collects directory, event, and command tree module paths and loads modules", async () => {
    expect(collectDirectoryModulePaths("/nonexistent/dir")).toEqual([]);
    expect(collectEventDirectoryModulePaths("/nonexistent/dir")).toEqual([]);

    const dir = mkdtempSync(join(tmpdir(), "conflux-loader-"));
    tempDirs.push(dir);
    mkdirSync(join(dir, "mods", "sub"), { recursive: true });
    mkdirSync(join(dir, "events", "ready"), { recursive: true });
    mkdirSync(join(dir, "events", "_ignored"), { recursive: true });
    mkdirSync(join(dir, "commands"), { recursive: true });

    writeFileSync(join(dir, "mods", "b.mjs"), `globalThis.__confluxLoadedB = true;\n`);
    writeFileSync(join(dir, "mods", "a.mjs"), `globalThis.__confluxLoadedA = true;\n`);
    writeFileSync(join(dir, "mods", "_skip.mjs"), `export const x = 1;\n`);
    expect(collectDirectoryModulePaths(join(dir, "mods"))).toEqual([
      join(dir, "mods", "a.mjs"),
      join(dir, "mods", "b.mjs"),
    ]);

    await loadDirectoryModules(join(dir, "mods"));
    expect((globalThis as Record<string, unknown>).__confluxLoadedA).toBe(true);
    expect((globalThis as Record<string, unknown>).__confluxLoadedB).toBe(true);

    writeFileSync(
      join(dir, "events", "ready", "b.mjs"),
      `export const once = true; export const priority = 10; export default () => {};\n`,
    );
    writeFileSync(
      join(dir, "events", "ready", "a.mjs"),
      `export default { __confluxEvent: true, once: false, priority: -5, handler() {} };\n`,
    );
    writeFileSync(join(dir, "events", "_ignored", "x.mjs"), `export default () => {};\n`);

    expect(collectEventDirectoryModulePaths(join(dir, "events"))).toEqual([
      join(dir, "events", "ready", "a.mjs"),
      join(dir, "events", "ready", "b.mjs"),
    ]);

    const evRegistry = await loadEventHandlerRegistry(join(dir, "events"));
    const readyHandlers = evRegistry.get("ready")!;
    expect(readyHandlers).toHaveLength(2);
    expect(readyHandlers[0]!.priority).toBe(-5);
    expect(readyHandlers[1]!.priority).toBe(10);
    expect(readyHandlers[1]!.once).toBe(true);

    expect(await loadEventHandlerRegistry(join(dir, "missing-events"))).toEqual(new Map());

    writeFileSync(
      join(dir, "commands", "ping.mjs"),
      `export default { name: "ping", run() {} };\n`,
    );
    writeFileSync(
      join(dir, "commands", "+global-middleware.mjs"),
      `export default { beforeExecute() {} };\n`,
    );
    expect(collectCommandTreeModulePaths(join(dir, "commands"))).toHaveLength(2);

    // Unknown event folder error
    const badEvDir = mkdtempSync(join(tmpdir(), "conflux-bad-ev-"));
    tempDirs.push(badEvDir);
    mkdirSync(join(badEvDir, "notARealFluxerEvent"), { recursive: true });
    await expect(loadEventHandlerRegistry(badEvDir)).rejects.toThrow(/Unknown event folder/);

    // Invalid event handler export error
    const badHandlerDir = mkdtempSync(join(tmpdir(), "conflux-bad-evh-"));
    tempDirs.push(badHandlerDir);
    mkdirSync(join(badHandlerDir, "ready"), { recursive: true });
    writeFileSync(join(badHandlerDir, "ready", "bad.mjs"), `export default 123;\n`);
    await expect(loadEventHandlerRegistry(badHandlerDir)).rejects.toThrow(/must default-export/);
  });

  it("loads entry modules (named client, default client, real Client, validation errors)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "conflux-entry-"));
    tempDirs.push(dir);

    const namedPath = join(dir, "named.mjs");
    writeFileSync(
      namedPath,
      `export const client = { login() {}, on() {}, once() {} }; export function configure() {}\n`,
    );
    const loadedNamed = await loadEntryModule(namedPath);
    expect(loadedNamed.configure).toBeTypeOf("function");
    expect(await loadEntryClient(namedPath)).toBe(loadedNamed.client);

    const defaultPath = join(dir, "default.mjs");
    writeFileSync(defaultPath, `export default { login() {}, on() {}, once() {} };\n`);
    expect((await loadEntryModule(defaultPath)).client).toBeDefined();

    // Real @fluxerjs/core Client instance check
    const realClientPath = join(dir, "real.mjs");
    writeFileSync(
      realClientPath,
      `import { Client } from "@fluxerjs/core"; export const client = new Client();\n`,
    );
    const realLoaded = await loadEntryClient(realClientPath);
    expect(realLoaded).toBeInstanceOf(Client);

    const badClientPath = join(dir, "bad-client.mjs");
    writeFileSync(badClientPath, `export const client = { notAClient: true };\n`);
    await expect(loadEntryModule(badClientPath)).rejects.toThrow(
      /must export a @fluxerjs\/core Client/,
    );

    const badConfigurePath = join(dir, "bad-cfg.mjs");
    writeFileSync(
      badConfigurePath,
      `export const client = { login() {}, on() {}, once() {} }; export const configure = 42;\n`,
    );
    await expect(loadEntryModule(badConfigurePath)).rejects.toThrow(/must be a function/);
  });
});
