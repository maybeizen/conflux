---
title: Configuration
description: Complete reference for defineConfig(), ConfluxUserConfig fields, .env precedence and escaping, dynamic prefixes, and tsdown customization
---

# Configuration

Conflux v2 is configured through a `conflux.config.*` file at your project root and `.env` files loaded automatically at startup. Every option is optional and falls back to sensible defaults.

## Config file discovery

Conflux searches your project root (or the directory passed to `--root <dir>`) for the first matching filename in this exact order:

1. `conflux.config.ts`
2. `conflux.config.mts`
3. `conflux.config.cts`
4. `conflux.config.js`
5. `conflux.config.mjs`
6. `conflux.config.cjs`

If no config file is found, Conflux uses the built-in defaults.

TypeScript config files (`.ts`, `.mts`, `.cts`) are bundled on the fly with `tsdown` into `.conflux/.config-cache/` with a unique cache-busting filename so edits take effect immediately during `conflux dev`, and the temporary file is removed right after import. JavaScript config files are imported directly with a cache-busting query string.

## Using `defineConfig()`

Wrap your config object in `defineConfig()` for full TypeScript autocomplete and immediate runtime validation (`validateConfluxConfig`):

```ts
import { defineConfig } from "@confluxjs/conflux";

export default defineConfig({
  prefix: ["!", "?"],
  mentionPrefix: true,
  caseSensitive: false,
  owners: ["123456789012345678"],
  defaultCooldown: {
    duration: 2_000,
    scope: "user",
  },
  root: ".",
  outDir: "dist",
  entry: "src/index.ts",
  commandsDir: "src/commands",
  eventsDir: "src/events",
  env: "FLUXER_BOT_TOKEN",
  tsdown: {
    target: "node22",
  },
});
```

`defineConfig()` validates `prefix`, `owners`, and `defaultCooldown.duration` eagerly and throws a descriptive error if any value has an invalid type (for example, a negative or non-finite cooldown duration).

## Complete `ConfluxUserConfig` reference

| Field             | Type                   | Default          | Description                                                                                                         |
| ----------------- | ---------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------- |
| `prefix`          | `string \| string[]`   | `["!"]`          | Static command prefix or list of prefixes. Empty strings are ignored; prefixes are matched longest-first.           |
| `mentionPrefix`   | `boolean`              | `false`          | Allow mentioning the bot (`@Bot <command>`) as a command prefix.                                                    |
| `caseSensitive`   | `boolean`              | `false`          | When `false`, command names and aliases match case-insensitively.                                                   |
| `owners`          | `string[]`             | `[]`             | Array of user IDs allowed to invoke commands with `ownerOnly: true`.                                                |
| `defaultCooldown` | `CooldownConfig`       | `undefined`      | Global fallback cooldown `{ duration: number; scope?: CooldownScope }` for commands that do not specify `cooldown`. |
| `root`            | `string`               | `process.cwd()`  | Project root directory. Relative paths are resolved against the CLI root (`--root` or `process.cwd()`).             |
| `outDir`          | `string`               | `"dist"`         | Output directory for `conflux build` bundles and `conflux.manifest.json` (resolved relative to `root`).             |
| `entry`           | `string`               | `"src/index.ts"` | Bot entry module exporting `client` and optional `configure` (resolved relative to `root`).                         |
| `commandsDir`     | `string`               | `"src/commands"` | Directory containing command and middleware files (resolved relative to `root`).                                    |
| `eventsDir`       | `string`               | `"src/events"`   | Directory containing Fluxer event subdirectories (resolved relative to `root`).                                     |
| `token`           | `string`               | `undefined`      | Explicit bot token string. Prefer `env` or `.env` files so secrets are never hardcoded.                             |
| `env`             | `string`               | `undefined`      | Specific environment variable name containing the bot token (throws if unset).                                      |
| `envFiles`        | `string[]`             | Standard order   | Custom list of `.env` file paths relative to `root`, ordered lowest-to-highest precedence.                          |
| `tsdown`          | `ConfluxTsdownOptions` | `undefined`      | Additional `tsdown` bundler options forwarded to `conflux build`.                                                   |

### Command matching options

