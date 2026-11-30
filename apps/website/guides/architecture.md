---
title: Architecture
description: Deep dive into Conflux v2 internals including the boot sequence, config bundling, build/dev/start lifecycles, message dispatch pipeline, event controller, and programmatic embedding
---

# Architecture

Conflux v2 is structured as a thin, composable runtime over `@fluxerjs/core` paired with a Rolldown-powered (`tsdown`) build and development toolchain. All runtime state lives on an explicit `Conflux` instance rather than module-level singletons, allowing deterministic testing, clean shutdowns, and multiple isolated instances per process.

## High-Level Module Map

| Subpath Export                  | Responsibility                                                                                                                                                                                                |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@confluxjs/conflux`            | Primary public API (`Conflux`, `createConflux`, `runConflux`, `defineConfig`, `defineCommand`, `defineMiddleware`, `defineEvent`, `MemoryCooldownStore`, `parseCommandArgs`, `tokenizeArgs`, `redactSecrets`) |
| `@confluxjs/conflux/config`     | Config discovery (`findConfigPath`), TS config bundling (`loadConfluxConfig`), defaults & validation (`resolveConfluxConfig`, `validateConfluxConfig`)                                                        |
| `@confluxjs/conflux/commands`   | Command/middleware discovery, parallel loading, chain precomputation (`computeDirectoryChain`, `resolveMiddlewareChain`), dispatch (`dispatchPrefixCommand`), cooldowns, argument parsing                     |
| `@confluxjs/conflux/events`     | `EventPipelineController`, `defineEvent`, `registerConfluxEventHandlers`                                                                                                                                      |
| `@confluxjs/conflux/runtime`    | `runConflux`, `defaultConfluxErrorHandler`, `invokeConfluxErrorHandler`                                                                                                                                       |
| `@confluxjs/conflux/cli`        | CLI router (`dev`, `build`, `start`, `check`, `info`)                                                                                                                                                         |
| `@confluxjs/conflux/start`      | Production start entrypoint (`runStartCommand`)                                                                                                                                                               |
| `@confluxjs/conflux/dev-runner` | File watcher and dev child-process supervisor (`runProjectDevWatch`)                                                                                                                                          |

## Boot Sequence (`runConflux`)

Calling `runConflux(options)` executes the following ordered boot sequence:

1. **Environment mode**: If `options.production` is `true`, sets `process.env.NODE_ENV = "production"`.
2. **Configuration resolution**: Uses `options.config` if supplied, otherwise calls `loadConfluxConfig(root)` to discover, load, validate, and normalize `conflux.config.*`.
3. **Environment loading**: Calls `loadProjectEnv(loaded.root, { mode, files: loaded.envFiles })` with standard precedence (`process.env` > `.env.<mode>.local` > `.env.local` > `.env.<mode>` > `.env`).
4. **Path overrides**: Applies any explicit `options.entry`, `options.eventsDir`, or `options.commandsDir` overrides (used by `conflux start` and `conflux dev` to point at compiled output).
5. **Token resolution & entry check**: Calls `resolveBotToken(config)` (checking `config.token`, `process.env[config.env]`, then `FLUXER_BOT_TOKEN`, `CONFLUX_BOT_TOKEN`, `BOT_TOKEN`) and verifies `config.entry` exists on disk.
6. **Entry module loading**: `loadEntryModule(config.entry)` imports your entry file and extracts `client` (named `client` export or default export) and the optional `configure(conflux)` hook.
7. **Instance initialization**: Creates `new Conflux({ root: config.root, config })`, calls `conflux.registerSecret(token)`, attaches `conflux.client = client`, sets the default prefix resolver `() => config.prefix`, and awaits `configure?.(conflux)`.
8. **Parallel registry loading**: Concurrently runs `loadCommandRegistry(config.commandsDir, { caseSensitive: config.caseSensitive })` and `loadEventHandlerRegistry(config.eventsDir)` via `Promise.all`.
9. **Listener registration**: Assigns `conflux.commands = commandRegistry`, then calls `registerConfluxEventHandlers(client, conflux, eventHandlers)` and `registerConfluxCommands(client, conflux, commandRegistry)`.
10. **Signal handlers**: Unless `options.handleSignals === false`, attaches `process.once("SIGINT", ...)` and `process.once("SIGTERM", ...)` to invoke `conflux.stop()` before exiting.
11. **Client login**: Awaits `client.login(token)` and returns the live `Conflux` instance.

::: info Why `configure(conflux)` runs before registry loading
Running `configure(conflux)` in step 7 guarantees that your custom error handler, cooldown store, dynamic prefix resolver, additional secrets, and lifecycle hooks are active before any event listener or `client.login()` executes.
:::

## Config Discovery, Bundling, and Caching

`findConfigPath(root)` searches for configuration files in fixed priority order:

1. `conflux.config.ts`
2. `conflux.config.mts`
3. `conflux.config.cts`
4. `conflux.config.js`
5. `conflux.config.mjs`
6. `conflux.config.cjs`

If no file is found, `resolveConfluxConfig({}, root)` returns the default configuration (`entry: "src/index.ts"`, `commandsDir: "src/commands"`, `eventsDir: "src/events"`, `outDir: "dist"`, `prefix: ["!"]`, `mentionPrefix: false`, `caseSensitive: false`, `owners: []`).

How `importConfigModule()` loads the discovered file depends on its extension:

- **JavaScript configs (`.js`, `.mjs`, `.cjs`)**: Imported directly with a unique query string (`?t=<timestamp>-<rand>`) to bust Node's ESM module cache across dev reloads.
- **TypeScript configs (`.ts`, `.mts`, `.cts`)**: Bundled on the fly via `tsdown` into `<root>/.conflux/.config-cache/conflux-config-<stamp>.mjs` (`format: "esm"`, `platform: "node"`, `minify: false`, `sourcemap: false`, `logLevel: "silent"`), imported via `pathToFileURL`, and deleted immediately inside a `finally` block.
- **Factory exports**: If the default export is a function (sync or async), `loadConfluxConfig()` invokes it and normalizes the returned object with `resolveConfluxConfig()`.

## Build vs. Dev vs. Start Lifecycles

### `conflux build`

1. Resolves `conflux.config.*` and collects all entrypoints: `config.entry`, all loadable modules in `config.eventsDir`, and all loadable command/middleware modules in `config.commandsDir`. Files matching `*.d.ts`, `*.test.*`, `*.spec.*`, or prefixed with `_` are excluded.
2. Runs `tsdown` (`format: "esm"`, `platform: "node"`, `minify: true` by default, `clean: true`, `fixedExtension: false`) into `outDir` (default `dist/`).
3. Unless `validate: false`, imports the compiled `commandsDir` and `eventsDir` in parallel to catch broken exports, duplicate triggers, unknown Fluxer event folders, or invalid middleware definitions at build time.
4. Writes `dist/conflux.manifest.json` (`version: 2`) recording relative paths to the compiled entry, commands directory, events directory, and entry list.

### `conflux dev`

`runProjectDevWatch()` supervises a compiled child process without depending on a specific package manager:

1. Builds the project into `<root>/.conflux/` with `minify: false` and `sourcemap: true`.
2. Generates `<root>/.conflux/dev.mjs`, a tiny bootstrap script that calls `runConflux()` with the compiled `.conflux/` paths.
3. Spawns `process.execPath` directly (`spawn(process.execPath, [runnerPath], { env: { ...process.env, NODE_ENV: "development" } })`).
4. Watches `dirname(config.entry)`, `config.eventsDir`, `config.commandsDir`, the active `conflux.config.*` file, and `.env`, `.env.local`, `.env.development`, `.env.development.local` (ignoring `node_modules`, `.git`, `.conflux`, `dist`, `.turbo`, `.d.ts`, `.test.`, `.spec.`).
5. Debounces rapid edits (`200ms`) and queues overlapping rebuilds so concurrent saves never race.
6. Before spawning the new child, sends `SIGTERM` to the previous child and waits up to `3000ms` for graceful exit before falling back to `SIGKILL`.

### `conflux start`

`runStartCommand()` uses a three-tier resolution order with `production: true`:

1. **Manifest fast path**: Reads `<outDir>/conflux.manifest.json`. If valid and the manifest `entry` exists, boots directly from manifest paths.
2. **Compiled fallback**: If no manifest exists, calls `resolveBuiltConfig(config)` to locate compiled JS output in `outDir`.
3. **Source fallback**: If neither exists, passes the raw configured paths to `runConflux({ production: true })`.

## Message Dispatch Pipeline

`registerConfluxCommands()` attaches a single `messageCreate` listener to `client` that delegates to `dispatchPrefixCommand()`. Any unexpected rejection is routed to `conflux.reportError(error, { scope: "command" })`.

```mermaid
flowchart TD
    A["messageCreate event"] --> B{"message.author.bot?"}
    B -- Yes --> Z["Return"]
    B -- No --> C["conflux.resolvePrefixes(message)"]
    C --> D["matchPrefix: longest-first + optional mentionPrefix"]
    D -- No match --> Z
    D -- Matched --> E["tokenizeArgs(rest) -> trigger + rawArgs"]
    E --> F{"registry.byTrigger.get(triggerKey)"}
    F -- Not found --> Z
    F -- Found --> G["Subcommand lookup in command.subcommands"]
    G --> H{"effectiveRun exists?"}
    H -- No --> Z
    H -- Yes --> I["Guards: guildOnly, dmOnly, ownerOnly, guilds, checkCommandPermissions"]
    I -- Denied --> I1["conflux.notifyCommandDenied(ctx)"] --> Z
    I -- Allowed --> J{"Cooldown configured?"}
    J -- Active --> J1["conflux.notifyCooldown(ctx)"] --> Z
    J -- Ready --> J2["conflux.cooldowns.set(key, duration)"]
    J -- None --> K["parseCommandArgs(rawArgs, effectiveArgsSchema)"]
    J2 --> K
    K -- Invalid --> K1["conflux.notifyArgError(ctx)"] --> Z
    K -- Valid --> L["Create CommandContext (state, set/get, stop)"]
    L --> M["Run command.middleware[i].beforeExecute(ctx) in order"]
    M -- "returns false or ctx.stopped" --> Q
    M -- "throws" --> M1["reportError(scope: middleware-before)"] --> Q
    M -- All passed --> N["await effectiveRun(ctx)"]
    N -- "throws" --> N1["reportError(scope: command)"] --> Q
    N -- Succeeded --> O{"effectiveAfter and !ctx.stopped?"}
    O -- Yes --> P["await effectiveAfter(ctx) (errors -> command-after)"]
    O -- No --> Q
    P --> Q["finally: run startedMiddleware.afterExecute(ctx) in reverse"]
