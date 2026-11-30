---
title: Performance Guide
description: Cold-start optimization, dispatch hot-path tuning, cooldown memory management, bundler settings, and Node.js profiling for Conflux v2 bots
---

# Performance Guide

Conflux v2 is architected to keep both startup latency and per-message overhead low out of the box. As a bot grows to hundreds of commands or tens of thousands of guilds, understanding where time and memory are spent lets you scale cleanly without fighting the framework.

## Cold-Start Optimization

### Deterministic production boots with `conflux.manifest.json`

When you run `conflux build`, `buildBotProject()` compiles your entry file, commands, middleware, and event handlers into `dist/` and emits `dist/conflux.manifest.json`:

```json
{
  "version": 2,
  "builtAt": "2026-01-15T12:00:00.000Z",
  "entry": "index.js",
  "commandsDir": "commands",
  "eventsDir": "events",
  "entries": ["index", "commands/ping", "events/ready/01-log"]
}
```

In production, `conflux start` reads `conflux.manifest.json` first and passes the resolved `entry`, `commandsDir`, and `eventsDir` paths directly to `runConflux({ production: true })`. This avoids filesystem probing across candidate output extensions and ensures Node loads pre-compiled ESM directly with zero runtime transpilation.

::: tip Always ship `dist/` and `conflux.manifest.json`
Never run `conflux dev` or raw `.ts` files in production. `conflux build` + `conflux start` eliminates TypeScript compilation overhead at boot and guarantees every command and event module was validated ahead of time.
:::

### Parallel module loading

During startup, `runConflux()` loads the command registry and event handler registry concurrently:

```ts
const [commandRegistry, eventHandlers] = await Promise.all([
  loadCommandRegistry(config.commandsDir, { caseSensitive: config.caseSensitive }),
  loadEventHandlerRegistry(config.eventsDir),
]);
```

Inside both loaders, individual command modules, middleware modules, and event handler modules are also imported concurrently via `Promise.all` while preserving deterministic ordering (middleware chain order for commands; `priority` ascending then `filePath` lexicographical order for events).

To keep parallel startup fast:

- **Avoid top-level synchronous I/O** (`readFileSync`, `execSync`) inside command or event files. Defer heavy initialization to `configure(conflux)` or lazy singletons.
- **Avoid unnecessary eager imports** of large optional dependencies (for example, image-processing libraries or PDF generators) at the top of rarely used commands; use dynamic `await import(...)` inside `run(ctx)` when a command is invoked infrequently.
- **Keep `conflux.config.*` lightweight.** TypeScript config files (`conflux.config.ts`) are bundled on the fly via `tsdown` into `.conflux/.config-cache/` and cleaned up immediately. Keeping config files free of heavy runtime imports keeps config loading in the low tens of milliseconds. If you need absolute minimum cold-start latency in ephemeral containers, a plain `conflux.config.mjs` skips the config bundling step entirely.

## Message-Dispatch Hot Path

Every `messageCreate` event flows through `dispatchPrefixCommand()`. Conflux v2 optimizes the common path in several ways:

1. **Bot-message fast exit**: `if (message.author.bot) return;` runs before prefix resolution or tokenization.
2. **`O(1)` command trigger lookup**: `loadCommandRegistry()` builds a `Map<string, LoadedCommand>` (`registry.byTrigger`) mapping every command name and alias (lowercased when `caseSensitive: false`) directly to its `LoadedCommand`. Subcommands are likewise indexed in a `Map` on each `LoadedCommand`.
3. **Precomputed middleware chains**: `resolveMiddlewareChain()` resolves the full ordered chain (`+global-middleware` -> directory `+middleware` chain -> `+<command>.middleware`) once at startup and stores it on `LoadedCommand.middleware`. Dispatching a command reads `command.middleware` in `O(1)` time without touching the filesystem or walking directory paths.
4. **Longest-prefix matching**: `matchPrefix()` sorts candidate prefixes by descending length (`b.length - a.length`) so multi-character prefixes such as `"!!"` match before `"!"`. Keep the prefix list returned per message small (typically 1 to 3 entries) to avoid unnecessary array allocations on every message.