- **`prefix`**: Accepts a single string (`"!"`) or an array (`["!", "!!", "?"]`). Conflux filters out empty strings and sorts prefixes longest-first at dispatch time so `"!!"` matches before `"!"`.
- **`mentionPrefix`**: When `true`, messages beginning with `<@botId>` or `<@!botId>` are recognized as valid prefixes alongside static or dynamic prefixes.
- **`caseSensitive`**: Defaults to `false`, normalizing command names and aliases to lowercase. Set to `true` only if you intentionally distinguish `!Ping` from `!ping`.

### Access & rate-limiting options

- **`owners`**: List of Fluxer user ID strings granted access to `ownerOnly: true` commands.
- **`defaultCooldown`**: Applies a baseline cooldown to every command that does not declare its own `cooldown` field:
  - `duration`: Cooldown duration in milliseconds (must be a non-negative finite number).
  - `scope`: `"user"` (default), `"channel"`, `"guild"`, or `"global"`.

### Path options

All path options (`outDir`, `entry`, `commandsDir`, `eventsDir`) are resolved relative to the resolved `root` using `path.resolve()`. At runtime, `conflux.config` exposes the fully normalized `ResolvedConfluxConfig` with absolute paths.

### Token & environment options

- **`token`**: Highest priority during token resolution. Avoid hardcoding literal tokens in source files; only use this when sourcing from a programmatic secret loader inside an async config factory.
- **`env`**: Names a specific environment variable (for example `"PROD_BOT_TOKEN"`). If set and the variable is missing or empty, Conflux throws an error immediately instead of falling back to other names.
- **`envFiles`**: Overrides the default `.env` file discovery list. Entries are relative to `root` and applied in order from **lowest to highest** precedence (later files override earlier files, while pre-existing shell `process.env` values always win).

## Environment variables (`.env`)

### Standard precedence

Unless `envFiles` is customized, Conflux loads `.env` files automatically using `NODE_ENV` (defaulting to `"development"`, or `"production"` under `conflux start`). Higher-priority sources win:

| Priority    | Source                       | Typical use                                                              |
| ----------- | ---------------------------- | ------------------------------------------------------------------------ |
| 1 (Highest) | Existing shell `process.env` | CI secrets, Docker/Kubernetes env vars, host secret managers             |
| 2           | `.env.<NODE_ENV>.local`      | Machine-specific overrides for a specific mode (gitignored)              |
| 3           | `.env.local`                 | Local developer overrides across all modes (gitignored)                  |
| 4           | `.env.<NODE_ENV>`            | Committed non-secret defaults for `development`, `test`, or `production` |
| 5 (Lowest)  | `.env`                       | Base project defaults                                                    |

Pre-existing shell environment variables are captured before any `.env` file is read and are never overwritten by `.env` files.

### Token resolution order

```mermaid
flowchart TD
  A["resolveBotToken(config)"] --> B{"config.token set?"}
  B -- Yes --> R1["Use config.token"]
  B -- No --> C{"config.env set?"}
  C -- Yes --> D{"process.env[config.env] set?"}
  D -- Yes --> R2["Use process.env[config.env]"]
  D -- No --> E1["Throw missing env var error"]
  C -- No --> F["Check candidates in order:\n1. FLUXER_BOT_TOKEN\n2. CONFLUX_BOT_TOKEN\n3. BOT_TOKEN"]
  F --> G{"Any candidate set?"}
  G -- Yes --> R3["Use first non-empty candidate"]
  G -- No --> E2["Throw no bot token found error"]
```

### Parsing and escaping rules

Conflux includes a built-in `.env` parser (`parseEnvContent`) with deterministic syntax rules:

- **Blank lines and comments**: Empty lines and lines starting with `#` are ignored.
- **`export` prefix**: Leading `export ` (for example `export FLUXER_BOT_TOKEN=abc`) is stripped automatically.
- **Valid keys**: Keys must match `/^[A-Za-z_][A-Za-z0-9_]*$/`; malformed lines are skipped safely.
- **Unquoted values**: Trimmed of surrounding whitespace. Inline `#` comments are stripped only when `#` is preceded by whitespace (so `API_URL=https://example.com#anchor` is preserved, while `PREFIX=! # default` yields `!`).
- **Double-quoted values (`"..."`)**: Supports standard escape sequences:
  - `\n` (newline), `\r` (carriage return), `\t` (tab)
  - `\"` (escaped double quote)
  - `\\` (literal backslash)
