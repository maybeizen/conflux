import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Client, Message, PermissionResolvable } from "@fluxerjs/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { checkCommandPermissions } from "../src/commands/check-permissions.js";
import {
  buildCooldownKey,
  MemoryCooldownStore,
  normalizeCooldown,
} from "../src/commands/cooldown.js";
import { defineCommand } from "../src/commands/define-command.js";
import { defineMiddleware } from "../src/commands/define-middleware.js";
import { discoverCommandPaths } from "../src/commands/discover-paths.js";
import { dispatchPrefixCommand } from "../src/commands/dispatch.js";
import { loadCommandRegistry } from "../src/commands/load-registry.js";
import { parseCommandArgs, tokenizeArgs } from "../src/commands/parse-args.js";
import { registerConfluxCommands } from "../src/commands/register-commands.js";
import {
  computeDirectoryChain,
  resolveMiddlewareChain,
} from "../src/commands/resolve-middleware.js";
import type { CommandRegistry, LoadedCommand } from "../src/commands/types.js";
import {
  validateCommandTriggers,
  validateDiscoveredMiddleware,
} from "../src/commands/validate-registry.js";
import { resolveConfluxConfig } from "../src/config/defaults.js";
import { Conflux } from "../src/core/conflux.js";
import * as commandsEntry from "../src/entries/commands.js";

function makeMessage(content: string, overrides: Record<string, unknown> = {}): Message {
  return {
    content,
    channelId: "chan-1",
    guildId: "guild-1",
    guild: null,
    author: { id: "user-1", bot: false },
    reply: vi.fn(),
    ...overrides,
  } as unknown as Message;
}

function makeClient(botId = "bot-999"): Client {
  return {
    user: { id: botId, username: "ConfluxBot" },
    on: vi.fn(),
    once: vi.fn(),
    login: vi.fn(),
  } as unknown as Client;
}

