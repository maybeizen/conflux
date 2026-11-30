---
title: Commands
description: File-based command discovery, defineCommand(), declarative argument schemas, subcommands, cooldowns, access guards, dynamic prefixes, and lifecycle hooks
---

# Commands

Conflux discovers prefix commands from your filesystem, validates triggers at startup, precomputes middleware chains, and dispatches incoming Fluxer messages through a typed pipeline of guards, cooldowns, argument parsing, middleware, and lifecycle hooks.

## File-based discovery

Place command modules anywhere under `commandsDir` (defaults to `src/commands/`). Conflux recursively walks the directory tree, loads modules in parallel with `Promise.all`, and sorts discovered paths deterministically.

### Category folders

Group related commands in nested directories—including bracketed category folders such as `[utility]` or `[moderation]`—without affecting command trigger names:

```text
src/commands/
├── +global-middleware.ts
├── [utility]/
│   ├── +middleware.ts
│   ├── _formatters.ts        # Ignored (starts with _)
│   ├── ping.ts               # Loaded as command
│   ├── ping.test.ts          # Ignored (*.test.*)
│   └── roll.ts               # Loaded as command
└── [moderation]/
    ├── +ban.middleware.ts    # Command-scoped middleware for "ban"
    ├── ban.ts
    └── warn.ts
```

::: tip
Directory names are purely organizational for commands (and define scope for directory-level `+middleware.ts` files). A command's trigger name always comes from its `name` property, not its filename.
:::

### Supported extensions and ignored files

Conflux loads files ending in `.ts`, `.js`, `.mts`, `.mjs`, or `.cjs` and automatically ignores:

- TypeScript declaration files: `*.d.ts`, `*.d.mts`, `*.d.cts`
- Test files: `*.test.*` and `*.spec.*`
- Underscore-prefixed helper files: `_*` (for example `_helpers.ts` or `_types.ts`)
- Middleware files prefixed with `+` (handled separately by the [middleware loader](/guides/middleware))

### Trigger uniqueness

At startup (and during `conflux build` / `conflux check`), Conflux validates that no two commands share the same `name` or `aliases` (checked case-insensitively) and that no trigger is empty. Duplicate triggers throw an error before the bot logs in.

## Authoring commands

### `defineCommand()` (recommended)

Use `defineCommand()` as your default export for full TypeScript inference on `ctx.args`, `subcommands`, guards, cooldowns, and hooks:

```ts
import { defineCommand } from "@confluxjs/conflux";

export default defineCommand({
  name: "roll",
  description: "Roll a die with N sides",
  usage: "roll [sides] [label...]",
  category: "utility",
  aliases: ["dice", "r"],
  cooldown: { duration: 3_000, scope: "user" },
  args: {
    sides: {
      type: "integer",
      description: "Number of sides on the die",
      min: 2,
      max: 1_000,
      default: 6,
    },
    label: {
      type: "rest",
      description: "Optional label for the roll",
      max: 80,
    },
  },
  async run(ctx) {
    // ctx.args is inferred as { sides: number; label: string | undefined }
    const result = Math.floor(Math.random() * ctx.args.sides) + 1;
    const suffix = ctx.args.label ? ` (${ctx.args.label})` : "";
    await ctx.message.reply(`Rolled **${result}** / ${ctx.args.sides}${suffix}`);
  },
  async after(ctx) {
    console.log(`[roll] ${ctx.message.author.id} rolled a d${ctx.args.sides}`);
  },
});
```

### Named exports (backwards-compatible)

Conflux v2 also supports named exports, which is helpful when migrating from v1 or organizing large handlers:

```ts
import type { CommandArgsSchema, CommandData, MessageCommand } from "@confluxjs/conflux";

export const data: CommandData = {
  name: "ping",
  description: "Check gateway latency",
  aliases: ["p"],
};

export const args: CommandArgsSchema = {
  verbose: { type: "boolean", default: false },
};

// Export either `run` or legacy `message`
export const run: MessageCommand<{ verbose: boolean }> = async (ctx) => {
  const details = ctx.args.verbose ? ` (prefix: ${ctx.prefix})` : "";
  await ctx.message.reply(`Pong!${details}`);
};

// Optional: export `after` directly or attach `run.after = async (ctx) => { ... }`
export const after = async (ctx: Parameters<MessageCommand>[0]) => {
  console.log(`Handled ${ctx.commandName}`);
};
```

Named-export modules can also export `subcommands` alongside `data` (and omit `run` if the command only dispatches subcommands).

