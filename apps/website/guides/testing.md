---
title: Testing
description: Practical guide to unit and integration testing Conflux v2 bots with Vitest and running conflux check in GitHub Actions CI
---

# Testing

Conflux v2 is built for fast, deterministic offline testing. Every runtime component—argument tokenization, schema validation, command dispatch, middleware chains, event pipelines, and cooldown stores—operates on an isolated `Conflux` instance without global singletons or live Fluxer gateway connections.

## Setting Up Vitest

Install Vitest as a dev dependency:

```bash
pnpm add -D vitest
```

Add test scripts to `package.json`:

```json
{
  "scripts": {
    "test": "vitest run",
    "test:watch": "vitest"
  }
}
```

::: tip Co-locating tests with commands and events
Conflux's module discovery automatically ignores files matching `*.test.*`, `*.spec.*`, `*.d.ts`, and `_`-prefixed helpers inside `src/commands/` and `src/events/`. You can safely place `ping.test.ts` right next to `ping.ts` without it being loaded as a command or bundled into `dist/`.
:::

## Unit Testing `tokenizeArgs` and `parseCommandArgs`

`tokenizeArgs()` and `parseCommandArgs()` are pure functions exported directly from `@confluxjs/conflux`.

```ts
// src/commands/args.test.ts
import { parseCommandArgs, tokenizeArgs } from "@confluxjs/conflux";
import { describe, expect, it } from "vitest";

describe("argument tokenization and parsing", () => {
  it("supports single quotes, double quotes, and backslash escapes", () => {
    expect(tokenizeArgs(`ban "User Name" 'spam links' "said \\"hi\\""`)).toEqual([
      "ban",
      "User Name",
      "spam links",
      'said "hi"',
    ]);
  });

  it("enforces bounded input length (8192) and token count (256)", () => {
    const manyTokens = Array.from({ length: 400 }, (_, i) => `t${i}`).join(" ");
    expect(tokenizeArgs(manyTokens)).toHaveLength(256);

    const hugeInput = "a".repeat(12_000);
    expect(tokenizeArgs(hugeInput)[0]).toHaveLength(8192);
  });

  it("parses typed schemas with defaults, ranges, choices, and rest", () => {
    const schema = {
      count: { type: "integer" as const, required: true, min: 1, max: 50 },
      silent: { type: "boolean" as const, default: false },
      severity: {
        type: "choice" as const,
        choices: ["low", "medium", "high"] as const,
        default: "low",
      },
      reason: { type: "rest" as const },
    };

    const ok = parseCommandArgs(["10", "yes", "HIGH", "repeated", "offense"], schema);
    expect(ok).toEqual({
      ok: true,
      values: {
        count: 10,
        silent: true,
        severity: "high",
        reason: "repeated offense",
      },
    });

    const nonInteger = parseCommandArgs(["2.5"], schema);
    expect(nonInteger).toEqual({
      ok: false,
      argName: "count",
      error: 'Argument "count" must be an integer',
    });

    const missing = parseCommandArgs([], schema);
    expect(missing).toEqual({
      ok: false,
      argName: "count",
      error: 'Missing required argument "count"',
    });
  });
});
```

## Reusable Mock Factories for `@fluxerjs/core`

Create lightweight test helpers (for example, `test/_helpers.ts`) to construct mock `Message` and `Client` objects:

```ts
// test/_helpers.ts
import type { Client, Message } from "@fluxerjs/core";
import type {
  CommandDefinition,
  CommandMiddleware,
  CommandRegistry,
  LoadedCommand,
} from "@confluxjs/conflux";
import { vi } from "vitest";

export function makeMessage(content: string, overrides: Record<string, unknown> = {}): Message {
  return {
    content,
    channelId: "chan-1",
    guildId: "guild-1",
    guild: null,
    author: { id: "user-1", bot: false },
    reply: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as Message;
}

export function makeClient(botId = "bot-999"): Client {
  return {
    user: { id: botId, username: "TestBot" },
    on: vi.fn(),
    once: vi.fn(),
    login: vi.fn(),
    destroy: vi.fn(),
  } as unknown as Client;
}

export function createTestRegistry(
  entries: Array<{
    def: CommandDefinition<any>;
    middleware?: CommandMiddleware[];
  }>,
  caseSensitive = false,
): CommandRegistry {
  const commands: LoadedCommand[] = [];
  const byTrigger = new Map<string, LoadedCommand>();

  for (const { def, middleware = [] } of entries) {
    const { args, subcommands, run, after, ...data } = def;
    const subMap = new Map<
      string,
      { name: string; def: NonNullable<typeof subcommands>[string] }
    >();
    if (subcommands) {
      for (const [subName, subDef] of Object.entries(subcommands)) {
        const key = caseSensitive ? subName : subName.toLowerCase();
        subMap.set(key, { name: subName, def: subDef });
        for (const alias of subDef.aliases ?? []) {
          subMap.set(caseSensitive ? alias : alias.toLowerCase(), { name: subName, def: subDef });
        }
      }
    }

    const loaded: LoadedCommand = {
      filePath: `/test/${data.name}.ts`,
      directory: "/test",
      data,
      argsSchema: args,
      subcommands: subMap,
      run,
      after,
      middleware,
    };

    commands.push(loaded);
    byTrigger.set(caseSensitive ? data.name : data.name.toLowerCase(), loaded);
    for (const alias of data.aliases ?? []) {
      byTrigger.set(caseSensitive ? alias : alias.toLowerCase(), loaded);
    }
  }

  return {
    commands,
    byTrigger,
    globalMiddleware: null,
    directoryMiddleware: new Map(),
    commandMiddleware: new Map(),
  };
}
```

## Testing `defineCommand` and `dispatchPrefixCommand`

Import `dispatchPrefixCommand` from `@confluxjs/conflux/commands` and `resolveConfluxConfig` from `@confluxjs/conflux/config` to exercise the full dispatch pipeline—prefix matching, subcommands, guards, argument parsing, and error hooks:

```ts
// src/commands/math.test.ts
import { Conflux, defineCommand } from "@confluxjs/conflux";
import { dispatchPrefixCommand } from "@confluxjs/conflux/commands";
import { resolveConfluxConfig } from "@confluxjs/conflux/config";
import { describe, expect, it, vi } from "vitest";
import { createTestRegistry, makeClient, makeMessage } from "../../test/_helpers.js";

const mathCommand = defineCommand({
  name: "math",
  aliases: ["calc"],
  subcommands: {
    add: {
      args: {
        a: { type: "number", required: true },
        b: { type: "number", required: true },
      },
      async run(ctx) {
        await ctx.message.reply(`Result: ${ctx.args.a + ctx.args.b}`);
      },
    },
  },
});

const adminCommand = defineCommand({
  name: "reload",
  ownerOnly: true,
  async run(ctx) {
    await ctx.message.reply("Reloaded");
  },
});

describe("command dispatch", () => {
  it("dispatches subcommands with longest-prefix matching and typed args", async () => {
    const config = resolveConfluxConfig({ prefix: ["!", "!!"], owners: ["owner-1"] }, "/tmp");
    const conflux = new Conflux({ config });
    const client = makeClient();
    const registry = createTestRegistry([{ def: mathCommand }, { def: adminCommand }]);

    const msg = makeMessage("!!calc add 12 30");
    await dispatchPrefixCommand(msg, client, conflux, registry);

    expect(msg.reply).toHaveBeenCalledWith("Result: 42");
  });

  it("invokes onArgError when argument validation fails", async () => {
    const conflux = new Conflux();
    const client = makeClient();
    const onArgError = vi.fn();
    conflux.onArgError(onArgError);

    const registry = createTestRegistry([{ def: mathCommand }]);
    await dispatchPrefixCommand(makeMessage("!math add not-a-number 5"), client, conflux, registry);

    expect(onArgError).toHaveBeenCalledWith(
      expect.objectContaining({
        commandName: "math add",
        argName: "a",
      }),
    );
  });

  it("enforces ownerOnly guard and reports via onCommandDenied", async () => {
    const config = resolveConfluxConfig({ owners: ["owner-1"] }, "/tmp");
    const conflux = new Conflux({ config });
    const client = makeClient();
    const onDenied = vi.fn();
    conflux.onCommandDenied(onDenied);

    const registry = createTestRegistry([{ def: adminCommand }]);

    const nonOwnerMsg = makeMessage("!reload", { author: { id: "user-2", bot: false } });
    await dispatchPrefixCommand(nonOwnerMsg, client, conflux, registry);
    expect(onDenied).toHaveBeenCalledWith(expect.objectContaining({ reason: "owner-only" }));
    expect(nonOwnerMsg.reply).not.toHaveBeenCalled();

    const ownerMsg = makeMessage("!reload", { author: { id: "owner-1", bot: false } });
    await dispatchPrefixCommand(ownerMsg, client, conflux, registry);
    expect(ownerMsg.reply).toHaveBeenCalledWith("Reloaded");
  });
});
```