### Caching dynamic prefixes in `setPrefix()`

`conflux.resolvePrefixes(message)` is called on **every non-bot message**, even messages that are not commands. Performing an uncached database or Redis query inside `setPrefix()` will add network latency to every message your bot receives.

Cache per-guild prefixes in memory with a bounded TTL or write-through invalidation when a guild updates its prefix:

```ts
// src/index.ts
import { Client } from "@fluxerjs/core";
import type { ConfluxConfigure } from "@confluxjs/conflux";
import { db } from "./db.js";

export const client = new Client();

type CachedPrefix = { value: string[]; expiresAt: number };

const PREFIX_TTL_MS = 5 * 60 * 1000; // 5 minutes
const MAX_CACHED_GUILDS = 50_000;
const prefixCache = new Map<string, CachedPrefix>();

export function invalidateGuildPrefix(guildId: string): void {
  prefixCache.delete(guildId);
}

export const configure: ConfluxConfigure = (conflux) => {
  conflux.setPrefix(async (message) => {
    const guildId = message?.guildId;
    if (!guildId) {
      return conflux.config.prefix;
    }

    const now = Date.now();
    const cached = prefixCache.get(guildId);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }

    const row = await db.getGuildPrefix(guildId);
    const resolved = row ? [row] : conflux.config.prefix;

    if (prefixCache.size >= MAX_CACHED_GUILDS) {
      const oldestKey = prefixCache.keys().next().value;
      if (oldestKey !== undefined) {
        prefixCache.delete(oldestKey);
      }
    }

    prefixCache.set(guildId, { value: resolved, expiresAt: now + PREFIX_TTL_MS });
    return resolved;
  });
};
```

::: warning Avoid async work before prefix matching when possible
When a cached value is already available, returning a resolved array from a synchronous function (`(message) => ...`) avoids allocating an extra `Promise` on every message. Only return a `Promise` on cache misses.
:::

### Keep middleware lean