### Command metadata fields

| Property          | Type                       | Description                                                   |
| ----------------- | -------------------------- | ------------------------------------------------------------- |
| `name`            | `string`                   | Required primary trigger name (must be non-empty and unique). |
| `description`     | `string`                   | Human-readable summary (useful for building help commands).   |
| `usage`           | `string`                   | Custom usage string for help output.                          |
| `category`        | `string`                   | Optional category label stored on `command.data`.             |
| `aliases`         | `string[]`                 | Alternative trigger names mapped to the same command.         |
| `hidden`          | `boolean`                  | Metadata flag for hiding internal commands from help menus.   |
| `guildOnly`       | `boolean`                  | Restrict execution to guild channels.                         |
| `dmOnly`          | `boolean`                  | Restrict execution to direct messages.                        |
| `ownerOnly`       | `boolean`                  | Restrict execution to user IDs listed in `config.owners`.     |
| `guilds`          | `string[]`                 | Allowlist of guild IDs where the command can run.             |
| `userPermissions` | `PermissionResolvable[]`   | Required permissions for the invoking guild member.           |
| `botPermissions`  | `PermissionResolvable[]`   | Required permissions for the bot member in the guild.         |
| `cooldown`        | `number \| CooldownConfig` | Rate limit duration in ms, or `{ duration, scope }`.          |

## Command context (`CommandContext`)

Every command `run`, `after`, and middleware hook receives a per-invocation `CommandContext<TArgs>`:

| Property / Method | Type                                 | Description                                                                                 |
| ----------------- | ------------------------------------ | ------------------------------------------------------------------------------------------- |
| `message`         | `Message`                            | The triggering `@fluxerjs/core` message.                                                    |
| `client`          | `Client`                             | The Fluxer `Client` instance.                                                               |
| `conflux`         | `Conflux`                            | The active `Conflux` runtime instance (`ctx.conflux.config`, `ctx.conflux.commands`, etc.). |
| `prefix`          | `string`                             | The exact prefix string (or mention) that matched the message.                              |
| `commandName`     | `string`                             | The trigger typed by the user, or `"<trigger> <subcommand>"` when a subcommand matched.     |
| `subcommandName`  | `string \| undefined`                | The canonical subcommand name if a subcommand was dispatched.                               |
| `rawArgs`         | `string[]`                           | Tokenized positional arguments excluding the command (and subcommand) token.                |
| `args`            | `TArgs`                              | Parsed, strongly typed argument object when `args` schema is declared (otherwise `{}`).     |
| `data`            | `CommandData`                        | Command metadata (`name`, `aliases`, `cooldown`, guards, etc.).                             |
| `state`           | `Map<string, unknown>`               | Per-invocation key-value map shared between middleware and handlers.                        |
| `set(key, value)` | `<T>(key: string, value: T) => void` | Stores a value in `ctx.state`.                                                              |
| `get(key)`        | `<T>(key: string) => T \| undefined` | Reads a typed value from `ctx.state`.                                                       |
| `stop()`          | `() => void`                         | Marks the invocation as stopped (halts middleware and skips `after`).                       |
| `stopped`         | `boolean`                            | Read-only flag indicating whether `ctx.stop()` has been called.                             |

## Declarative argument schemas

Declare positional arguments with the `args` object. Conflux parses `ctx.rawArgs` in property declaration order, validates every constraint, and infers exact TypeScript types for `ctx.args`.

### Argument types

| Type        | Parsed Type        | Behavior & Accepted Values                                                                                                   | Supported Constraints                                         |
| ----------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `"string"`  | `string`           | Single token (supports quoted strings).                                                                                      | `required`, `default`, `min` (min length), `max` (max length) |
| `"number"`  | `number`           | Finite floating-point number (`Number.isFinite`).                                                                            | `required`, `default`, `min`, `max`                           |
| `"integer"` | `number`           | Finite integer (`Number.isInteger`).                                                                                         | `required`, `default`, `min`, `max`                           |
| `"boolean"` | `boolean`          | Case-insensitive: `true`, `1`, `yes`, `y`, `on` -> `true`; `false`, `0`, `no`, `n`, `off` -> `false`.                        | `required`, `default`                                         |
| `"choice"`  | Union of `choices` | Case-insensitive match against `choices`; returns the canonical string from `choices`.                                       | `required`, `default`, `choices`                              |
| `"rest"`    | `string`           | Joins all remaining tokens from its index onward with `" "` and stops parsing further schema keys. Always place `rest` last. | `required`, `default`, `min` (min length), `max` (max length) |