- **Single-quoted values (`'...'`)**: Treated as literal text with no escape processing.

```dotenv
# Comments and export prefix are supported
export FLUXER_BOT_TOKEN="your-token-here"
WELCOME_TEXT="Line 1\nLine 2\t\"quoted\""
LITERAL_PATTERN='C:\bots\conflux\n'
PUBLIC_PREFIX=! # inline comment stripped because of preceding space
```

## Dynamic per-message prefixes

For bots that store custom prefixes per guild or channel, override the static config prefix inside `configure(conflux)` in `src/index.ts` using `conflux.setPrefix()`:

```ts
import { Client } from "@fluxerjs/core";
import type { ConfluxConfigure } from "@confluxjs/conflux";

export const client = new Client();

const prefixCache = new Map<string, string>();

export const configure: ConfluxConfigure = (conflux) => {
  conflux.setPrefix(async (message) => {
    const guildId = message?.guildId;
    if (!guildId) {
      return conflux.config.prefix;
    }

    const cached = prefixCache.get(guildId);
    if (cached) {
      return cached;
    }

    const fromDb = (await fetchGuildPrefix(guildId)) ?? "!";
    prefixCache.set(guildId, fromDb);
    return fromDb;
  });
};
```

`PrefixResolver` has the signature `(message?: Message) => string | string[] | Promise<string | string[]>`. Because it runs on incoming messages, cache database lookups in memory or Redis to keep dispatch latency low (see [Performance](/guides/performance)).

## Async and factory config exports

In addition to exporting a plain object, `conflux.config.ts` can export a synchronous or asynchronous factory function that returns a `ConfluxUserConfig`:

```ts
import { defineConfig } from "@confluxjs/conflux";

export default async () => {
  const isProd = process.env.NODE_ENV === "production";

  return defineConfig({
    prefix: isProd ? "!" : ["dev!", "!"],
    mentionPrefix: true,
    owners: (process.env.BOT_OWNERS ?? "").split(",").filter(Boolean),
    tsdown: {
      sourcemap: !isProd,
    },
  });
};
```

## Customizing `tsdown` bundler options

`conflux build` uses `tsdown` (`^0.23.7`, powered by Rolldown) with the following defaults:

```ts
{
  format: "esm",
  platform: "node",
  dts: false,
  exports: false,
  sourcemap: options.sourcemap ?? options.minify === false,
  minify: options.minify !== false,
  clean: true,
  hash: false,
  fixedExtension: false,
}
```

You can override or extend these options through the `tsdown` field in `conflux.config.ts`. Its type is `ConfluxTsdownOptions`:

```ts
import type { InlineConfig } from "tsdown";

export type ConfluxTsdownOptions = Omit<
  InlineConfig,
  "config" | "configLoader" | "cwd" | "entry" | "filter" | "outDir" | "watch"
>;
```

### Reserved keys

Conflux strips and manages seven internal `tsdown` keys (`config`, `configLoader`, `cwd`, `entry`, `filter`, `outDir`, `watch`) so the build manifest and directory layout stay consistent. Configure `outDir`, `entry`, and `root` via top-level `ConfluxUserConfig` fields instead.

### Practical `tsdown` examples

```ts
import { defineConfig } from "@confluxjs/conflux";

export default defineConfig({
  tsdown: {
    // Target a specific Node.js runtime
    target: "node22",
    // Keep native addons or dynamic CJS packages external
    external: ["better-sqlite3", "sharp"],
    // Inject compile-time constants
    define: {
      __APP_VERSION__: JSON.stringify("2.0.0"),
    },
    // Always emit sourcemaps for production stack traces
    sourcemap: true,
  },
});
```

## Next steps

- [Commands](/guides/commands) — Configure per-command cooldowns, guards, and typed arguments.
- [Architecture](/guides/architecture) — See how `loadConfluxConfig()` and `runConflux()` fit into the full boot sequence.
- [Security & Production](/guides/security) — Best practices for managing tokens and secrets in production.
