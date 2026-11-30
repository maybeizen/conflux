---
title: Middleware
description: File-based middleware discovery, precomputed onion-model chains, defineMiddleware(), typed ctx.state sharing, clean short-circuiting, and real-world recipes
---

# Middleware

Conflux middleware wraps command execution in a predictable **onion model**: `beforeExecute` hooks run from outermost to innermost before the command handler, and `afterExecute` hooks unwind from innermost to outermost after the command completes—even if the command throws or a downstream middleware short-circuits.

## Discovery rules

Conflux discovers middleware files prefixed with `+` anywhere inside `commandsDir` (defaults to `src/commands/`). Three naming conventions are recognized:

| Filename pattern                  | Scope                                                             | Rules                                                                                                             |
| --------------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `+global-middleware.<ext>`        | All commands in the project                                       | At most **one** `+global-middleware` file is allowed under `commandsDir`; having more than one throws at startup. |
| `+middleware.<ext>`               | All commands in the same directory and any nested subdirectories  | One per directory; nested directories inherit parent `+middleware` files in top-down order.                       |
| `+<commandName>.middleware.<ext>` | Only the command with matching `data.name` in that same directory | `<commandName>` must match the command's `name` property (`command.data.name`), not necessarily its filename.     |

Any other loadable file starting with `+` inside `commandsDir` (for example `+auth.ts`) causes startup validation to fail with `Unrecognized middleware file`, preventing silent typos.

### Example directory layout

```text
src/commands/
├── +global-middleware.ts             # 1. Runs for every command
├── +middleware.ts                    # 2. Runs for all commands under src/commands/
└── [admin]/
    ├── +middleware.ts                # 3. Runs for all commands under [admin]/
    ├── +deploy.middleware.ts         # 4. Runs only for command with name: "deploy"
    ├── deploy.ts
    └── status.ts
```

For `deploy` (`name: "deploy"`), the resolved middleware chain is:

1. `src/commands/+global-middleware.ts`
2. `src/commands/+middleware.ts`
3. `src/commands/[admin]/+middleware.ts`
4. `src/commands/[admin]/+deploy.middleware.ts`

For `status` (`name: "status"`), the chain contains steps 1, 2, and 3.

## Precomputed execution order (onion model)

At startup, `loadCommandRegistry()` computes each command's middleware array once via `resolveMiddlewareChain()` (using `computeDirectoryChain()`) and stores it on `LoadedCommand.middleware`. At runtime, dispatching a command requires zero filesystem traversal—it is an `O(1)` array iteration.

When a command executes, hooks run in strict onion order:

```text
1. +global-middleware       beforeExecute()
2. root +middleware         beforeExecute()
3. [admin] +middleware      beforeExecute()
4. +deploy.middleware       beforeExecute()
       │
       ▼
5. command.run(ctx)
6. command.after(ctx)       (only if run() succeeded and !ctx.stopped)
       │
       ▼
7. +deploy.middleware       afterExecute()
8. [admin] +middleware      afterExecute()
9. root +middleware         afterExecute()
10. +global-middleware      afterExecute()
```

::: note
Guards (`guildOnly`, `dmOnly`, `ownerOnly`, `guilds`, `userPermissions`, `botPermissions`), cooldowns, and declarative argument parsing all run **before** middleware. If a command is denied, on cooldown, or fails argument validation, middleware does not execute.
:::

## Defining middleware

Use `defineMiddleware()` as the default export (or named export `export const middleware = defineMiddleware(...)`). In Conflux v2, **both `beforeExecute` and `afterExecute` are optional**—you only need to provide at least one of them.

```ts
import { defineMiddleware } from "@confluxjs/conflux";

// beforeExecute-only middleware
export default defineMiddleware({
  beforeExecute(ctx) {
    console.log(`[cmd:start] ${ctx.commandName} by ${ctx.message.author.id}`);
  },
});
```

```ts
import { defineMiddleware } from "@confluxjs/conflux";

// afterExecute-only middleware
export default defineMiddleware({
  afterExecute(ctx) {
    console.log(`[cmd:end] ${ctx.commandName} (stopped=${ctx.stopped})`);
  },
});
```

### Type signature

```ts
export type CommandMiddleware = {
  beforeExecute?(ctx: CommandContext): boolean | void | Promise<boolean | void>;
  afterExecute?(ctx: CommandContext): void | Promise<void>;
};
```

## Sharing typed data with `ctx.state`

Every command invocation receives a fresh `ctx.state` (`Map<string, unknown>`) along with typed convenience helpers `ctx.set<T>(key, value)` and `ctx.get<T>(key)`:

```ts
// src/commands/+global-middleware.ts
import { defineMiddleware } from "@confluxjs/conflux";

export default defineMiddleware({
  beforeExecute(ctx) {
    ctx.set("requestId", crypto.randomUUID());
    ctx.set("startedAt", performance.now());
  },
  afterExecute(ctx) {
    const requestId = ctx.get<string>("requestId");
    const startedAt = ctx.get<number>("startedAt") ?? performance.now();
    const elapsedMs = (performance.now() - startedAt).toFixed(1);
    console.log(`[${requestId}] ${ctx.commandName} completed in ${elapsedMs}ms`);
  },
});
```