::: tip Narrowing `choice` types with `as const`
Add `as const` to `choices` so TypeScript infers a strict string literal union instead of `string`:

```ts
export default defineCommand({
  name: "mode",
  args: {
    level: {
      type: "choice",
      choices: ["low", "medium", "high"] as const,
      default: "medium",
    },
  },
  async run(ctx) {
    // ctx.args.level is inferred as "low" | "medium" | "high"
    await ctx.message.reply(`Mode set to ${ctx.args.level}`);
  },
});
```

:::

### TypeScript inference rules (`InferArgs`)

For each argument in `args`:

- If `required: true` is set, the inferred type is non-nullable (for example `string`, `number`, `boolean`, or the `choices` union).
- If `default` is provided with a matching type, the inferred type is also non-nullable.
- Otherwise, the inferred type includes `| undefined`.

### Quoted tokenization and safety bounds

Before argument parsing, Conflux tokenizes the message content after the matched prefix using `tokenizeArgs()`:

- Supports both double quotes (`"hello world"`) and single quotes (`'hello world'`) to keep spaces inside a single token.
- Supports backslash escaping inside quotes (for example `"say \"hi\""` -> `say "hi"`).
- Enforces safety limits to prevent DoS from oversized payloads: input is truncated at **8,192 characters** and tokenization stops at **256 tokens**.

You can also import `tokenizeArgs` and `parseCommandArgs` directly from `@confluxjs/conflux` for testing or custom parsers.

## Subcommands

Define nested subcommands under `subcommands` to group related actions under a single parent command (for example `!tag create`, `!tag delete`, `!tag list`).

```ts
import { defineCommand } from "@confluxjs/conflux";

export default defineCommand({
  name: "tag",
  description: "Manage server tags",
  guildOnly: true,
  cooldown: { duration: 2_000, scope: "user" },
  subcommands: {
    create: {
      description: "Create a new tag",
      aliases: ["add", "new"],
      userPermissions: ["ManageMessages"],
      cooldown: { duration: 10_000, scope: "guild" },
      args: {
        name: { type: "string", required: true, min: 2, max: 32 },
        content: { type: "rest", required: true, max: 1_000 },
      },
      async run(ctx) {
        // ctx.subcommandName === "create"
        // ctx.commandName === "tag create"
        await ctx.message.reply(`Created tag \`${ctx.args.name}\`.`);
      },
    },
    delete: {
      description: "Delete an existing tag",
      aliases: ["rm", "del"],
      userPermissions: ["ManageMessages"],
      args: {
        name: { type: "string", required: true },
      },
      async run(ctx) {
        await ctx.message.reply(`Deleted tag \`${ctx.args.name}\`.`);
      },
    },
  },
  // Optional fallback when invoked as `!tag` or with an unknown subcommand
  async run(ctx) {
    await ctx.message.reply("Usage: `!tag <create|delete> ...`");
  },
});
```

### Per-subcommand inheritance and overrides

When the first token after the parent trigger matches a subcommand name or alias (respecting `config.caseSensitive`):

- **Consumed token**: The subcommand token is removed from `ctx.rawArgs`, `ctx.subcommandName` is set to the canonical subcommand key, and `ctx.commandName` becomes `"<trigger> <subcommandName>"`.
- **Replaced fields**: `args`, `run`, and `after` use the subcommand's definitions (they do not fall back to the parent's `args` or `after`).
- **Overridable guards and cooldown**: `userPermissions`, `botPermissions`, `guildOnly`, `dmOnly`, `ownerOnly`, and `cooldown` override the parent command's values when specified on the subcommand; otherwise they inherit from the parent.
- **Parent-only fields**: `guilds` is always evaluated from the parent command, and middleware is always resolved from the parent command's location and `name`.
- **Independent cooldown keys**: Subcommands track cooldowns under `${command.data.name}:${subcommandName}` so one subcommand's cooldown does not block another.
- **Fallback behavior**: If no subcommand matches and the parent defines `run`, the parent's `run` executes with the full `rawArgs`. If the parent omits `run`, the message is silently ignored.

## Cooldowns

Configure rate limiting per command, per subcommand, or globally via `defaultCooldown` in `conflux.config.ts`.

### Shorthand and scopes

```ts
// Number shorthand: 5 seconds, scoped to "user"
cooldown: 5_000

