---
title: Overview
description: What Conflux.js v2 is, its design philosophy, mental model, and guided learning path
---

# Conflux.js v2 Overview

Conflux.js is a TypeScript-first meta-framework for building [`@fluxerjs/core`](https://fluxer.js.org/) bots. It combines file-based conventions for commands, middleware, and events with a fast Rolldown-powered (`tsdown`) build pipeline, a deterministic build manifest, and a hardened runtime.

Rather than wiring up recursive directory loaders, manual argument parsers, ad-hoc cooldown maps, and fragile watcher scripts in every bot repository, Conflux provides a cohesive structure from local development through production deployment.

## Design philosophy

Conflux v2 is built around five core principles:

1. **Convention over boilerplate** — Commands, scoped middleware, and Fluxer event handlers are discovered automatically from `src/commands` and `src/events`. Grouping folders such as `[utility]` organize your codebase without changing command names.
2. **Type safety by default** — `defineConfig()`, `defineCommand()`, `defineMiddleware()`, and `defineEvent()` infer argument types, event payloads, and configuration options without manual type annotations or code generation.
3. **Deterministic production builds** — `conflux build` bundles your entry module, commands, middleware, and events with `tsdown` (powered by Rolldown), validates the compiled output, and writes `conflux.manifest.json` so `conflux start` boots deterministically with zero runtime TypeScript compilation.
4. **Zero-overhead hot paths** — Middleware chains are precomputed once at startup for `O(1)` dispatch lookup, prefixes are sorted longest-first, and command/event modules are loaded concurrently with `Promise.all`.
5. **Security by default** — Registered tokens are automatically scrubbed from error logs via `redactSecrets()`, `.env.local` follows standard precedence, `create-conflux` writes `.env` with `0600` permissions, and `tokenizeArgs()` enforces strict input length and token count bounds.

## Mental model

Every Conflux v2 application flows through three distinct layers: **Source Conventions**, **Build & Manifest**, and **Runtime Execution**.

```mermaid
flowchart LR
  subgraph S["1. Source Conventions"]
    CFG["conflux.config.ts"]
    ENV[".env / .env.local"]
    ENT["src/index.ts\n(client + configure)"]
    CMD["src/commands/**\n(commands + middleware)"]
    EVT["src/events/<event>/**\n(typed handlers)"]
  end

  subgraph B["2. Build & Manifest (tsdown / Rolldown)"]
    BND["Bundle ESM modules\ninto dist/"]
    VAL["Post-build module\nvalidation"]
    MAN["conflux.manifest.json"]
    BND --> VAL --> MAN
  end

  subgraph R["3. Runtime (runConflux)"]
    LOAD["Load config, env,\nentry & registries"]
    HOOK["Run configure(conflux)\nlifecycle hooks"]
    DISP["Dispatch messages &\nFluxer events"]
    STOP["Graceful shutdown\n(SIGINT / SIGTERM)"]
    LOAD --> HOOK --> DISP --> STOP
  end

  S --> B --> R
```

### 1. Source conventions

You author your bot in plain TypeScript:

- **`conflux.config.ts`** declares prefixes, mention-prefix behavior, owners, default cooldowns, paths, `.env` rules, and optional `tsdown` overrides.
- **`src/index.ts`** exports your `@fluxerjs/core` `client` and an optional `configure(conflux)` hook for dynamic prefixes, custom cooldown stores, error handlers, UX feedback callbacks, and shutdown hooks.
- **`src/commands/`** holds command modules (`defineCommand`) and scoped middleware (`defineMiddleware`). Subdirectories wrapped in brackets (for example `src/commands/[moderation]/ban.ts`) act as organizational groups with optional directory-level middleware.
- **`src/events/<eventName>/`** holds one or more typed handlers (`defineEvent`) for each Fluxer `ClientEvents` key, ordered by `priority` and filename.

### 2. Build & manifest

When you run `conflux build` (or `conflux check`), Conflux:

1. Compiles and evaluates `conflux.config.ts` in an isolated cache directory (`.conflux/.config-cache`).
2. Discovers all loadable command, middleware, and event modules (automatically skipping `*.d.ts`, `*.test.*`, `*.spec.*`, and `_`-prefixed helper files).
3. Bundles every entrypoint into `dist/` as ESM using `tsdown` (`rolldown`).
4. Loads the compiled command and event registries to verify exports and schemas before declaring the build successful.
5. Emits `dist/conflux.manifest.json` recording the compiled entry, directory paths, and module list.

### 3. Runtime

When `conflux start` (or `conflux dev`) boots your bot via `runConflux()`:

1. Loads configuration and merges `.env` files into `process.env` without overwriting shell environment variables.
2. Resolves the bot token and registers it with `conflux.registerSecret()` for automatic log redaction.
3. Imports your entry module, instantiates `Conflux`, and invokes `configure(conflux)`.
4. Loads commands (with precomputed middleware chains) and event handlers in parallel via `Promise.all`.
5. Registers event and message listeners on the Fluxer `Client`, attaches `SIGINT`/`SIGTERM` graceful shutdown handlers, and calls `client.login(token)`.

## Feature matrix

| Area                       | Capabilities in Conflux v2.0.0                                                                                                                                                                                                                                                                            |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Command Engine**         | `defineCommand()`, declarative `args` (`string`, `number`, `integer`, `boolean`, `choice`, `rest`), quoted-string tokenization, nested `subcommands`, per-command/subcommand `aliases`, `cooldown`, and access guards (`guildOnly`, `dmOnly`, `ownerOnly`, `guilds`, `userPermissions`, `botPermissions`) |
| **Middleware**             | `defineMiddleware()` with optional `beforeExecute` and `afterExecute`, global / directory / command scoping, precomputed chains, per-invocation `ctx.state` (`get`/`set`), and clean short-circuiting (`ctx.stop()` or `return false`)                                                                    |
| **Event Engine**           | `defineEvent()` with full `ClientEvents` type inference, `once`, numeric `priority`, per-dispatch `ctx.stopPropagation()`, and instance-scoped `haltEvents()` / `resumeEvents()`                                                                                                                          |
| **Configuration & Env**    | `defineConfig()` supporting `.ts`/`.mts`/`.cts`/`.js`/`.mjs`/`.cjs`, async/factory configs, standard `.env.local` precedence, dynamic per-message `setPrefix(message)`, and `tsdown` customization                                                                                                        |
| **CLI & Build**            | `conflux dev` (package-manager agnostic, watches `.env`, graceful child restarts), `conflux check` (offline CI validator), `conflux build` (Rolldown + manifest), `conflux start`, and `conflux info`                                                                                                     |
| **Security & Reliability** | Automatic `redactSecrets()` in error logs, crash-proof `invokeConfluxErrorHandler()`, bounded `MemoryCooldownStore` and `tokenizeArgs()`, `0600` `.env` scaffolding, and zero known dependency vulnerabilities                                                                                            |

## Requirements

- **Node.js**: `>= 20.0.0`
- **Peer dependency**: `@fluxerjs/core` `^3.0.0`
- **Package manager**: `pnpm`, `npm`, `yarn`, or `bun`

## Guided learning path

Follow the guides in order if you are new to Conflux, or jump straight to the topic you need:

### Getting started

- [Getting started](/guides/getting-started) — Scaffold a new bot with `create-conflux`, tour every generated file, and write your first typed command and event.
- [Manual installation](/guides/manual-installation) — Add Conflux v2 to an existing Node.js or TypeScript repository step by step.
- [Migrating to v2](/guides/migration-v2) — Upgrade from Conflux `0.x` to `2.0.0` with before/after diffs for every breaking change.

### Core concepts

- [Configuration](/guides/configuration) — Every `ConfluxUserConfig` option, `.env` precedence and escaping rules, dynamic prefixes, and `tsdown` customization.
- [Commands](/guides/commands) — `defineCommand()`, typed argument schemas, subcommands, cooldowns, and access guards.
- [Events](/guides/events) — `defineEvent()`, directory conventions, execution priority, and propagation control.
- [Middleware](/guides/middleware) — `defineMiddleware()`, scoping hierarchy, `ctx.state`, and short-circuiting.

### Architecture & production

- [Architecture](/guides/architecture) — Internal boot sequence, build vs. dev lifecycles, dispatch pipeline, and programmatic `Conflux` usage.
- [Performance](/guides/performance) — Cold-start optimization, hot-path dispatch tuning, bounded cooldown stores, and Rolldown bundling.
- [Error handling](/guides/error-handling) — `ConfluxErrorScope`, custom `setErrorHandler`, secret redaction, and user-facing feedback hooks.
- [Testing](/guides/testing) — Unit and integration testing with Vitest and offline CI checks with `conflux check`.
- [Security & Production](/guides/security) — Token hygiene, permission safety, Docker/systemd deployment recipes, and supply-chain hardening.

### Operations & reference

- [CLI Reference](/guides/cli) — Complete reference for `dev`, `check`, `build`, `start`, `info`, and all CLI flags.
- [API Reference](/api/) — Auto-generated TypeDoc reference for all exports and subpaths.
