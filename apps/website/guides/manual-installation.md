---
title: Manual installation
description: Step-by-step setup to add Conflux v2 to an existing Node.js and TypeScript project
---

# Manual installation

Follow this guide when adding Conflux v2 to an existing Node.js or TypeScript repository instead of scaffolding a fresh project with `create-conflux`.

## Prerequisites

- **Node.js `>= 20.0.0`**
- An existing `package.json` (run `pnpm init` or `npm init -y` if you do not have one yet)
- A Fluxer bot token

## 1. Install dependencies

Install `@confluxjs/conflux` and its peer dependency `@fluxerjs/core`, along with `typescript` and `@types/node` for editor type checking:

<PackageManagerSwitcher
  defaultManager="pnpm"
  npm="npm install @confluxjs/conflux @fluxerjs/core\nnpm install -D typescript @types/node"
  pnpm="pnpm add @confluxjs/conflux @fluxerjs/core\npnpm add -D typescript @types/node"
  yarn="yarn add @confluxjs/conflux @fluxerjs/core\nyarn add -D typescript @types/node"
  bun="bun add @confluxjs/conflux @fluxerjs/core\nbun add -d typescript @types/node"
/>

::: tip Why no separate `tsc` build step?
Conflux bundles your entry file, commands, middleware, and event handlers with `tsdown` (Rolldown). You only need `typescript` for IDE diagnostics and `tsc --noEmit` type checking.
:::

## 2. Configure `package.json`

Set `"type": "module"` (recommended) and add the Conflux CLI scripts to your `package.json`:

```json
{
  "name": "my-fluxer-bot",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "conflux dev",
    "check": "conflux check",
    "build": "conflux build",
    "start": "conflux start",
    "info": "conflux info",
    "typecheck": "tsc --noEmit"
  }
}
```

## 3. Configure `tsconfig.json`

Create or update `tsconfig.json` at your project root so TypeScript matches Conflux's bundler module resolution and includes `conflux.config.ts`:

```json
{
  "$schema": "https://json.schemastore.org/tsconfig",
  "compilerOptions": {
    "strict": true,
    "skipLibCheck": true,
    "isolatedModules": true,
    "moduleResolution": "bundler",
    "target": "ES2022",
    "module": "ESNext",
    "verbatimModuleSyntax": true,
    "esModuleInterop": true,
    "resolveJsonModule": true,
    "types": ["node"],
    "allowJs": true,
    "noEmit": true,
    "rootDir": "."
  },
  "include": ["src", "conflux.config.ts"]
}
```

| Option                                    | Why it matters                                                                                     |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `"moduleResolution": "bundler"`           | Resolves `@confluxjs/conflux` subpath exports cleanly alongside `tsdown`.                          |
| `"isolatedModules": true`                 | Ensures every file can be transpiled independently by Rolldown without type-only runtime pitfalls. |
| `"verbatimModuleSyntax": true`            | Enforces `import type` for type-only imports so no stray empty imports reach the bundle.           |
| `"noEmit": true`                          | Keeps `tsc` focused on type checking while `conflux build` owns emitting `dist/`.                  |
| `"include": ["src", "conflux.config.ts"]` | Type-checks your configuration file alongside your bot source.                                     |

## 4. Create the directory layout

Conflux discovers commands, middleware, and events from conventional directories under `src/`:

```text
.
├── .env                    # Local secrets (gitignored)
├── .env.example            # Template for collaborators
├── .gitignore              # Ignore node_modules, dist, .conflux, .env*
├── conflux.config.ts       # Conflux configuration
├── package.json
├── tsconfig.json
└── src/
    ├── index.ts            # Exports `client` (and optional `configure`)
    ├── commands/
    │   ├── ping.ts         # Command: !ping
    │   ├── _helpers.ts     # Ignored by discovery (_ prefix)
    │   └── [admin]/        # Grouping folder (does not alter command names)
    │       └── stats.ts    # Command: !stats
    └── events/
        └── ready/
            └── 01-ready.ts # Event handler for ClientEvents["ready"]
```

Files matching `*.d.ts`, `*.test.*`, `*.spec.*`, or beginning with `_` (such as `_helpers.ts` or `_shared/` directories) are automatically ignored by module discovery.

## 5. Create `conflux.config.ts`

Create `conflux.config.ts` at the project root:

```ts
import { defineConfig } from "@confluxjs/conflux";

export default defineConfig({
  prefix: "!",
  mentionPrefix: true,
  outDir: "dist",
  entry: "src/index.ts",
  commandsDir: "src/commands",
  eventsDir: "src/events",
  env: "FLUXER_BOT_TOKEN",
});
```

