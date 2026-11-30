---
title: Migrating to v2
description: Exhaustive upgrade checklist and side-by-side diffs for migrating from Conflux 0.x to 2.0.0
---

# Migrating from 0.x to v2.0.0

Conflux v2.0.0 is a comprehensive architectural, security, performance, and developer-experience upgrade. Most existing command and event modules continue to run with minimal changes, while a small set of breaking changes removes global singletons and aligns Conflux with modern Node.js and `tsdown@0.23`.

## Upgrade checklist

Work through these steps in order:

1. **Verify runtime requirements**: Ensure your environment runs **Node.js `>= 20.0.0`** and **`@fluxerjs/core@^3.0.0`**.
2. **Upgrade packages**: Update `@confluxjs/conflux` to `^2.0.0` (and `tsdown` to `^0.23.7` if installed directly).
3. **Update `package.json` scripts**: Add `"check": "conflux check"` and `"info": "conflux info"` alongside `dev`, `build`, and `start`.
4. **Audit `.env` and `.env.local`**: Confirm that `.env.local` intentionally overrides `.env` (previously inverted in `0.x`).
5. **Apply breaking code changes**: Update `ctx.args()`, `stopAllEvents()`, `getConfig()`/`setConfig()`, `PrefixResolver`, `tsdown` options, and any helper files under `commandsDir` / `eventsDir`.
6. **Validate offline**: Run `conflux check --verbose` and `tsc --noEmit` to catch broken exports, missing env vars, or type mismatches before logging in.
7. **Verify production build**: Run `conflux build` and confirm `dist/conflux.manifest.json` is emitted cleanly, then test `conflux start`.

### Step 1: Update dependencies

<PackageManagerSwitcher
  defaultManager="pnpm"
  npm="npm install @confluxjs/conflux@^2.0.0 @fluxerjs/core@^3.0.0"
  pnpm="pnpm add @confluxjs/conflux@^2.0.0 @fluxerjs/core@^3.0.0"
  yarn="yarn add @confluxjs/conflux@^2.0.0 @fluxerjs/core@^3.0.0"
  bun="bun add @confluxjs/conflux@^2.0.0 @fluxerjs/core@^3.0.0"
/>

## Breaking changes (before & after)

### 1. `ctx.args` is now a parsed object; use `ctx.rawArgs` for raw tokens

In `0.x`, `ctx.args()` was a function returning `string[]`. In `2.0.0`, `ctx.args` is a strongly-typed object parsed from your declarative `args` schema, and `ctx.rawArgs` is the raw `string[]` token array.

::: code-group

```ts [Before (0.x)]
import type { MessageCommand } from "@confluxjs/conflux";

export const data = { name: "say" };

export const message: MessageCommand = async (ctx) => {
  const [target, ...rest] = ctx.args();
  if (!target || rest.length === 0) {
    await ctx.message.reply("Usage: !say <target> <text>");
    return;
  }
  await ctx.message.reply(`${target}: ${rest.join(" ")}`);
};
```

```ts [After (2.0.0 — defineCommand)]
import { defineCommand } from "@confluxjs/conflux";

export default defineCommand({
  name: "say",
  args: {
    target: { type: "string", required: true },
    text: { type: "rest", required: true },
  },
  async run(ctx) {
    // ctx.args is typed as { target: string; text: string }
    // ctx.rawArgs is string[]
    await ctx.message.reply(`${ctx.args.target}: ${ctx.args.text}`);
  },
});
```

```ts [After (2.0.0 — quick minimal fix)]
import type { MessageCommand } from "@confluxjs/conflux";

export const data = { name: "say" };

export const message: MessageCommand = async (ctx) => {
  const [target, ...rest] = ctx.rawArgs;
  if (!target || rest.length === 0) {
    await ctx.message.reply("Usage: !say <target> <text>");
    return;
  }
  await ctx.message.reply(`${target}: ${rest.join(" ")}`);
};
```

:::

### 2. Global `stopAllEvents()` replaced by instance-scoped event controls

In `0.x`, a module-level singleton halted events across the entire process. In `2.0.0`, event control is scoped per `Conflux` instance and per event dispatch:

- Use **`ctx.stopPropagation()`** to stop remaining handlers for the **current emission only**.
- Use **`ctx.haltEvents()`** (or `conflux.haltEvents()`) to pause all event handlers on that `Conflux` instance, and **`conflux.resumeEvents()`** to resume them.

