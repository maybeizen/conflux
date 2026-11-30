---
title: Getting started
description: Scaffold a Conflux v2 bot with create-conflux, tour every generated file, and build your first command and event
---

# Getting started

This guide walks you from zero to a running Conflux v2 bot: scaffolding a project with `@confluxjs/create-conflux`, understanding every generated file, running the development and production workflows, writing your first typed command and event, and wiring lifecycle hooks in `configure(conflux)`.

## Prerequisites

Before you begin, make sure you have:

- **Node.js `>= 20`** (`node -v`)
- A **Fluxer bot token** from the Fluxer Developer Portal
- Any Node package manager (`pnpm`, `npm`, `yarn`, or `bun`)

## 1. Scaffold a new project

### Interactive mode

Run the scaffolder using your preferred package manager:

<PackageManagerSwitcher
  defaultManager="pnpm"
  npm="npm create @confluxjs/create-conflux@latest"
  pnpm="pnpm create @confluxjs/create-conflux"
  yarn="yarn create @confluxjs/create-conflux"
  bun="bunx @confluxjs/create-conflux"
/>

The interactive wizard will prompt you for:

1. Project directory / package name
2. Package manager (`pnpm`, `npm`, `yarn`, or `bun`)
3. Optional Fluxer bot token (written directly to `.env` with `0600` file permissions and stripped of accidental CR/LF characters)
4. Whether to initialize a Git repository
5. Whether to install dependencies immediately

### Non-interactive mode (CI & scripts)

For automated setups or quick scaffolding with defaults, pass a directory name and `--yes` (`-y`):

```bash
pnpm create @confluxjs/create-conflux my-bot --yes --pm pnpm --no-git
```

| Flag                         | Description                                             |
| ---------------------------- | ------------------------------------------------------- |
| `[dir-or-name]`              | Target project directory (for example `my-bot`)         |
| `-y`, `--yes`                | Skip all interactive prompts and accept defaults        |
| `--pm <manager>`             | Force package manager (`pnpm`, `npm`, `yarn`, or `bun`) |
| `--git` / `--no-git`         | Initialize or skip `git init`                           |
| `--install` / `--no-install` | Install or skip dependency installation                 |
| `-v`, `--version`            | Print the `create-conflux` version and exit             |
| `-h`, `--help`               | Print CLI usage help and exit                           |

## 2. Walkthrough of generated files

A newly scaffolded project has the following structure:

```text
my-bot/
├── .env                  # Local secrets (mode 0600, gitignored)
├── .env.example          # Committed template documenting required env vars
├── .gitignore            # Ignores node_modules, dist, .conflux, .env
├── conflux.config.ts     # Conflux v2 framework configuration
├── package.json          # ESM package with Conflux CLI scripts
├── tsconfig.json         # Strict TypeScript config (bundler resolution, noEmit)
└── src/
    ├── index.ts          # Fluxer Client entry point (+ optional configure hook)
    ├── commands/
    │   ├── ping.ts       # Top-level command (!ping)
    │   └── [utility]/
    │       └── pong.ts   # Grouped command (!pong)
    └── events/
        └── ready/
            └── 01-log.ts # Typed "ready" event handler (once: true)
```

### `package.json`

Sets `"type": "module"`, installs `@confluxjs/conflux` and `@fluxerjs/core`, and wires the four primary CLI scripts:

```json
{
  "name": "my-conflux-bot",
  "private": true,
  "type": "module",
  "scripts": {
    "build": "conflux build",
    "check": "conflux check",
    "dev": "conflux dev",
    "start": "conflux start"
  },
  "dependencies": {
    "@confluxjs/conflux": "^2.0.0",
    "@fluxerjs/core": "^3.4.0"
  },
  "devDependencies": {
    "@types/node": "^24.0.0",
    "tsdown": "^0.23.7",
    "typescript": "^5.9.3"
  }
}
```

### `conflux.config.ts`

Enables `"!"` as the command prefix and allows mentioning the bot (`@Bot ping`) as an alternative prefix:

```ts
import { defineConfig } from "@confluxjs/conflux";

export default defineConfig({
  prefix: "!",
  mentionPrefix: true,
});
```

### `.env` and `.env.example`

`.env.example` documents `FLUXER_BOT_TOKEN=` for collaborators, while `.env` holds your real token locally and is listed in `.gitignore` alongside `node_modules`, `dist`, and `.conflux`.

If you skipped entering a token during scaffolding, add it to `.env` now:

```dotenv
FLUXER_BOT_TOKEN=your_fluxer_bot_token_here
```

::: warning Keep tokens out of Git
Never commit `.env` or `.env.local` to version control. In production, inject `FLUXER_BOT_TOKEN` through your hosting platform's secret manager.
:::

### `src/index.ts`

Exports the `@fluxerjs/core` `Client` instance that Conflux attaches commands and event listeners to:

```ts
import { Client } from "@fluxerjs/core";

const client = new Client();

export { client };
```

### `src/commands/ping.ts` and `src/commands/[utility]/pong.ts`

Starter commands using `defineCommand()`. Notice that `[utility]` uses square brackets to group related commands on disk without changing the command name (`!pong`):

```ts
import { defineCommand } from "@confluxjs/conflux";

export default defineCommand({
  name: "ping",
  description: "Check bot latency",
  cooldown: 3_000,
  async run(ctx) {
    await ctx.message.reply("Pong!");
  },
});
```

### `src/events/ready/01-log.ts`

A typed Fluxer `ready` event handler using `defineEvent()`. The parent folder name (`ready`) determines which `ClientEvents` event it listens to, and `{ once: true }` ensures it fires only on the initial connection:

```ts
import { defineEvent } from "@confluxjs/conflux";

export default defineEvent<"ready">(
  (ctx) => {
    console.log(`Logged in as ${ctx.client.user?.username ?? "unknown"}`);
  },
  { once: true },
);
```

## 3. Run the development, validation, and production workflow

### Development mode (`dev`)

Start the bot in watch mode:

<PackageManagerSwitcher
  defaultManager="pnpm"
  npm="cd my-bot\nnpm run dev"
  pnpm="cd my-bot\npnpm dev"
  yarn="cd my-bot\nyarn dev"
  bun="cd my-bot\nbun run dev"
/>

`conflux dev` bundles your config and source, loads `.env` / `.env.local`, launches the bot directly via `process.execPath`, and watches your source files, `conflux.config.*`, and `.env*` files. Whenever a file changes, Conflux gracefully stops the running child process (`SIGTERM`, escalating to `SIGKILL` only if needed) before starting the updated build.

### Offline validation (`check`)

Validate your configuration, token resolution, entry file, commands, middleware, and events without logging into Fluxer:

```bash
pnpm check
```

This is fast, offline, and ideal as a pre-commit or CI gate. Pass `--verbose` to inspect which `.env` files were loaded.

### Production build & start (`build` / `start`)

Compile your bot into `dist/` and emit `dist/conflux.manifest.json`, then boot from the compiled bundle:

```bash
pnpm build
pnpm start
```

`conflux start` sets `NODE_ENV=production`, reads `dist/conflux.manifest.json`, and boots your pre-bundled ESM files with zero TypeScript compilation overhead.

## 4. Write your first typed command

Create `src/commands/greet.ts`. With `defineCommand()`, every entry in `args` is parsed, validated, and inferred directly onto `ctx.args`:

```ts
import { defineCommand } from "@confluxjs/conflux";

export default defineCommand({
  name: "greet",
  aliases: ["hello", "hi"],
  description: "Greet someone with an optional custom message",
  guildOnly: true,
  cooldown: {
    duration: 5_000,
    scope: "user",
  },
  args: {
    name: {
      type: "string",
      required: true,
      description: "Person to greet",
    },
    loud: {
      type: "boolean",
      default: false,
      description: "Convert greeting to uppercase",
    },
    note: {
      type: "rest",
      required: false,
      description: "Optional trailing message",
    },
  },
  async run(ctx) {
    // ctx.args is inferred as:
    // { name: string; loud: boolean; note: string | undefined }
    const base = ctx.args.note
      ? `Hello, ${ctx.args.name}! ${ctx.args.note}`
      : `Hello, ${ctx.args.name}!`;

    const output = ctx.args.loud ? base.toUpperCase() : base;
    await ctx.message.reply(output);
  },
});
```

Save the file while `pnpm dev` is running. Conflux restarts automatically and registers `!greet` (along with `!hello` and `!hi`). Try sending:

- `!greet Alice true Welcome to the server`
- `!greet "Alice Smith" false`

## 5. Write your first typed event

Create a folder matching any Fluxer `ClientEvents` name under `src/events/`, for example `src/events/messageCreate/10-audit.ts`:

```ts
import { defineEvent } from "@confluxjs/conflux";

export default defineEvent<"messageCreate">(
  (ctx, message) => {
    if (message.author.bot) {
      return;
    }

    if (message.content === "!secret-stop") {
      // Halts remaining messageCreate handlers for this emission only
      ctx.stopPropagation();
      return;
    }

    console.log(`[${message.channelId}] ${message.author.username}: ${message.content}`);
  },
  {
    priority: 10,
  },
);
```

Handlers with higher `priority` run first; ties are broken deterministically by filename (`01-...` before `10-...`).

## 6. Add lifecycle and feedback hooks in `configure(conflux)`

Export an optional `configure` function from `src/index.ts` to customize how Conflux responds to cooldowns, denied guards, argument validation errors, dynamic prefixes, and shutdown signals:

```ts
import { Client } from "@fluxerjs/core";
import type { ConfluxConfigure } from "@confluxjs/conflux";

export const client = new Client();

export const configure: ConfluxConfigure = (conflux) => {
  // User-facing cooldown feedback
  conflux.onCooldown(async (ctx) => {
    const seconds = Math.ceil(ctx.remainingMs / 1000);
    await ctx.message.reply(
      `Command \`${ctx.commandName}\` is on cooldown. Try again in ${seconds}s.`,
    );
  });

  // User-facing argument validation feedback
  conflux.onArgError(async (ctx) => {
    await ctx.message.reply(
      `Invalid argument \`${ctx.argName}\` for \`${ctx.commandName}\`: ${ctx.error}`,
    );
  });

  // User-facing guard denial feedback (guildOnly, dmOnly, ownerOnly, permissions)
  conflux.onCommandDenied(async (ctx) => {
    await ctx.message.reply(`You cannot run \`${ctx.commandName}\` here (${ctx.reason}).`);
  });

  // Clean up database pools or timers on SIGINT / SIGTERM
  conflux.onShutdown(async () => {
    console.log("Flushing state before shutdown...");
  });
};
```

## Next steps

- [Configuration](/guides/configuration) — Explore every option in `conflux.config.ts`, `.env` precedence, and `tsdown` customization.
- [Commands](/guides/commands) — Learn subcommands, access guards, and custom cooldown stores.
- [Middleware](/guides/middleware) — Share authentication, logging, and per-invocation `ctx.state` across commands.
- [CLI Reference](/guides/cli) — Review every CLI command and flag.