All path options (`outDir`, `entry`, `commandsDir`, `eventsDir`) are optional and default to the values shown above. See [Configuration](/guides/configuration) for every available field.

## 6. Configure `.env` and `.gitignore`

Create `.env` in your project root:

```dotenv
FLUXER_BOT_TOKEN=your_fluxer_bot_token_here
```

Lock down file permissions on Unix systems so other local users cannot read your token:

```bash
chmod 600 .env
```

Ensure `.gitignore` excludes secrets, build artifacts, and Conflux's internal config cache:

```txt
node_modules
dist
.conflux
.env
.env.local
.env.*.local
```

::: warning Never commit secrets
Do not commit `.env` or `.env.local` to source control. Commit `.env.example` with empty placeholder values instead.
:::

## 7. Create the entry module (`src/index.ts`)

Your entry file must export a `@fluxerjs/core` `Client` instance as either a named `client` export or the default export. You may also export an optional `configure(conflux)` function:

```ts
import { Client } from "@fluxerjs/core";
import type { ConfluxConfigure } from "@confluxjs/conflux";

export const client = new Client();

export const configure: ConfluxConfigure = (conflux) => {
  conflux.onCooldown(async (ctx) => {
    const seconds = Math.ceil(ctx.remainingMs / 1000);
    await ctx.message.reply(`Slow down! Try again in ${seconds}s.`);
  });
};
```

Create at least one command (`src/commands/ping.ts`) and event (`src/events/ready/01-ready.ts`) to test discovery:

```ts
// src/commands/ping.ts
import { defineCommand } from "@confluxjs/conflux";

export default defineCommand({
  name: "ping",
  description: "Verify the bot is responsive",
  async run(ctx) {
    await ctx.message.reply("Pong!");
  },
});
```

```ts
// src/events/ready/01-ready.ts
import { defineEvent } from "@confluxjs/conflux";

export default defineEvent<"ready">(
  (ctx) => {
    console.log(`Ready as ${ctx.client.user?.username ?? "unknown"}`);
  },
  { once: true },
);
```

## 8. ESM vs. CommonJS notes

- **ESM is recommended**: Conflux builds your bot to ESM (`format: "esm"`) by default via `tsdown` and expects `"type": "module"` in `package.json`.
- **Dual-export package**: `@confluxjs/conflux` publishes both ESM (`import`) and CJS (`require`) entry points across all subpaths, so CommonJS projects can still import it programmatically.
- **CommonJS config files**: If your repository cannot use `"type": "module"`, you can name your config `conflux.config.ts` (bundled on the fly as ESM), `conflux.config.mjs`, or `conflux.config.cjs`.
- **Native addons and CJS-only dependencies**: If you use native modules (such as `better-sqlite3` or `sharp`), mark them as external in `conflux.config.ts` so `tsdown` leaves them to Node's runtime resolver:

```ts
export default defineConfig({
  tsdown: {
    external: ["better-sqlite3"],
  },
});
```

## 9. Verify with `conflux info` and `conflux check`

Before starting the bot, verify that Conflux resolves your paths, config, token, and modules cleanly.

### Inspect resolved configuration (`conflux info`)

```bash
pnpm info
```

`conflux info` prints the Conflux and Node.js versions, resolved project root, active config file path, entry file status, output directory, configured prefixes, and counts of discovered commands, middleware (global, directory, and command-scoped), and event handlers.

### Validate the entire project offline (`conflux check`)

```bash
pnpm check -- --verbose
```

`conflux check` runs three offline checks without connecting to Fluxer:

1. **Entry file**: Confirms `config.entry` exists on disk.
2. **Bot token**: Confirms a token resolves from `config.token`, `config.env`, or the default environment variables (`FLUXER_BOT_TOKEN`, `CONFLUX_BOT_TOKEN`, `BOT_TOKEN`).
3. **Build & module validation**: Bundles your bot into an isolated temporary directory (`.conflux/.check-tmp`), validates every compiled command, middleware, and event export, and cleans up the temporary directory automatically.

Once `conflux check` exits with code `0`, start your bot in watch mode:

<PackageManagerSwitcher
  defaultManager="pnpm"
  npm="npm run dev"
  pnpm="pnpm dev"
  yarn="yarn dev"
  bun="bun run dev"
/>

## Next steps

- [Configuration](/guides/configuration) — Deep dive into every `defineConfig()` option and `.env` rule.
- [Commands](/guides/commands) — Add typed argument schemas, subcommands, cooldowns, and guards.
- [CLI Reference](/guides/cli) — Explore flags for `dev`, `check`, `build`, `start`, and `info`.