## Testing Middleware Short-Circuiting and `ctx.state`

Verify that `ctx.set()` / `ctx.get()` propagate state cleanly, `afterExecute` runs in reverse (LIFO) order for started middleware, and short-circuiting via `ctx.stop()` or `return false` halts downstream middleware and the command handler:

```ts
// src/commands/middleware.test.ts
import { Conflux, defineCommand, defineMiddleware } from "@confluxjs/conflux";
import { dispatchPrefixCommand } from "@confluxjs/conflux/commands";
import { describe, expect, it } from "vitest";
import { createTestRegistry, makeClient, makeMessage } from "../../test/_helpers.js";

describe("middleware execution", () => {
  it("passes ctx.state and unwinds started middleware in reverse order", async () => {
    const trace: string[] = [];

    const outer = defineMiddleware({
      beforeExecute(ctx) {
        ctx.set("requestId", "req-1");
        trace.push("outer:before");
      },
      afterExecute(ctx) {
        trace.push(`outer:after:${ctx.get<string>("requestId")}`);
      },
    });

    const gate = defineMiddleware({
      beforeExecute(ctx) {
        trace.push("gate:before");
        if (ctx.rawArgs.includes("--deny")) {
          ctx.stop();
          return false;
        }
      },
      afterExecute() {
        trace.push("gate:after");
      },
    });

    const ping = defineCommand({
      name: "ping",
      run(ctx) {
        trace.push(`run:${ctx.get<string>("requestId")}`);
      },
    });

    const conflux = new Conflux();
    const client = makeClient();
    const registry = createTestRegistry([{ def: ping, middleware: [outer, gate] }]);

    // Normal execution: outer -> gate -> run -> gate:after -> outer:after
    await dispatchPrefixCommand(makeMessage("!ping"), client, conflux, registry);
    expect(trace).toEqual([
      "outer:before",
      "gate:before",
      "run:req-1",
      "gate:after",
      "outer:after:req-1",
    ]);

    // Short-circuited at gate: run and gate:after are skipped, outer:after still runs
    trace.length = 0;
    await dispatchPrefixCommand(makeMessage("!ping --deny"), client, conflux, registry);
    expect(trace).toEqual(["outer:before", "gate:before", "outer:after:req-1"]);
  });
});
```

## Testing `defineEvent`, `once`, `priority`, and `stopPropagation`

Use Node's built-in `EventEmitter` as a mock `Client` with `registerConfluxEventHandlers()` from `@confluxjs/conflux/events`:

```ts
// src/events/events.test.ts
import { EventEmitter } from "node:events";
import type { Client } from "@fluxerjs/core";
import { Conflux, defineEvent } from "@confluxjs/conflux";
import { registerConfluxEventHandlers, type EventHandlerRegistry } from "@confluxjs/conflux/events";
import { describe, expect, it } from "vitest";

const flushMicrotasks = () => new Promise((resolve) => setTimeout(resolve, 10));

describe("event pipeline", () => {
  it("respects priority, once, stopPropagation, and instance-scoped halt/resume", async () => {
    const emitter = new EventEmitter();
    const client = emitter as unknown as Client;
    const conflux = new Conflux();
    const calls: string[] = [];

    const first = defineEvent<"ready">(
      (ctx) => {
        calls.push("first-once");
        ctx.stopPropagation();
      },
      { once: true, priority: 1 },
    );

    const second = defineEvent<"ready">(
      () => {
        calls.push("second");
      },
      { priority: 2 },
    );

    const registry: EventHandlerRegistry = new Map([
      [
        "ready",
        [
          {
            filePath: "01.ts",
            once: first.once,
            priority: first.priority,
            handler: first.handler as never,
          },
          {
            filePath: "02.ts",
            once: second.once,
            priority: second.priority,
            handler: second.handler as never,
          },
        ],
      ],
    ]);

    registerConfluxEventHandlers(client, conflux, registry);

    // 1. First emission: `first` runs and stops propagation before `second`
    emitter.emit("ready");
    await flushMicrotasks();
    expect(calls).toEqual(["first-once"]);

    // 2. Second emission: `first` is `once` so skipped; `second` runs
    emitter.emit("ready");
    await flushMicrotasks();
    expect(calls).toEqual(["first-once", "second"]);

    // 3. Halted instance ignores emissions until resumed
    conflux.haltEvents();
    emitter.emit("ready");
    await flushMicrotasks();
    expect(calls).toEqual(["first-once", "second"]);

    conflux.resumeEvents();
    emitter.emit("ready");
    await flushMicrotasks();
    expect(calls).toEqual(["first-once", "second", "second"]);
  });
});
```