Because `+global-middleware` executes for every matched command, avoid expensive synchronous serialization or redundant database queries in global middleware. Use directory-scoped `+middleware.ts` or command-scoped `+<name>.middleware.ts` so expensive checks (such as loading a user's economy profile) only run for commands that need them. Pass loaded data to the command via `ctx.set(key, value)` / `ctx.get<T>(key)` rather than querying twice.

## Memory Management & Cooldowns

### Tuning `MemoryCooldownStore`

By default, every `Conflux` instance initializes `conflux.cooldowns` with `new MemoryCooldownStore(10_000)`. Internally, `MemoryCooldownStore` stores `key -> expiresAt` in a `Map<string, number>` and protects against unbounded growth in three ways:

1. **Lazy expiration**: `getRemaining(key)` deletes expired entries on read.
2. **Capacity-triggered pruning**: When `entries.size >= maxEntries` during `set()`, `prune(now)` sweeps and removes all expired entries.
3. **FIFO eviction fallback**: If the map is still at capacity after pruning (meaning `maxEntries` active cooldowns exist simultaneously), the oldest inserted key is evicted so memory stays strictly bounded.

Tune `maxEntries` and schedule periodic pruning for high-traffic bots:

```ts
// src/index.ts
import { Client } from "@fluxerjs/core";
import { MemoryCooldownStore, type ConfluxConfigure } from "@confluxjs/conflux";

export const client = new Client();

export const configure: ConfluxConfigure = (conflux) => {
  const store = new MemoryCooldownStore(50_000);
  conflux.setCooldownStore(store);

  // Periodically reclaim expired entries during quiet periods
  const pruneTimer = setInterval(() => {
    store.prune();
  }, 60_000);
  pruneTimer.unref();

  conflux.onShutdown(() => {
    clearInterval(pruneTimer);
    store.clear();
  });
};
```

### Offloading cooldowns to Redis for large or multi-process bots

In-memory cooldowns are process-local and reset on restart. For bots with high concurrency, long cooldowns (hours or days), or multiple shards/replicas, implement the `CooldownStore` interface backed by Redis:

```ts
// src/redis-cooldown-store.ts
import type { CooldownStore } from "@confluxjs/conflux";
import type { Redis } from "ioredis";

export class RedisCooldownStore implements CooldownStore {
  constructor(
    private readonly redis: Redis,
    private readonly keyPrefix = "conflux:cd:",
  ) {}

  async getRemaining(key: string): Promise<number> {
    const pttl = await this.redis.pttl(`${this.keyPrefix}${key}`);
    // Redis returns -2 if key does not exist, -1 if no TTL
    return pttl > 0 ? pttl : 0;
  }

  async set(key: string, durationMs: number): Promise<void> {
    if (durationMs <= 0) {
      return;
    }
    await this.redis.set(`${this.keyPrefix}${key}`, "1", "PX", Math.ceil(durationMs));
  }

  async clear(key?: string): Promise<void> {
    if (key !== undefined) {
      await this.redis.del(`${this.keyPrefix}${key}`);
      return;
    }
    let cursor = "0";
    do {
      const [nextCursor, keys] = await this.redis.scan(
        cursor,
        "MATCH",
        `${this.keyPrefix}*`,
        "COUNT",
        500,
      );
      cursor = nextCursor;
      if (keys.length > 0) {
        await this.redis.del(...keys);
      }
    } while (cursor !== "0");
  }
}
```

Register it in `configure(conflux)` and close the Redis client in `onShutdown`:

```ts
// src/index.ts
import { Client } from "@fluxerjs/core";
import type { ConfluxConfigure } from "@confluxjs/conflux";
import Redis from "ioredis";
import { RedisCooldownStore } from "./redis-cooldown-store.js";

export const client = new Client();

export const configure: ConfluxConfigure = (conflux) => {
  const redis = new Redis(process.env.REDIS_URL ?? "redis://127.0.0.1:6379");
  conflux.setCooldownStore(new RedisCooldownStore(redis));

  conflux.onShutdown(async () => {
    await redis.quit();
  });
};
```

## Bundler Optimization (`tsdown` / Rolldown)

Conflux v2 uses `tsdown` (powered by Rolldown) to bundle your bot in `buildBotProject()`. Default production build settings are:

| Option      | Production Default (`conflux build`) | Dev Default (`conflux dev`) |
| ----------- | ------------------------------------ | --------------------------- |
| `format`    | `"esm"`                              | `"esm"`                     |
| `platform`  | `"node"`                             | `"node"`                    |
| `minify`    | `true`                               | `false`                     |
| `sourcemap` | `false` (enable with `--sourcemap`)  | `true`                      |
| `dts`       | `false`                              | `false`                     |
| `clean`     | `true`                               | `true`                      |

You can customize bundler behavior via the `tsdown` property in `conflux.config.ts`. Conflux reserves internal keys (`config`, `configLoader`, `cwd`, `entry`, `filter`, `outDir`, `watch`) and strips them in `mergeTsdownOptions()` so user options cannot break build discovery.

### Marking native addons and heavy packages as external

Native `.node` addons (such as `better-sqlite3`, `sharp`, `@napi-rs/canvas`, or `bcrypt`) cannot be inlined into a JS bundle. Mark them external in `conflux.config.ts`:

```ts
// conflux.config.ts
import { defineConfig } from "@confluxjs/conflux";

export default defineConfig({
  prefix: "!",
  tsdown: {
    deps: {
      neverBundle: ["better-sqlite3", "sharp", "@napi-rs/canvas"],
    },
    target: "node22",
  },
});
```

### Minification and sourcemaps

- **Minification** reduces disk footprint and V8 parse time for large bundles. Disable it temporarily with `conflux build --no-minify` when debugging production-only issues.
- **Sourcemaps** add build time and disk size but make stack traces readable when minification is enabled. Enable them with `conflux build --sourcemap` or `tsdown: { sourcemap: true }`, and run Node with `--enable-source-maps` in production so stack traces map back to TypeScript line numbers:

```bash
NODE_OPTIONS="--enable-source-maps" conflux start
```

## Profiling and Benchmarking in Node.js

### Timing commands with global middleware

Use `performance.now()` and `ctx.state` in `+global-middleware.ts` to measure end-to-end command latency without mutating command code:

```ts
// src/commands/+global-middleware.ts
import { defineMiddleware } from "@confluxjs/conflux";

const SLOW_COMMAND_MS = 250;

export default defineMiddleware({
  beforeExecute(ctx) {
    ctx.set("perf:start", performance.now());
  },
  afterExecute(ctx) {
    const start = ctx.get<number>("perf:start");
    if (start === undefined) {
      return;
    }
    const elapsedMs = performance.now() - start;
    if (elapsedMs >= SLOW_COMMAND_MS) {
      console.warn(
        JSON.stringify({
          level: "warn",
          msg: "slow_command",
          command: ctx.commandName,
          elapsedMs: Number(elapsedMs.toFixed(2)),
          guildId: ctx.message.guildId ?? null,
        }),
      );
    }
  },
});
```

### CPU and heap profiling

Node.js includes built-in V8 profilers that work directly with `conflux start`:

```bash
# Record a CPU profile (generates CPU.*.cpuprofile)
NODE_OPTIONS="--cpu-prof --cpu-prof-dir=./profiles" conflux start

# Record a sampling heap profile (generates Heap.*.heapprofile)
NODE_OPTIONS="--heap-prof --heap-prof-dir=./profiles" conflux start
```

Send `SIGTERM` (`kill -TERM <pid>`) so Conflux runs its graceful shutdown sequence and flushes the profile to disk. Open `.cpuprofile` and `.heapprofile` files in Chrome DevTools (**Performance** and **Memory** panels) or `speedscope` to inspect hot functions and allocation sites.

### Monitoring event-loop lag and RSS

Track event-loop delay and heap usage with `node:perf_hooks` in `configure(conflux)`:

```ts
import { monitorEventLoopDelay } from "node:perf_hooks";
import type { ConfluxConfigure } from "@confluxjs/conflux";

export const configure: ConfluxConfigure = (conflux) => {
  const eld = monitorEventLoopDelay({ resolution: 20 });
  eld.enable();

  const metricsTimer = setInterval(() => {
    const mem = process.memoryUsage();
    console.log(
      JSON.stringify({
        type: "runtime_metrics",
        rssMb: Math.round(mem.rss / 1024 / 1024),
        heapUsedMb: Math.round(mem.heapUsed / 1024 / 1024),
        eventLoopP99Ms: Number((eld.percentile(99) / 1e6).toFixed(2)),
      }),
    );
    eld.reset();
  }, 60_000);
  metricsTimer.unref();

  conflux.onShutdown(() => {
    clearInterval(metricsTimer);
    eld.disable();
  });
};
```

### Microbenchmarking command dispatch

Because `dispatchPrefixCommand()` is exported from `@confluxjs/conflux/commands`, you can benchmark your command dispatch pipeline offline against synthetic messages without connecting to Fluxer:

```ts
import type { Client, Message } from "@fluxerjs/core";
import { Conflux } from "@confluxjs/conflux";
import { dispatchPrefixCommand, loadCommandRegistry } from "@confluxjs/conflux/commands";

const conflux = new Conflux();
const registry = await loadCommandRegistry("./dist/commands");
const client = { user: { id: "bot-1" } } as unknown as Client;
const message = {
  content: "!ping",
  channelId: "c1",
  guildId: "g1",
  guild: null,
  author: { id: "u1", bot: false },
  reply: async () => undefined,
} as unknown as Message;

const iterations = 10_000;
const start = performance.now();
for (let i = 0; i < iterations; i += 1) {
  await dispatchPrefixCommand(message, client, conflux, registry);
}
const elapsed = performance.now() - start;
console.log(
  `${iterations} dispatches in ${elapsed.toFixed(1)}ms (${(iterations / (elapsed / 1000)).toFixed(0)} ops/sec)`,
);
```