// Explicit scope
cooldown: {
  duration: 15_000,
  scope: "channel", // "user" | "channel" | "guild" | "global"
}
```

| Scope       | Key format (`buildCooldownKey`)         | Behavior                                                                    |
| ----------- | --------------------------------------- | --------------------------------------------------------------------------- |
| `"user"`    | `<commandKey>:u:<userId>`               | Independent cooldown per user (default).                                    |
| `"channel"` | `<commandKey>:c:<channelId>`            | Shared cooldown for everyone in the same channel.                           |
| `"guild"`   | `<commandKey>:g:<guildId ?? channelId>` | Shared cooldown across the entire guild (falls back to `channelId` in DMs). |
| `"global"`  | `<commandKey>:global`                   | Single cooldown shared across all users and guilds.                         |

Cooldown resolution priority is: **subcommand `cooldown` -> command `cooldown` -> `config.defaultCooldown`**. A duration of `0` or less disables the cooldown.

### Built-in `MemoryCooldownStore`

By default, Conflux uses `MemoryCooldownStore` with a `maxEntries` cap of `10_000`. Expired entries are pruned lazily on read and evicted when capacity is reached to prevent unbounded memory growth. You can customize the cap or prune manually:

```ts
import { MemoryCooldownStore } from "@confluxjs/conflux";

export function configure(conflux: Conflux) {
  conflux.setCooldownStore(new MemoryCooldownStore(50_000));
}
```

### Custom `CooldownStore` (Redis example)

For multi-shard or multi-process bots—or to persist cooldowns across restarts—implement the `CooldownStore` interface and register it with `conflux.setCooldownStore()` in `configure(conflux)`:

```ts
import type { Conflux, CooldownStore } from "@confluxjs/conflux";
import { createClient, type RedisClientType } from "redis";

export class RedisCooldownStore implements CooldownStore {
  constructor(
    private readonly redis: RedisClientType,
    private readonly keyPrefix = "conflux:cd:",
  ) {}

  async getRemaining(key: string): Promise<number> {
    const pttl = await this.redis.pTTL(`${this.keyPrefix}${key}`);
    return pttl > 0 ? pttl : 0;
  }

  async set(key: string, durationMs: number): Promise<void> {
    if (durationMs <= 0) return;
    await this.redis.set(`${this.keyPrefix}${key}`, "1", { PX: durationMs });
  }

  async clear(key?: string): Promise<void> {
    if (key !== undefined) {
      await this.redis.del(`${this.keyPrefix}${key}`);
      return;
    }
    const keys = await this.redis.keys(`${this.keyPrefix}*`);
    if (keys.length > 0) {
      await this.redis.del(keys);
    }
  }
}

export async function configure(conflux: Conflux) {
  const redis = createClient({ url: process.env.REDIS_URL });
  await redis.connect();

  conflux.setCooldownStore(new RedisCooldownStore(redis));
  conflux.onShutdown(async () => {
    await redis.quit();
  });
}
```

## Access guards

Guards run automatically before cooldowns, argument parsing, and middleware. If any guard fails, the command does not run and your `onCommandDenied` hook is invoked.

| Guard                    | Denied Reason        | Behavior                                                                                                                          |
| ------------------------ | -------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `guildOnly: true`        | `"guild-only"`       | Fails when `!message.guildId` (invoked in a DM).                                                                                  |
| `dmOnly: true`           | `"dm-only"`          | Fails when `Boolean(message.guildId)` (invoked in a guild).                                                                       |
| `ownerOnly: true`        | `"owner-only"`       | Fails when `message.author.id` is not in `config.owners`.                                                                         |
| `guilds: [...]`          | `"guild-restricted"` | Fails when invoked outside a guild or when `message.guildId` is not in the allowlist.                                             |
| `userPermissions: [...]` | `"user-permissions"` | Resolves the invoking member safely (`guild.members.resolve`) and checks `member.permissions.has(...)`. Also denies in DMs.       |
| `botPermissions: [...]`  | `"bot-permissions"`  | Resolves `guild.members.me` (falling back to `guild.members.fetchMe()`) and checks `me.permissions.has(...)`. Also denies in DMs. |

### Dispatch evaluation order

Understanding the exact execution pipeline helps avoid surprises:

1. Ignore bot messages (`message.author.bot`).
2. Match prefix (longest prefix first, then mention prefix if enabled).
3. Tokenize remainder and look up command (and optional subcommand).
4. Evaluate guards in order: `guildOnly` -> `dmOnly` -> `ownerOnly` -> `guilds` -> `userPermissions` -> `botPermissions`.
5. Check and record cooldown (`conflux.cooldowns`).
6. Parse declarative `args` schema (`parseCommandArgs`).
7. Create `CommandContext` and run middleware `beforeExecute` chain (outer -> inner).
8. Execute command `run(ctx)`.
9. Execute command `after(ctx)` (only if `run` succeeded and `!ctx.stopped`).
10. Execute middleware `afterExecute` chain (inner -> outer, inside `finally`).

## Dynamic and mention prefixes

Static prefixes are configured in `conflux.config.ts` (`prefix: "!"` or `prefix: ["!", "?"]`). When multiple prefixes are active, Conflux sorts them **longest-first** so `"!!"` always matches before `"!"`.

### Mention prefix

Enable `mentionPrefix: true` in `conflux.config.ts` to allow users to invoke commands by mentioning the bot (`@BotName ping`). Conflux matches both `<@botId>` and `<@!botId>` and trims leading whitespace after the mention.

### Dynamic per-guild or per-channel prefixes

Register an async `PrefixResolver` in `configure(conflux)` using `conflux.setPrefix()`. The resolver receives the incoming `message?: Message` and can return a single string or an array of strings:

```ts
import type { Conflux } from "@confluxjs/conflux";