```

Key architectural invariants of this pipeline:

- **Guards and cooldowns run before argument parsing and middleware.** A denied or rate-limited invocation never triggers argument parsing errors or runs middleware.
- **Middleware `afterExecute` runs in LIFO (reverse) order inside `finally`.** Only middleware entries whose `beforeExecute` completed without returning `false`, calling `ctx.stop()`, or throwing (or middleware that omit `beforeExecute`) are pushed onto `startedMiddleware` and receive `afterExecute`.
- **Command `after` is skipped if `run` throws or calls `ctx.stop()`.** Middleware `afterExecute` still runs in `finally` so timers, database transactions, or locks acquired in `beforeExecute` are always cleaned up.

## Event Pipeline Controller

Each `Conflux` instance owns a private `EventPipelineController` (replacing the v1 global `eventsHalted` singleton). This ensures halting events on one instance never affects another instance in the same process.

When `loadEventHandlerRegistry(eventsDir)` scans `src/events/<eventName>/`:

1. Each directory name is validated against `Events` from `@fluxerjs/core`. Directories starting with `_` are ignored.
2. Loadable files inside each event directory are imported in parallel via `Promise.all`.
3. Handlers for each event are sorted deterministically by `priority` ascending (default `0`), breaking ties by `filePath.localeCompare()`.

At runtime, `registerConfluxEventHandlers()` registers one `client.on(eventName, ...)` listener per event name:

- If `conflux.isEventsHalted()` is `true`, the emission returns immediately.
- Handlers run sequentially in sorted order with a shared per-emission `EventHandlerContext` (`{ client, conflux, stopPropagation, haltEvents }`).
- `once: true` handlers are tracked in a `WeakSet<LoadedEventHandler>` so they execute at most once per registration.
- Calling `ctx.stopPropagation()` breaks out of the loop for the **current emission only**; future emissions still run normally.
- Calling `ctx.haltEvents()` (or `conflux.haltEvents()`) halts all Conflux-managed event handlers on that `Conflux` instance until `conflux.resumeEvents()` is called.
- An exception thrown by one handler is caught and forwarded to `conflux.reportError(error, { scope: "event", eventName })`; remaining handlers in the batch still execute unless propagation was stopped.

## Graceful Shutdown (`SIGINT` / `SIGTERM`)

When `runConflux()` runs with default `handleSignals: true`, receiving `SIGINT` or `SIGTERM` calls `conflux.stop()` and exits with code `0` once cleanup finishes.

`conflux.stop()` is idempotent (guarded by an internal `stopping` flag) and executes four steps:

1. Calls `this.haltEvents()` so no new event handler batches start during teardown.
2. Iterates through every hook registered via `conflux.onShutdown(hook)` in registration order, awaiting each hook.
3. Isolates hook errors: if an `onShutdown` hook throws, the error is passed to `conflux.reportError(error, { scope: "lifecycle" })` and remaining hooks still run.
4. Calls `client.destroy()` (if present on the client) to cleanly close the gateway connection.

```ts
// src/index.ts
import { Client } from "@fluxerjs/core";
import type { ConfluxConfigure } from "@confluxjs/conflux";
import { pool } from "./db.js";