describe("commands v2", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    vi.restoreAllMocks();
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("exports command helpers from entries/commands", () => {
    expect(commandsEntry.defineCommand).toBe(defineCommand);
    expect(commandsEntry.defineMiddleware).toBe(defineMiddleware);
    expect(commandsEntry.loadCommandRegistry).toBe(loadCommandRegistry);
  });

  it("tokenizes quoted strings, escapes, oversized inputs, and token limits", () => {
    expect(tokenizeArgs(`hello "world foo" 'bar baz' "escaped \\"quote\\""`)).toEqual([
      "hello",
      "world foo",
      "bar baz",
      'escaped "quote"',
    ]);
    // Oversized input (> 8192) and > 256 tokens
    const manyTokens = Array.from({ length: 300 }, (_, i) => `t${i}`).join(" ");
    expect(tokenizeArgs(manyTokens)).toHaveLength(256);
    const huge = "a".repeat(9000);
    expect(tokenizeArgs(huge)[0]).toHaveLength(8192);
  });

  it("parses typed command arguments with full validation coverage", () => {
    expect(parseCommandArgs(["a"], undefined)).toEqual({ ok: true, values: {} });

    const schema = {
      text: { type: "string" as const, min: 2, max: 5 },
      count: { type: "integer" as const, required: true, min: 1, max: 10 },
      ratio: { type: "number" as const, min: 0, max: 1 },
      loud: { type: "boolean" as const, default: false },
      mode: { type: "choice" as const, choices: ["fast", "slow"] as const, default: "fast" },
      reason: { type: "rest" as const },
    };

    expect(parseCommandArgs(["hi", "5", "0.5", "yes", "SLOW", "hello", "world"], schema)).toEqual({
      ok: true,
      values: {
        text: "hi",
        count: 5,
        ratio: 0.5,
        loud: true,
        mode: "slow",
        reason: "hello world",
      },
    });

    // Optional undefined & defaults
    expect(parseCommandArgs(["hi", "2"], schema)).toEqual({
      ok: true,
      values: {
        text: "hi",
        count: 2,
        ratio: undefined,
        loud: false,
        mode: "fast",
        reason: undefined,
      },
    });

    // False boolean
    expect(parseCommandArgs(["hi", "2", "0.2", "off"], schema)).toMatchObject({
      ok: true,
      values: { loud: false },
    });

    // Validation failures
    expect(parseCommandArgs(["a", "2"], schema).ok).toBe(false); // string min
    expect(parseCommandArgs(["toolong", "2"], schema).ok).toBe(false); // string max
    expect(parseCommandArgs(["hi", "   "], schema).ok).toBe(false); // whitespace number
    expect(parseCommandArgs(["hi", "abc"], schema).ok).toBe(false); // NaN
    expect(parseCommandArgs(["hi", "3.5"], schema).ok).toBe(false); // non-integer
    expect(parseCommandArgs(["hi", "0"], schema).ok).toBe(false); // num min
    expect(parseCommandArgs(["hi", "99"], schema).ok).toBe(false); // num max
    expect(parseCommandArgs(["hi", "2", "0.5", "maybe"], schema).ok).toBe(false); // invalid bool
    expect(parseCommandArgs(["hi", "2", "0.5", "true", "turbo"], schema).ok).toBe(false); // invalid choice
    expect(parseCommandArgs(["hi"], schema).ok).toBe(false); // missing required
  });

  it("checks permissions across DM, guild, missing member, fetchMe, and error cases", async () => {
    const perm = "ManageMessages" as unknown as PermissionResolvable;
    expect(await checkCommandPermissions(makeMessage("!x"), undefined, undefined)).toBeNull();
    expect(await checkCommandPermissions(makeMessage("!x"), [perm], undefined)).toBe(
      "user-permissions",
    );
    expect(await checkCommandPermissions(makeMessage("!x"), undefined, [perm])).toBe(
      "bot-permissions",
    );

    const hasPerm = { has: vi.fn().mockReturnValue(true) };
    const noPerm = { has: vi.fn().mockReturnValue(false) };

    const guildOk = {
      members: {
        resolve: vi.fn().mockReturnValue({ permissions: hasPerm }),
        me: { permissions: hasPerm },
        fetchMe: vi.fn(),
      },
    };
    expect(
      await checkCommandPermissions(makeMessage("!x", { guild: guildOk }), [perm], [perm]),
    ).toBeNull();

    const guildFetchMe = {
      members: {
        resolve: vi.fn().mockReturnValue({ permissions: hasPerm }),
        me: null,
        fetchMe: vi.fn().mockResolvedValue({ permissions: noPerm }),
      },
    };
    expect(
      await checkCommandPermissions(makeMessage("!x", { guild: guildFetchMe }), [perm], [perm]),
    ).toBe("bot-permissions");

    const guildFail = {
      members: {
        resolve: vi.fn().mockImplementation(() => {
          throw new Error("boom");
        }),
        me: null,
        fetchMe: vi.fn().mockRejectedValue(new Error("boom")),
      },
    };
    expect(
      await checkCommandPermissions(makeMessage("!x", { guild: guildFail }), [perm], undefined),
    ).toBe("user-permissions");
    expect(
      await checkCommandPermissions(makeMessage("!x", { guild: guildFail }), undefined, [perm]),
    ).toBe("bot-permissions");

    const guildNoPermsObj = {
      members: {
        resolve: vi.fn().mockReturnValue({ permissions: null }),
        me: null,
        fetchMe: vi.fn(),
      },
    };
    expect(
      await checkCommandPermissions(
        makeMessage("!x", { guild: guildNoPermsObj }),
        [perm],
        undefined,
      ),
    ).toBe("user-permissions");
  });

  it("tracks, updates, prunes, evicts, and clears cooldowns in MemoryCooldownStore", () => {
    const store = new MemoryCooldownStore(2);
    store.set("ignored", 0, 1000);
    store.set("ignored-inf", Number.POSITIVE_INFINITY, 1000);
    expect(store.getRemaining("ignored", 1000)).toBe(0);

    store.set("a", 5000, 1000);
    store.set("b", 5000, 1000);
    // Updating existing key refreshes it without evicting
    store.set("a", 6000, 1000);
    expect(store.getRemaining("a", 2000)).toBe(5000);
    expect(store.getRemaining("b", 2000)).toBe(4000);

    // Adding third key when full evicts oldest ("b")
    store.set("c", 5000, 2000);
    expect(store.getRemaining("b", 2000)).toBe(0);
    expect(store.getRemaining("c", 2000)).toBe(5000);

    // Expired entry is pruned before eviction
    store.set("d", 5000, 10_000);
    expect(store.getRemaining("d", 10_000)).toBe(5000);

    store.clear("d");
    expect(store.getRemaining("d", 10_000)).toBe(0);
    store.set("x", 1000, 1000);
    store.clear();
    expect(store.getRemaining("x", 1000)).toBe(0);

    expect(normalizeCooldown(undefined)).toBeNull();
    expect(normalizeCooldown(0)).toBeNull();
    expect(normalizeCooldown(Number.NaN)).toBeNull();
    expect(normalizeCooldown(500)).toEqual({ duration: 500, scope: "user" });
    expect(normalizeCooldown({ duration: 0 })).toBeNull();
    expect(normalizeCooldown({ duration: 1000 })).toEqual({ duration: 1000, scope: "user" });
    expect(normalizeCooldown({ duration: 1000, scope: "guild" })).toEqual({
      duration: 1000,
      scope: "guild",
    });

    expect(buildCooldownKey("ping", "user", { userId: "u1", channelId: "c1" })).toBe("ping:u:u1");
    expect(buildCooldownKey("ping", "channel", { userId: "u1", channelId: "c1" })).toBe(
      "ping:c:c1",
    );
    expect(
      buildCooldownKey("ping", "guild", { userId: "u1", channelId: "c1", guildId: "g1" }),
    ).toBe("ping:g:g1");
    expect(
      buildCooldownKey("ping", "guild", { userId: "u1", channelId: "c1", guildId: null }),
    ).toBe("ping:g:c1");
    expect(buildCooldownKey("ping", "global", { userId: "u1", channelId: "c1" })).toBe(
      "ping:global",
    );
  });

  it("computes directory chains and resolves middleware chains", () => {
    expect(computeDirectoryChain("/app/src/commands", "/app/src/commands")).toEqual([
      "/app/src/commands",
    ]);
    expect(computeDirectoryChain("/app/src/commands", "/app/src/commands/admin/ban")).toEqual([
      "/app/src/commands",
      "/app/src/commands/admin",
      "/app/src/commands/admin/ban",
    ]);
    expect(computeDirectoryChain("/app/src/commands", "/other/dir")).toEqual(["/other/dir"]);

    const gMw = defineMiddleware({ beforeExecute: () => {} });
    const dMw = defineMiddleware({ afterExecute: () => {} });
    const cMw = defineMiddleware({ beforeExecute: () => {} });
    const chain = resolveMiddlewareChain(
      {
        globalMiddleware: gMw,
        directoryMiddleware: new Map([["/app/src/commands/admin", dMw]]),
        commandMiddleware: new Map([["/app/src/commands/admin\0ban", cMw]]),
      },
      { directory: "/app/src/commands/admin", data: { name: "ban" } },
      "/app/src/commands",
    );
    expect(chain).toEqual([gMw, dMw, cMw]);
  });

  it("discovers, loads, and validates command and middleware registries", async () => {
    expect(discoverCommandPaths("/nonexistent/conflux/commands")).toEqual({
      commandPaths: [],
      globalMiddlewarePaths: [],
      directoryMiddlewarePaths: new Map(),
      commandMiddlewarePaths: new Map(),
    });

    const dir = mkdtempSync(join(tmpdir(), "conflux-cmds-"));
    tempDirs.push(dir);
    mkdirSync(join(dir, "admin"), { recursive: true });

    writeFileSync(join(dir, "+global-middleware.mjs"), `export default { beforeExecute() {} };\n`);
    writeFileSync(
      join(dir, "admin", "+middleware.mjs"),
      `export const middleware = { afterExecute() {} };\n`,
    );
    writeFileSync(
      join(dir, "admin", "+ban.middleware.mjs"),
      `export default { beforeExecute() {} };\n`,
    );
    writeFileSync(
      join(dir, "admin", "ban.mjs"),
      `export default { name: "ban", aliases: ["b"], subcommands: { temp: { aliases: ["t"], run() {} } }, run() {} };\n`,
    );
    writeFileSync(
      join(dir, "named.mjs"),
      `export const data = { name: "named" }; export function run() {} run.after = () => {};\n`,
    );
    writeFileSync(join(dir, "_helper.mjs"), `export const helper = 1;\n`);

    const registry = await loadCommandRegistry(dir);
    expect(registry.commands).toHaveLength(2);
    expect(registry.byTrigger.get("ban")?.middleware).toHaveLength(3);
    expect(registry.byTrigger.get("b")).toBe(registry.byTrigger.get("ban"));
    expect(registry.byTrigger.get("ban")?.subcommands.get("t")?.name).toBe("temp");
    expect(registry.byTrigger.get("named")?.after).toBeTypeOf("function");

    // Validation errors
    expect(() =>
      validateDiscoveredMiddleware(
        {
          commandPaths: [],
          globalMiddlewarePaths: ["a", "b"],
          directoryMiddlewarePaths: new Map(),
          commandMiddlewarePaths: new Map(),
        },
        dir,
      ),
    ).toThrow(/Only one \+global-middleware/);

    const fakeCmd = (name: string, filePath: string, aliases?: string[]): LoadedCommand => ({
      filePath,
      directory: dir,
      data: { name, aliases },
      subcommands: new Map(),
      middleware: [],
    });
    expect(() => validateCommandTriggers([fakeCmd("   ", "/a.js")])).toThrow(/empty trigger/);
    expect(() =>
      validateCommandTriggers([fakeCmd("Ping", "/a.js"), fakeCmd("ping", "/b.js")], false),
    ).toThrow(/Duplicate command trigger/);
    // Case-sensitive mode allows "Ping" and "ping"
    expect(() =>
      validateCommandTriggers([fakeCmd("Ping", "/a.js"), fakeCmd("ping", "/b.js")], true),
    ).not.toThrow();

    // Invalid middleware filename errors
    const badDir = mkdtempSync(join(tmpdir(), "conflux-bad-mw-"));
    tempDirs.push(badDir);
    writeFileSync(join(badDir, "+.middleware.mjs"), `export default {};\n`);
    expect(() => discoverCommandPaths(badDir)).toThrow(/Invalid command middleware/);

    const badDir2 = mkdtempSync(join(tmpdir(), "conflux-bad-mw2-"));
    tempDirs.push(badDir2);
    writeFileSync(join(badDir2, "+unknown.mjs"), `export default {};\n`);
    expect(() => discoverCommandPaths(badDir2)).toThrow(/Unrecognized middleware file/);

    // Invalid command/middleware module exports
    const badExportDir = mkdtempSync(join(tmpdir(), "conflux-bad-exp-"));
    tempDirs.push(badExportDir);
    writeFileSync(join(badExportDir, "empty.mjs"), `export const x = 1;\n`);
    await expect(loadCommandRegistry(badExportDir)).rejects.toThrow(/defineCommand/);

    const badRunDir = mkdtempSync(join(tmpdir(), "conflux-bad-run-"));
    tempDirs.push(badRunDir);
    writeFileSync(join(badRunDir, "norun.mjs"), `export const data = { name: "norun" };\n`);
    await expect(loadCommandRegistry(badRunDir)).rejects.toThrow(/must export `run`/);

    const badMwExportDir = mkdtempSync(join(tmpdir(), "conflux-bad-mwexp-"));
    tempDirs.push(badMwExportDir);
    writeFileSync(join(badMwExportDir, "+global-middleware.mjs"), `export default {};\n`);
    await expect(loadCommandRegistry(badMwExportDir)).rejects.toThrow(/at least one of/);

    const badMwNullDir = mkdtempSync(join(tmpdir(), "conflux-bad-mwnull-"));
    tempDirs.push(badMwNullDir);
    writeFileSync(join(badMwNullDir, "+global-middleware.mjs"), `export const x = 1;\n`);
    await expect(loadCommandRegistry(badMwNullDir)).rejects.toThrow(/must default-export/);
  });

  it("dispatches prefix, mention prefix, guards, cooldowns, arg errors, middleware, and after hooks", async () => {
    const config = resolveConfluxConfig(
      { prefix: ["!", "!!"], mentionPrefix: true, owners: ["owner-1"] },
      "/tmp",
    );
    const conflux = new Conflux({ config });
    const client = makeClient("bot-999");

    const calls: string[] = [];
    const errors: unknown[] = [];
    const onCooldown = vi.fn();
    const onDenied = vi.fn();
    const onArgError = vi.fn();
    conflux.onCooldown(onCooldown);
    conflux.onCommandDenied(onDenied);
    conflux.onArgError(onArgError);
    conflux.setErrorHandler((err, ctx) => {
      errors.push({ err, ctx });
    });

    const mw = defineMiddleware({
      beforeExecute(ctx) {
        ctx.set("traceId", "trace-42");
        if (ctx.rawArgs.includes("--block")) {
          ctx.stop();
          return false;
        }
        if (ctx.rawArgs.includes("--mw-err")) {
          throw new Error("mw-before-boom");
        }
      },
      afterExecute(ctx) {
        calls.push("mw-after");
        if (ctx.rawArgs.includes("--mw-after-err")) {
          throw new Error("mw-after-boom");
        }
      },
    });
    const afterOnlyMw = defineMiddleware({
      afterExecute() {
        calls.push("after-only");
      },
    });

    const cmdDef = defineCommand({
      name: "math",
      cooldown: 5000,
      subcommands: {
        add: {
          args: {
            a: { type: "number", required: true },
            b: { type: "number", required: true },
          },
          run(ctx) {
            const { a, b } = ctx.args as { a: number; b: number };
            calls.push(`add:${a + b}:${ctx.get("traceId")}`);
          },
          after() {
            calls.push("sub-after");
          },
        },
      },
    });

    const loaded: LoadedCommand = {
      filePath: "/tmp/math.js",
      directory: "/tmp",
      data: { name: cmdDef.name, cooldown: cmdDef.cooldown },
      subcommands: new Map([["add", { name: "add", def: cmdDef.subcommands!.add! }]]),
      middleware: [afterOnlyMw, mw],
    };

    const guardedCmd: LoadedCommand = {
      filePath: "/tmp/guard.js",
      directory: "/tmp",
      data: { name: "guard", guildOnly: true, guilds: ["allowed-guild"] },
      subcommands: new Map(),
      run: () => {
        calls.push("guard-ran");
      },
      middleware: [],
    };

    const dmCmd: LoadedCommand = {
      filePath: "/tmp/dm.js",
      directory: "/tmp",
      data: { name: "dm", dmOnly: true, ownerOnly: true },
      subcommands: new Map(),
      run: () => {
        calls.push("dm-ran");
      },
      middleware: [mw],
    };

    const permCmd: LoadedCommand = {
      filePath: "/tmp/perm.js",
      directory: "/tmp",
      data: { name: "perm", userPermissions: ["ManageGuild" as unknown as PermissionResolvable] },
      subcommands: new Map(),
      run: () => {},
      middleware: [],
    };

    const errCmd: LoadedCommand = {
      filePath: "/tmp/err.js",
      directory: "/tmp",
      data: { name: "err" },
      subcommands: new Map(),
      run: (ctx) => {
        if (ctx.rawArgs.includes("--run-err")) {
          throw new Error("run-boom");
        }
      },
      after: () => {
        throw new Error("after-boom");
      },
      middleware: [mw],
    };

    const registry: CommandRegistry = {
      commands: [loaded, guardedCmd, dmCmd, permCmd, errCmd],
      byTrigger: new Map([
        ["math", loaded],
        ["guard", guardedCmd],
        ["dm", dmCmd],
        ["perm", permCmd],
        ["err", errCmd],
      ]),
      globalMiddleware: null,
      directoryMiddleware: new Map(),
      commandMiddleware: new Map(),
    };

    // Bot messages & non-matching messages ignored
    await dispatchPrefixCommand(
      makeMessage("!math add 1 2", { author: { id: "b", bot: true } }),
      client,
      conflux,
      registry,
    );
    await dispatchPrefixCommand(makeMessage("hello world"), client, conflux, registry);
    await dispatchPrefixCommand(makeMessage("!   "), client, conflux, registry);
    await dispatchPrefixCommand(makeMessage("!unknown"), client, conflux, registry);
    await dispatchPrefixCommand(makeMessage("!math"), client, conflux, registry); // no parent run

    // 1. Valid invocation with longest-prefix match "!!"
    await dispatchPrefixCommand(makeMessage("!!math add 2 3"), client, conflux, registry);
    expect(calls).toEqual(["add:5:trace-42", "sub-after", "mw-after", "after-only"]);

    // 2. Second invocation hits cooldown
    await dispatchPrefixCommand(makeMessage("!!math add 4 5"), client, conflux, registry);
    expect(onCooldown).toHaveBeenCalledTimes(1);

    // 3. Mention prefix + arg error
    await conflux.cooldowns.clear();
    await dispatchPrefixCommand(
      makeMessage("<@!bot-999> math add nope"),
      client,
      conflux,
      registry,
    );
    expect(onArgError).toHaveBeenCalledTimes(1);

    // 4. Guards: guildOnly, dmOnly, guild-restricted, user-permissions
    await dispatchPrefixCommand(
      makeMessage("!guard", { guildId: null }),
      client,
      conflux,
      registry,
    );
    expect(onDenied).toHaveBeenLastCalledWith(expect.objectContaining({ reason: "guild-only" }));

    await dispatchPrefixCommand(
      makeMessage("!guard", { guildId: "wrong-guild" }),
      client,
      conflux,
      registry,
    );
    expect(onDenied).toHaveBeenLastCalledWith(
      expect.objectContaining({ reason: "guild-restricted" }),
    );

    await dispatchPrefixCommand(makeMessage("!dm", { guildId: "g1" }), client, conflux, registry);
    expect(onDenied).toHaveBeenLastCalledWith(expect.objectContaining({ reason: "dm-only" }));

    await dispatchPrefixCommand(
      makeMessage("!dm", { guildId: null, author: { id: "not-owner", bot: false } }),
      client,
      conflux,
      registry,
    );
    expect(onDenied).toHaveBeenLastCalledWith(expect.objectContaining({ reason: "owner-only" }));

    // Owner allowed, middleware short-circuits with --block
    calls.length = 0;
    await dispatchPrefixCommand(
      makeMessage("!dm --block", { guildId: null, author: { id: "owner-1", bot: false } }),
      client,
      conflux,
      registry,
    );
    expect(calls).toEqual([]);

    await dispatchPrefixCommand(makeMessage("!perm"), client, conflux, registry);
    expect(onDenied).toHaveBeenLastCalledWith(
      expect.objectContaining({ reason: "user-permissions" }),
    );

    // 5. Middleware beforeExecute error, run error, command after error, middleware afterExecute error
    await dispatchPrefixCommand(makeMessage("!err --mw-err"), client, conflux, registry);
    await dispatchPrefixCommand(makeMessage("!err --run-err"), client, conflux, registry);
    await dispatchPrefixCommand(makeMessage("!err --mw-after-err"), client, conflux, registry);
    expect(errors.map((e) => (e as { ctx: { scope: string } }).ctx.scope)).toEqual([
      "middleware-before",
      "command",
      "command-after",
      "middleware-after",
    ]);

    // 6. registerConfluxCommands wires messageCreate and reports unexpected rejections
    const emitter = new EventEmitter();
    const emClient = emitter as unknown as Client;
    conflux.setPrefix(() => {
      throw new Error("prefix-boom");
    });
    registerConfluxCommands(emClient, conflux, registry);
    emitter.emit("messageCreate", makeMessage("!err"));
    await new Promise((r) => setTimeout(r, 10));
    expect(errors.at(-1)).toMatchObject({ ctx: { scope: "command" } });
  });
});
