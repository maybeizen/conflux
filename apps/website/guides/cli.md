---
title: CLI Reference
description: Complete reference for Conflux v2 CLI commands, flags, conflux.manifest.json, hot-reloading dev mode, offline validation, and CI integration
---

# CLI Reference

The `conflux` binary is bundled with `@confluxjs/conflux` and manages development watching, production bundling, manifest-based startup, offline validation, and project diagnostics.

```bash
conflux <command> [options]
```

Running `conflux` with no subcommand defaults to `conflux dev`.

## Commands overview

| Command         | Purpose                                                                                                                                        |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `conflux dev`   | Bundle to `.conflux/` with source maps, watch source/config/`.env` files, and gracefully restart on change.                                    |
| `conflux build` | Production-bundle entry, commands, middleware, and events to `outDir`, validate modules, and emit `conflux.manifest.json`.                     |
| `conflux start` | Run the bot in production mode (`NODE_ENV=production`), booting deterministically from `conflux.manifest.json` when present.                   |
| `conflux check` | Offline validation of config, `.env`/token resolution, entry file, build output, commands, middleware, and events without logging into Fluxer. |
| `conflux info`  | Display Conflux and Node.js versions, resolved paths, prefixes, and discovered module counts.                                                  |
| `conflux run`   | Alias for `conflux dev`.                                                                                                                       |

## Options and flags

| Flag                  | Commands     | Description                                                                                                                                    |
| --------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `-r, --root <dir>`    | All commands | Project root directory (defaults to `process.cwd()`). Also accepts `--root=<dir>`.                                                             |
| `-o, --out-dir <dir>` | `build`      | Override the build output directory from `conflux.config.*` (defaults to `dist`). Also accepts `--out-dir=<dir>`.                              |
| `--no-minify`         | `build`      | Disable minification during `conflux build`. When `--no-minify` is set and `--no-sourcemap` is not passed, source maps are enabled by default. |
| `--minify`            | `build`      | Explicitly enable minification during `conflux build` (default: `true`).                                                                       |
| `--sourcemap`         | `build`      | Emit source maps alongside built ESM files during `conflux build`.                                                                             |
| `--no-sourcemap`      | `build`      | Explicitly disable source map emission during `conflux build`.                                                                                 |
| `--verbose`           | `check`      | Print additional diagnostics (including the list of loaded `.env` files).                                                                      |
| `-h, --help`          | Global       | Print CLI usage and exit with code `0`.                                                                                                        |
| `-v, --version`       | Global       | Print the Conflux CLI version (`2.0.0`) and exit with code `0`.                                                                                |

## Command details

### `conflux dev` (and `conflux run`)

```bash
conflux dev [--root <dir>]
conflux run [--root <dir>]
```

Starts the local development watcher powered by `tsdown` (Rolldown). `conflux dev` is package-manager-agnostic and spawns `process.execPath` directly, so it behaves identically under `pnpm`, `npm`, `yarn`, and `bun`.

#### How `conflux dev` hot-reloads

1. **Unminified build with source maps**: Bundles your entry file, commands, middleware, and event handlers into `.conflux/` with `minify: false` and `sourcemap: true`, then generates a lightweight `.conflux/dev.mjs` bootstrapper that calls `runConflux()`.
2. **Cache-busted TypeScript config reloading**: Whenever `conflux.config.ts` (or `.mts` / `.cts`) changes, Conflux bundles it on the fly into `.conflux/.config-cache/conflux-config-<timestamp>-<random>.mjs`, imports it with a unique cache-busting filename, and immediately deletes the temporary file. JavaScript configs (`.js` / `.mjs`) are re-imported with a `?t=<stamp>` query parameter.
3. **Watched paths**:
   - Source directories: `dirname(config.entry)`, `config.commandsDir`, and `config.eventsDir` (watched recursively).
   - Configuration file: the resolved `conflux.config.*` file in `projectRoot`.
   - Environment files: `.env`, `.env.local`, `.env.development`, and `.env.development.local`.
4. **Ignored paths**: Changes matching `node_modules`, `.git`, `.conflux`, `dist`, `.turbo`, `.d.ts`, `.test.`, or `.spec.` are ignored.
5. **Debounced and serialized rebuilds**: File changes are debounced by **200ms**. If a change arrives mid-build, Conflux queues a single follow-up rebuild instead of running overlapping builds.
6. **Graceful child shutdown**: Before starting the new child process (and when you press `Ctrl+C` / send `SIGTERM`), Conflux sends `SIGTERM` to the running bot process and waits up to **3,000ms** for it to run `conflux.stop()` and `onShutdown` hooks cleanly. If the child does not exit within 3 seconds, Conflux escalates to `SIGKILL`.
7. **Error recovery**: If a build fails or the bot crashes with a non-zero exit code, `conflux dev` stays alive and automatically retries on the next file save.

### `conflux build`

```bash
conflux build [--root <dir>] [--out-dir <dir>] [--no-minify] [--sourcemap]
```

Compiles your bot into production-ready ESM modules using `tsdown`:

- **Entry discovery**: Collects `config.entry`, all loadable files under `config.eventsDir`, and all loadable command and middleware files under `config.commandsDir`.
- **Bundling defaults**: `format: "esm"`, `platform: "node"`, `dts: false`, `exports: false`, `minify: true`, `sourcemap: false`, `clean: true`, `hash: false`. Any custom `tsdown` options in `conflux.config.ts` are merged cleanly while preserving Conflux-managed paths.
- **Post-build validation**: After bundling completes, Conflux loads the compiled command registry (`loadCommandRegistry`) and event handler registry (`loadEventHandlerRegistry`) in parallel to verify that every command, middleware, and event folder is valid before writing the manifest.
- **Manifest emission**: Writes `conflux.manifest.json` inside `outDir`.

Example output:

```text
[conflux build] Built 14 module(s) to /path/to/bot/dist in 184ms
```

### `conflux start`

```bash
conflux start [--root <dir>]
```

Runs the bot in production mode (`NODE_ENV=production`) with automatic `SIGINT` and `SIGTERM` graceful shutdown handlers. Startup resolution follows three steps:

1. **Manifest boot (preferred)**: Reads `<outDir>/conflux.manifest.json`. If `version === 2` and the manifest's `entry` file exists on disk, boots directly from the manifest's `entry`, `commandsDir`, and `eventsDir`.
2. **Built directory fallback**: If no manifest is present, checks whether compiled output already exists in `outDir` via `resolveBuiltConfig()`.
3. **Direct source fallback**: If no built output exists, runs directly from the configured source paths.

### `conflux check`

```bash
conflux check [--root <dir>] [--verbose]
```

Performs an offline health check of your project without connecting to the Fluxer gateway. It verifies:

1. **Entry file**: Confirms `config.entry` exists on disk.
2. **Bot token**: Loads `.env` files according to v2 precedence and verifies `resolveBotToken(config)` succeeds.
3. **Build and module validation**: Bundles the project into an isolated temporary directory (`.conflux/.check-tmp`), runs full command, trigger uniqueness, middleware, and event folder validation, and removes the temporary directory in `finally`.

Pass `--verbose` to print the exact `.env` files that were loaded. Exits with code `0` when all checks pass, or code `1` if any check fails.

Example output:

```text
Conflux Check
Loaded env files: .env, .env.local
  ✓ Entry file: /app/src/index.ts
  ✓ Bot token: Resolved
  ✓ Build & module validation: 14 module(s) validated in 162ms
```

### `conflux info`

```bash
conflux info [--root <dir>]
```

Prints a diagnostic summary of your environment, resolved configuration, and discovered modules:

```text
Conflux v2.0.0
  Node.js:        v22.14.0
  Project root:   /app
  Config file:    /app/conflux.config.ts
  Entry:          /app/src/index.ts ✓
  Output dir:     /app/dist
  Prefixes:       ! (+ @mention)
  Commands:       8 file(s)
  Middleware:     1 global, 2 dir, 1 command
  Event handlers: 4 file(s)
```

## `conflux.manifest.json` structure

Every successful `conflux build` writes `conflux.manifest.json` to the root of `outDir`:

```json
{
  "version": 2,
  "builtAt": "2026-04-01T12:00:00.000Z",
  "entry": "index.js",
  "commandsDir": "commands",
  "eventsDir": "events",
  "entries": [
    "index",
    "events/ready/01-log",
    "commands/+global-middleware",
    "commands/[utility]/ping",
    "commands/[utility]/roll"
  ]
}
```

| Field         | Type       | Description                                                                    |
| ------------- | ---------- | ------------------------------------------------------------------------------ |
| `version`     | `2`        | Manifest schema version checked by `readBuildManifest()`.                      |
| `builtAt`     | `string`   | ISO-8601 UTC timestamp of when the build finished.                             |
| `entry`       | `string`   | POSIX-normalized path to the compiled entry file relative to `outDir`.         |
| `commandsDir` | `string`   | POSIX-normalized path to the compiled commands directory relative to `outDir`. |
| `eventsDir`   | `string`   | POSIX-normalized path to the compiled events directory relative to `outDir`.   |
| `entries`     | `string[]` | List of all compiled module entry keys emitted into `outDir`.                  |

## CI and deployment integration

### GitHub Actions validation and build

Use `conflux check` in pull-request CI to catch broken configs, duplicate command triggers, unrecognized middleware filenames, invalid event folders, and bundle errors before merging. Supply a dummy token in CI if your real token is only stored in production secrets:

```yaml
name: CI

on:
  push:
    branches: [main]
  pull_request:

jobs:
  validate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: pnpm/action-setup@v4
        with:
          version: 10

      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: pnpm

      - run: pnpm install --frozen-lockfile

      - name: Type-check
        run: pnpm exec tsc --noEmit

      - name: Validate Conflux project
        env:
          FLUXER_TOKEN: ci-placeholder-token
        run: pnpm exec conflux check --verbose

      - name: Production build
        run: pnpm exec conflux build --sourcemap
```

### Multi-stage Dockerfile

Build once with `conflux build` and boot with `conflux start` in a minimal production container:

```dockerfile
FROM node:22-slim AS builder
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm exec conflux build

FROM node:22-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --prod --frozen-lockfile
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/conflux.config.* ./
CMD ["pnpm", "exec", "conflux", "start"]
```