export const client = new Client();

export const configure: ConfluxConfigure = (conflux) => {
  conflux.onShutdown(async () => {
    await pool.end();
  });
};
```

## Embedding `Conflux` Programmatically (Without the CLI)

You do not need the `conflux` CLI to run a bot inside an existing Node.js application (such as an HTTP API server, worker cluster, or custom orchestrator).

### Option 1: Managed boot with `runConflux()`

Pass `handleSignals: false` when your host application manages `SIGINT`/`SIGTERM` itself:

```ts
import { runConflux } from "@confluxjs/conflux";

const conflux = await runConflux({
  root: process.cwd(),
  entry: "./dist/index.js",
  commandsDir: "./dist/commands",
  eventsDir: "./dist/events",
  production: true,
  handleSignals: false,
});

// Wire into your host application's shutdown lifecycle
process.once("SIGTERM", async () => {
  await conflux.stop();
  await httpServer.close();
  process.exit(0);
});
```

### Option 2: Full manual composition

For complete control over config, client instantiation, and module registries, compose the subpath primitives directly:

```ts
import { Client } from "@fluxerjs/core";
import { createConflux } from "@confluxjs/conflux";
import { resolveConfluxConfig } from "@confluxjs/conflux/config";
import { loadCommandRegistry, registerConfluxCommands } from "@confluxjs/conflux/commands";
import { registerConfluxEventHandlers } from "@confluxjs/conflux/events";

const config = resolveConfluxConfig(
  {
    prefix: ["!", "?"],
    mentionPrefix: true,
    owners: ["123456789012345678"],
  },
  process.cwd(),
);

const client = new Client();
const conflux = createConflux({ root: config.root, config });
const token = process.env.FLUXER_BOT_TOKEN!;

conflux.registerSecret(token);
conflux.client = client;

const commands = await loadCommandRegistry(config.commandsDir, {
  caseSensitive: config.caseSensitive,
});
conflux.commands = commands;

registerConfluxCommands(client, conflux, commands);
registerConfluxEventHandlers(client, conflux, new Map());

await client.login(token);
```