Inside your command handler, read the same values with `ctx.get<T>()`:

```ts
export default defineCommand({
  name: "status",
  async run(ctx) {
    const requestId = ctx.get<string>("requestId") ?? "unknown";
    await ctx.message.reply(`Operational (trace: \`${requestId}\`)`);
  },
});
```

For larger codebases, define a small helper module (for example `src/commands/_state.ts`) with typed getters and setters so keys never drift out of sync.

## Clean short-circuiting and error behavior

In `beforeExecute`, you can halt execution cleanly without throwing an error in either of two ways:

- Return `false` (or `Promise<false>`).
- Call `ctx.stop()`.

```ts
import { defineMiddleware } from "@confluxjs/conflux";

export default defineMiddleware({
  async beforeExecute(ctx) {
    if (isMaintenanceMode() && !ctx.conflux.config.owners.includes(ctx.message.author.id)) {
      await ctx.message.reply("The bot is currently undergoing maintenance.");
      ctx.stop();
      return false;
    }
  },
});
```

### Exact unwind semantics

Conflux tracks every middleware that has started (`startedMiddleware`):

1. **Middleware without `beforeExecute`**: Added to `startedMiddleware` immediately so its `afterExecute` runs during unwind.
2. **Short-circuit in `beforeExecute`**: If middleware `i` returns `false` or calls `ctx.stop()`, middleware `i` is **not** added to `startedMiddleware`. Downstream middleware (`i + 1..N`) and `command.run` / `command.after` are skipped. All outer middleware that already completed `beforeExecute` (`i - 1` down to `0`) **still run `afterExecute`** in reverse order inside `finally`.
3. **Error thrown in `beforeExecute`**: Reported via `conflux.reportError(error, { scope: "middleware-before", commandName, middlewareIndex: i })`. Downstream middleware and `command.run` are skipped, and outer middleware (`i - 1` down to `0`) still unwind via `afterExecute`.
4. **Error thrown in `command.run`**: Reported via `conflux.reportError(error, { scope: "command", commandName })`. `command.after` is skipped, and all started middleware still unwind via `afterExecute`.
5. **Error thrown in `afterExecute`**: Reported via `conflux.reportError(error, { scope: "middleware-after", commandName, middlewareIndex: i })`, and unwinding continues for the remaining outer middleware so resource cleanup never leaks.

## Real-world recipes

### 1. Timing, metrics, and structured logging

Place this in `src/commands/+global-middleware.ts` to record latency and invocation metrics for every command:

```ts
import { defineMiddleware } from "@confluxjs/conflux";

type TimingState = {
  startedAt: number;
  traceId: string;
};

const TIMING_KEY = "metrics:timing";

export default defineMiddleware({
  beforeExecute(ctx) {
    const state: TimingState = {
      startedAt: performance.now(),
      traceId: crypto.randomUUID().slice(0, 8),
    };
    ctx.set(TIMING_KEY, state);
  },
  afterExecute(ctx) {
    const timing = ctx.get<TimingState>(TIMING_KEY);
    if (!timing) return;

    const durationMs = Number((performance.now() - timing.startedAt).toFixed(2));
    console.info(
      JSON.stringify({
        event: "command_executed",
        traceId: timing.traceId,
        command: ctx.commandName,
        subcommand: ctx.subcommandName ?? null,
        guildId: ctx.message.guildId ?? null,
        userId: ctx.message.author.id,
        stopped: ctx.stopped,
        durationMs,
      }),
    );
  },
});
```

### 2. Feature-flag and entitlement gate

Place this in a category folder such as `src/commands/[beta]/+middleware.ts` to gate all beta commands behind per-guild feature flags:

```ts
import { defineMiddleware } from "@confluxjs/conflux";

import { isFeatureEnabled } from "../../services/feature-flags.js";

export default defineMiddleware({
  async beforeExecute(ctx) {
    const guildId = ctx.message.guildId;
    if (!guildId) {
      await ctx.message.reply("Beta commands require a server context.");
      return false;
    }

    const enabled = await isFeatureEnabled(guildId, "beta-commands");
    if (!enabled) {
      await ctx.message.reply(
        `\`${ctx.commandName}\` is part of the beta program and is not enabled in this server.`,
      );
      ctx.stop();
      return false;
    }
  },
});
```

### 3. Database session injection with guaranteed cleanup

Because `afterExecute` runs inside a `finally` block for every middleware whose `beforeExecute` succeeded, middleware is a clean place to acquire and release scoped database connections:

```ts
// src/commands/[economy]/+middleware.ts
import { defineMiddleware } from "@confluxjs/conflux";

import { pool, type PoolClient } from "../../db/pool.js";

export const DB_CLIENT_KEY = "db:client";

export default defineMiddleware({
  async beforeExecute(ctx) {
    const client = await pool.connect();
    ctx.set<PoolClient>(DB_CLIENT_KEY, client);
  },
  afterExecute(ctx) {
    const client = ctx.get<PoolClient>(DB_CLIENT_KEY);
    if (client) {
      client.release();
    }
  },
});
```

Commands inside `src/commands/[economy]/` can then retrieve the connection directly from `ctx.get<PoolClient>(DB_CLIENT_KEY)` without repeating connection acquisition or `try / finally` release boilerplate.