::: code-group

```ts [Before (0.x)]
import { stopAllEvents, type EventHandler } from "@confluxjs/conflux";

const handler: EventHandler<"messageCreate"> = (ctx, message) => {
  if (message.author.bot) {
    ctx.stopAllEvents();
    // or stopAllEvents();
  }
};

export default handler;
```

```ts [After (2.0.0)]
import { defineEvent } from "@confluxjs/conflux";

export default defineEvent<"messageCreate">((ctx, message) => {
  if (message.author.bot) {
    // Stops remaining messageCreate handlers for this message only
    ctx.stopPropagation();
    return;
  }

  if (message.content === "!emergency-halt") {
    // Halts all event handlers on this Conflux instance
    ctx.haltEvents();
  }
});
```

:::

### 3. Global `getConfig()` / `setConfig()` removed

Global configuration singletons were removed so multiple `Conflux` instances can coexist cleanly (for example, in unit tests). Read the resolved configuration directly from `ctx.conflux.config` or `conflux.config`:

::: code-group

```ts [Before (0.x)]
import { getConfig, type MessageCommand } from "@confluxjs/conflux";

export const message: MessageCommand = async (ctx) => {
  const cfg = getConfig();
  await ctx.message.reply(`Commands dir: ${cfg.commandsDir}`);
};
```

```ts [After (2.0.0)]
import { defineCommand } from "@confluxjs/conflux";

export default defineCommand({
  name: "where",
  async run(ctx) {
    const cfg = ctx.conflux.config;
    await ctx.message.reply(`Prefixes: ${cfg.prefix.join(", ")}`);
  },
});
```

:::

### 4. `.env.local` precedence fixed

In `0.x`, `.env` was loaded first with first-wins logic, causing `.env` to override `.env.local`. In `2.0.0`, Conflux follows standard precedence (highest wins):

| Priority    | `0.x` (Broken)               | `2.0.0` (Standard)           |
| ----------- | ---------------------------- | ---------------------------- |
| 1 (Highest) | Existing shell `process.env` | Existing shell `process.env` |
| 2           | `.env`                       | `.env.<NODE_ENV>.local`      |
| 3           | `.env.local`                 | `.env.local`                 |
| 4           | —                            | `.env.<NODE_ENV>`            |
| 5 (Lowest)  | —                            | `.env`                       |

**Action required**: If you previously left stale values in `.env.local` because `.env` was masking them, remove or update those values in `.env.local` before running `conflux dev` or `conflux start`.

### 5. `PrefixResolver` now receives `message?: Message`

Dynamic prefix resolvers registered with `conflux.setPrefix()` now receive the incoming Fluxer `Message` (optional when called outside a message context), enabling per-guild or per-channel prefixes:

::: code-group

```ts [Before (0.x)]
export const configure: ConfluxConfigure = (conflux) => {
  conflux.setPrefix(() => "!");
};
```

```ts [After (2.0.0)]
export const configure: ConfluxConfigure = (conflux) => {
  conflux.setPrefix(async (message) => {
    if (!message?.guildId) {
      return "!";
    }
    return (await getGuildPrefix(message.guildId)) ?? "!";
  });
};
```

:::

Existing zero-argument resolvers (`() => "!"`) remain valid TypeScript because `message` is an optional parameter, so you only need to update resolvers where you want per-message logic or strict function-type variables.

### 6. `tsdown` options updated for `tsdown@^0.23.7`

`tsdown@0.23` replaced the old `Options` type with `InlineConfig`. `ConfluxTsdownOptions` is now derived from `InlineConfig` (omitting Conflux-managed keys `config`, `configLoader`, `cwd`, `entry`, `filter`, `outDir`, and `watch`).

::: code-group

```ts [Before (0.x)]
import type { Options } from "tsdown";
import { defineConfig } from "@confluxjs/conflux";

const tsdown: Partial<Options> = {
  target: "node20",
};

export default defineConfig({ tsdown });
```

```ts [After (2.0.0)]
import { defineConfig, type ConfluxTsdownOptions } from "@confluxjs/conflux";

const tsdown: ConfluxTsdownOptions = {
  target: "node22",
  external: ["better-sqlite3"],
};

export default defineConfig({ tsdown });
```

