---
title: Error Handling
description: Error scopes, structured logging, Sentry integration, crash-proof fallback behavior, automatic secret redaction, and user-facing feedback hooks in Conflux v2
---

# Error Handling

Conflux v2 centralizes every runtime failure—command exceptions, middleware failures, event errors, and shutdown hook errors—through `conflux.reportError(error, context)`. Unhandled exceptions inside commands or events never crash the bot process, and sensitive values such as your bot token are automatically scrubbed from default error output.

## `ConfluxErrorScope` and `ConfluxErrorContext`

Every error reported to your error handler includes a typed `ConfluxErrorContext`:

```ts
export type ConfluxErrorScope =
  "command" | "command-after" | "middleware-before" | "middleware-after" | "event" | "lifecycle";

export type ConfluxErrorContext = {
  scope: ConfluxErrorScope;
  commandName?: string;
  eventName?: string;
  middlewareIndex?: number;
};
```

| Scope                 | Triggered When                                                                                                                                   | Populated Context Fields                                                 |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| `"command"`           | A command's `run(ctx)` throws, an `onCommandDenied` / `onCooldown` / `onArgError` hook throws, or `dispatchPrefixCommand()` rejects unexpectedly | `commandName` (when a command was matched)                               |
| `"command-after"`     | A command's `after(ctx)` hook throws                                                                                                             | `commandName`                                                            |
| `"middleware-before"` | A middleware's `beforeExecute(ctx)` throws                                                                                                       | `commandName`, `middlewareIndex` (0-based index in `command.middleware`) |
| `"middleware-after"`  | A middleware's `afterExecute(ctx)` throws                                                                                                        | `commandName`, `middlewareIndex` (0-based index in `startedMiddleware`)  |
| `"event"`             | An event handler throws or `runHandlerBatch()` rejects                                                                                           | `eventName`                                                              |
| `"lifecycle"`         | An `onShutdown` hook throws during `conflux.stop()`, or a custom `setErrorHandler` itself throws                                                 | None (`{ scope: "lifecycle" }`)                                          |

## Custom Error Handlers with `setErrorHandler`

Register a custom error handler inside `configure(conflux)` using `conflux.setErrorHandler(handler)`. Pass `null` to restore `defaultConfluxErrorHandler`.

### Structured JSON logging

For production log aggregators (Datadog, Loki, CloudWatch, Pino), emit single-line JSON and redact any registered secrets before writing to `stderr`:

```ts
// src/index.ts
import { Client } from "@fluxerjs/core";
import { redactSecrets, type ConfluxConfigure } from "@confluxjs/conflux";

export const client = new Client();

export const configure: ConfluxConfigure = (conflux) => {
  const knownSecrets = [
    process.env.FLUXER_BOT_TOKEN,
    process.env.DATABASE_URL,
    process.env.EXTERNAL_API_KEY,
  ];
  for (const secret of knownSecrets) {
    conflux.registerSecret(secret);
  }

  conflux.setErrorHandler((error, context) => {
    const rawMessage = error instanceof Error ? error.message : String(error);
    const rawStack = error instanceof Error ? error.stack : undefined;

    const payload = {
      level: "error",
      timestamp: new Date().toISOString(),
      scope: context.scope,
      commandName: context.commandName ?? null,
      eventName: context.eventName ?? null,
      middlewareIndex: context.middlewareIndex ?? null,
      message: redactSecrets(rawMessage, knownSecrets),
      stack: rawStack ? redactSecrets(rawStack, knownSecrets) : undefined,
    };

    console.error(JSON.stringify(payload));
  });
};
```

::: warning Redact secrets in custom error handlers
`defaultConfluxErrorHandler` automatically redacts every secret registered via `conflux.registerSecret()`. When you supply your own `setErrorHandler`, Conflux passes the raw `error` object so you can inspect `.code`, `.cause`, or custom fields—so always run `redactSecrets()` before serializing messages or stack traces to logs or third-party telemetry.
:::

### Sentry / Telemetry integration

Custom error handlers may be `async`. Tag events with `context.scope` and metadata so errors group cleanly in your observability tool:

```ts
// src/index.ts
import { Client } from "@fluxerjs/core";
import * as Sentry from "@sentry/node";
import { redactSecrets, type ConfluxConfigure } from "@confluxjs/conflux";

Sentry.init({
  dsn: process.env.SENTRY_DSN,
  environment: process.env.NODE_ENV ?? "development",
});

export const client = new Client();

export const configure: ConfluxConfigure = (conflux) => {
  const secrets = [process.env.FLUXER_BOT_TOKEN, process.env.DATABASE_URL];
  for (const s of secrets) {
    conflux.registerSecret(s);
  }

  conflux.setErrorHandler(async (error, context) => {
    const normalized =
      error instanceof Error ? error : new Error(redactSecrets(String(error), secrets));

    normalized.message = redactSecrets(normalized.message, secrets);
    if (normalized.stack) {
      normalized.stack = redactSecrets(normalized.stack, secrets);
    }

    Sentry.withScope((scope) => {
      scope.setTag("conflux.scope", context.scope);
      if (context.commandName) scope.setTag("conflux.command", context.commandName);
      if (context.eventName) scope.setTag("conflux.event", context.eventName);
      if (context.middlewareIndex !== undefined) {
        scope.setExtra("middlewareIndex", context.middlewareIndex);
      }
      Sentry.captureException(normalized);
    });
  });

  conflux.onShutdown(async () => {
    await Sentry.close(2000);
  });
};
```