const guildPrefixes = new Map<string, string>([["1234567890", "?"]]);

export function configure(conflux: Conflux) {
  conflux.setPrefix(async (message) => {
    if (message?.guildId) {
      const custom = guildPrefixes.get(message.guildId);
      if (custom) {
        return [custom, "!"];
      }
    }
    return conflux.config.prefix;
  });
}
```

## `after` hooks

Both top-level commands and subcommands support an optional `after(ctx)` hook for post-execution work such as audit logging, analytics, or cleanup:

```ts
export default defineCommand({
  name: "ban",
  guildOnly: true,
  userPermissions: ["BanMembers"],
  botPermissions: ["BanMembers"],
  args: {
    userId: { type: "string", required: true },
    reason: { type: "rest", default: "No reason provided" },
  },
  async run(ctx) {
    await ctx.message.guild?.members.ban(ctx.args.userId, { reason: ctx.args.reason });
    ctx.set("bannedAt", new Date().toISOString());
    await ctx.message.reply(`Banned \`${ctx.args.userId}\`.`);
  },
  async after(ctx) {
    const bannedAt = ctx.get<string>("bannedAt");
    console.log(`[audit] ${ctx.message.author.id} banned ${ctx.args.userId} at ${bannedAt}`);
  },
});
```

- `after(ctx)` runs **only** if `run(ctx)` completed without throwing and `ctx.stop()` was not called.
- Errors thrown inside `after(ctx)` are routed to `conflux.reportError(error, { scope: "command-after", commandName })` and do not prevent middleware `afterExecute` hooks from running.

## Feedback hooks

By default, denied commands, active cooldowns, and argument validation failures stop silently so your bot never spams unsolicited messages. Register global feedback handlers in `configure(conflux)` inside `src/index.ts` to respond consistently across all commands:

```ts
import type { Conflux } from "@confluxjs/conflux";

export function configure(conflux: Conflux) {
  conflux.onCommandDenied(async (ctx) => {
    const messages: Record<typeof ctx.reason, string> = {
      "guild-only": "This command can only be used inside a server.",
      "dm-only": "This command can only be used in direct messages.",
      "owner-only": "Only bot owners can run this command.",
      "guild-restricted": "This command is not enabled in this server.",
      "user-permissions": "You do not have the required permissions for this command.",
      "bot-permissions": "I am missing the required permissions to run this command.",
    };
    await ctx.message.reply(messages[ctx.reason]);
  });

  conflux.onCooldown(async (ctx) => {
    const seconds = (ctx.remainingMs / 1_000).toFixed(1);
    await ctx.message.reply(
      `Slow down! You can use \`${ctx.commandName}\` again in **${seconds}s**.`,
    );
  });

  conflux.onArgError(async (ctx) => {
    const usage = ctx.command.usage ? `\nUsage: \`${ctx.command.usage}\`` : "";
    await ctx.message.reply(`${ctx.error}${usage}`);
  });
}
```

Pass `null` to any of `onCommandDenied(null)`, `onCooldown(null)`, or `onArgError(null)` to remove a previously registered handler. Any error thrown inside a feedback hook is safely caught and forwarded to `conflux.reportError()`.