## Testing Cooldowns with Deterministic Timestamps

`MemoryCooldownStore` accepts an optional `now` parameter on `set()`, `getRemaining()`, and `prune()`, letting you test expiration, pruning, and eviction without real sleeps:

```ts
// src/commands/cooldowns.test.ts
import {
  buildCooldownKey,
  Conflux,
  defineCommand,
  MemoryCooldownStore,
  normalizeCooldown,
} from "@confluxjs/conflux";
import { dispatchPrefixCommand } from "@confluxjs/conflux/commands";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTestRegistry, makeClient, makeMessage } from "../../test/_helpers.js";

describe("cooldowns", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("tracks expiration and prunes deterministically using explicit timestamps", () => {
    const store = new MemoryCooldownStore(2);

    store.set("ping:u:1", 5_000, 1_000);
    expect(store.getRemaining("ping:u:1", 2_500)).toBe(3_500);
    expect(store.getRemaining("ping:u:1", 6_000)).toBe(0);

    // Capacity pruning & eviction
    store.set("a", 1_000, 10_000);
    store.set("b", 5_000, 10_000);
    expect(store.prune(12_000)).toBe(1); // "a" expired at 11_000
    expect(store.getRemaining("b", 12_000)).toBe(3_000);
  });

  it("builds scoped cooldown keys and normalizes shorthand numbers", () => {
    expect(normalizeCooldown(3_000)).toEqual({ duration: 3_000, scope: "user" });
    expect(
      buildCooldownKey("daily", "guild", {
        userId: "u1",
        channelId: "c1",
        guildId: "g1",
      }),
    ).toBe("daily:g:g1");
  });

  it("triggers onCooldown during dispatch and recovers after duration elapses", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));

    const conflux = new Conflux();
    const client = makeClient();
    const onCooldown = vi.fn();
    conflux.onCooldown(onCooldown);

    const ping = defineCommand({
      name: "ping",
      cooldown: 5_000,
      async run(ctx) {
        await ctx.message.reply("pong");
      },
    });
    const registry = createTestRegistry([{ def: ping }]);

    const first = makeMessage("!ping");
    await dispatchPrefixCommand(first, client, conflux, registry);
    expect(first.reply).toHaveBeenCalledTimes(1);

    // 2 seconds later: still on cooldown (3000ms remaining)
    vi.advanceTimersByTime(2_000);
    const second = makeMessage("!ping");
    await dispatchPrefixCommand(second, client, conflux, registry);
    expect(second.reply).not.toHaveBeenCalled();
    expect(onCooldown).toHaveBeenCalledWith(expect.objectContaining({ remainingMs: 3_000 }));

    // 3 more seconds later: cooldown expired
    vi.advanceTimersByTime(3_000);
    const third = makeMessage("!ping");
    await dispatchPrefixCommand(third, client, conflux, registry);
    expect(third.reply).toHaveBeenCalledTimes(1);
  });
});
```

## Running `conflux check` in GitHub Actions CI

`conflux check` validates your configuration, entry file, token resolution, and every command, middleware, and event module offline (without connecting to Fluxer) by compiling into a temporary directory and deleting it afterwards.

Because `conflux check` verifies that a bot token environment variable is present, pass a placeholder value in CI so your real production token is never needed for pull-request checks:

```yaml
# .github/workflows/ci.yml
name: CI

on:
  push:
    branches: [main]
  pull_request:

jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: pnpm/action-setup@v4

      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: pnpm

      - name: Install dependencies
        run: pnpm install --frozen-lockfile

      - name: Type-check
        run: pnpm exec tsc --noEmit

      - name: Unit tests
        run: pnpm test

      - name: Validate Conflux project
        env:
          FLUXER_BOT_TOKEN: ci-placeholder-token
        run: pnpm exec conflux check --verbose

      - name: Production build
        run: pnpm exec conflux build
```