## Crash-Proof Fallback Behavior

`conflux.reportError()` executes your handler inside `invokeConfluxErrorHandler()`:

```ts
export async function invokeConfluxErrorHandler(
  handler: ConfluxErrorHandler,
  error: unknown,
  context: ConfluxErrorContext,
  secrets: readonly (string | undefined)[] = [],
): Promise<void> {
  try {
    await handler(error, context);
  } catch (handlerError) {
    defaultConfluxErrorHandler(error, context, secrets);
    defaultConfluxErrorHandler(handlerError, { scope: "lifecycle" }, secrets);
  }
}
```

If your custom error handler throws synchronously or returns a rejected promise (for example, when an external logging endpoint is unreachable), Conflux:

1. Never crashes the process with an unhandled rejection.
2. Falls back to `defaultConfluxErrorHandler` to log the **original error** with secret redaction applied.
3. Logs the **handler failure** itself under `{ scope: "lifecycle" }`, also with secret redaction applied.

## Automatic Secret Redaction

`runConflux()` automatically registers the resolved bot token via `conflux.registerSecret(token)`. You can register additional credentials (database URLs, webhook tokens, third-party API keys) at any time:

```ts
conflux.registerSecret(process.env.DATABASE_URL);
conflux.registerSecret(process.env.WEBHOOK_SECRET);
```

How `redactSecrets(text, secrets)` works:

- Ignores `undefined`, empty strings, and strings shorter than `4` characters (preventing accidental redaction of common short substrings).
- Replaces every exact occurrence of each registered secret with `[REDACTED]`.
- Uses literal string splitting (`result.split(secret).join("[REDACTED]")`) rather than regular expressions, so special regex characters in tokens never cause errors or ReDoS.

## User-Facing Feedback Hooks

Guards, cooldowns, and argument validation failures are expected user outcomes—not application crashes. Conflux exposes three dedicated hooks on `Conflux` so you can render consistent user-facing replies without polluting your error logs.

All three hooks are wrapped in `try/catch` internally; if a hook itself throws (for example, missing channel permissions when calling `message.reply()`), the failure is caught and sent to `conflux.reportError(error, { scope: "command", commandName })`.

### `onCommandDenied`

Handles all six `CommandDeniedReason` values returned by guards and `checkCommandPermissions()`:

```ts
import type { CommandDeniedReason, ConfluxConfigure } from "@confluxjs/conflux";

const DENIED_MESSAGES: Record<CommandDeniedReason, string> = {
  "guild-only": "This command can only be used inside a server.",
  "dm-only": "This command can only be used in direct messages.",
  "owner-only": "This command is restricted to bot owners.",
  "guild-restricted": "This command is not enabled in this server.",
  "user-permissions": "You do not have the required permissions to run this command.",
  "bot-permissions": "I am missing the permissions required to execute this command.",
};

export const configure: ConfluxConfigure = (conflux) => {
  conflux.onCommandDenied(async ({ reason, message, commandName }) => {
    // Optionally stay silent for owner-only commands to avoid revealing internal tools
    if (reason === "owner-only") {
      return;
    }
    await message.reply(`Cannot run \`${commandName}\`: ${DENIED_MESSAGES[reason]}`);
  });
};
```

### `onCooldown`

Receives `remainingMs` (guaranteed `> 0`) along with `message`, `client`, `conflux`, `command`, and `commandName`:

```ts
function formatRemaining(ms: number): string {
  if (ms < 1000) {
    return `${ms}ms`;
  }
  const seconds = ms / 1000;
  if (seconds < 60) {
    return `${seconds.toFixed(1)}s`;
  }
  const minutes = Math.floor(seconds / 60);
  const remSeconds = Math.ceil(seconds % 60);
  return `${minutes}m ${remSeconds}s`;
}

export const configure: ConfluxConfigure = (conflux) => {
  conflux.onCooldown(async ({ message, commandName, remainingMs }) => {
    await message.reply(
      `Please wait **${formatRemaining(remainingMs)}** before using \`${commandName}\` again.`,
    );
  });
};
```

### `onArgError`

Receives `argName`, `error` (human-readable validation message from `parseCommandArgs()`), and `command` (so you can display `command.usage` when defined):

```ts
export const configure: ConfluxConfigure = (conflux) => {
  conflux.onArgError(async ({ message, command, commandName, error }) => {
    const usageLine = command.usage ? `\nUsage: \`${command.usage}\`` : "";
    await message.reply(`Invalid arguments for \`${commandName}\`: ${error}${usageLine}`);
  });
};
```

## Error Handling Best Practices

- **Distinguish user errors from system errors**: Return early (or reply directly) for expected domain conditions such as "target user not found" instead of throwing an `Error`. Reserve `throw` for unexpected failures that belong in your error tracker.
- **Avoid swallowing errors silently in `try/catch`**: If a command catches an error to send a friendly reply to the user, still call `await ctx.conflux.reportError(err, { scope: "command", commandName: ctx.commandName })` so your observability pipeline records the incident.
- **Guard `message.reply()` in error paths**: A bot may lack `SendMessages` in a channel. Because `notifyCommandDenied`, `notifyCooldown`, and `notifyArgError` catch and report errors automatically, monitor `scope: "command"` errors for permission failures.