:::

### 7. Module discovery excludes test, declaration, and `_`-prefixed files

In `2.0.0`, `commandsDir` and `eventsDir` automatically ignore:

- TypeScript declaration files: `*.d.ts`, `*.d.mts`, `*.d.cts`
- Co-located test files: `*.test.*`, `*.spec.*`
- Underscore-prefixed files and event folders: `_helpers.ts`, `_shared/`, etc.

**Action required**: If you previously had a command or event filename intentionally starting with `_`, rename it (or set its explicit `name` in `defineCommand()` while giving the file a non-underscored name). Conversely, you can now safely place `_utils.ts` helpers and `ping.test.ts` unit tests directly alongside your commands.

## Summary of breaking changes

| Area             | `0.x`                                     | `2.0.0`                                                               |
| ---------------- | ----------------------------------------- | --------------------------------------------------------------------- |
| Raw command args | `ctx.args()`                              | `ctx.rawArgs` (and typed `ctx.args` with schema)                      |
| Event halting    | `stopAllEvents()` / `ctx.stopAllEvents()` | `ctx.stopPropagation()`, `ctx.haltEvents()`, `conflux.resumeEvents()` |
| Config access    | `getConfig()` / `setConfig()`             | `ctx.conflux.config` / `conflux.config`                               |
| `.env.local`     | Overridden by `.env`                      | Overrides `.env`; shell `process.env` overrides all                   |
| `PrefixResolver` | `() => string \| string[]`                | `(message?: Message) => string \| string[] \| Promise<...>`           |
| `tsdown` type    | `Options` (`tsdown@0.15`)                 | `ConfluxTsdownOptions` (`InlineConfig` from `tsdown@0.23`)            |
| Discovery filter | Loaded all `.ts`/`.js` files              | Ignores `*.d.*`, `*.test.*`, `*.spec.*`, and `_*`                     |

## Incremental adoption strategy

You do not need to rewrite your entire bot in one pull request. Conflux v2 keeps backwards compatibility for legacy module shapes so you can modernize incrementally:

### Phase 1: Upgrade & pass `conflux check` (required)

1. Bump `@confluxjs/conflux` to `^2.0.0`.
2. Replace `ctx.args()` with `ctx.rawArgs`, `stopAllEvents()` with `ctx.stopPropagation()` / `ctx.haltEvents()`, and `getConfig()` with `ctx.conflux.config`.
3. Verify `.env.local` values and run `pnpm check` + `pnpm build`.

Legacy named command exports (`export const data = ...`, `export const message = ...`), legacy middleware, and default-exported event functions continue to work in v2.

### Phase 2: Adopt v2 authoring helpers module by module

1. **Commands**: Convert commands one at a time to `export default defineCommand({ ... })`, replacing manual argument parsing with declarative `args` schemas, `cooldown`, and guards (`guildOnly`, `ownerOnly`, `userPermissions`, `botPermissions`).
2. **Middleware**: Convert middleware files to `export default defineMiddleware({ ... })`. Drop empty `beforeExecute` or `afterExecute` stubs (both are now optional), share values through `ctx.set()` / `ctx.get()`, and replace thrown sentinel errors with `ctx.stop()` or `return false`.
3. **Events**: Convert event handlers to `export default defineEvent<"eventName">(handler, { once, priority })` to get full payload inference and explicit ordering.

### Phase 3: Enable v2 runtime & CI features

1. Wire `conflux.onCooldown()`, `conflux.onArgError()`, `conflux.onCommandDenied()`, and `conflux.onShutdown()` inside `configure(conflux)` in `src/index.ts`.
2. Add `conflux check` to your CI workflow (GitHub Actions, GitLab CI, etc.) so every pull request validates config, commands, middleware, and events offline.
3. Configure `mentionPrefix: true`, `owners`, and `defaultCooldown` in `conflux.config.ts` if helpful for your bot.

## Next steps

- [Commands](/guides/commands) — Full guide to `defineCommand()`, typed args, subcommands, and cooldowns.
- [Events](/guides/events) — Full guide to `defineEvent()`, priorities, and propagation control.
- [Middleware](/guides/middleware) — Full guide to `defineMiddleware()`, `ctx.state`, and short-circuiting.
- [Testing](/guides/testing) — Add Vitest unit tests and `conflux check` CI validation.
