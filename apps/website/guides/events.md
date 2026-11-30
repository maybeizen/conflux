---
title: Events
description: File-based Fluxer event folders, defineEvent() with ClientEvents type inference, once listeners, priority ordering, propagation control, parallel loading, and error isolation
---

# Events

Conflux maps subdirectories inside `eventsDir` (defaults to `src/events/`) directly to `@fluxerjs/core` client events. Multiple handler files can live inside the same event folder and run sequentially in deterministic priority order whenever Fluxer emits that event.

## Event directory convention

Create one folder per Fluxer event under `src/events/<eventName>/`, named after a valid key from `Events` in `@fluxerjs/core` (such as `ready`, `messageCreate`, `guildCreate`, or `guildMemberAdd`):

```text
src/events/
├── _shared/                  # Ignored (folder starts with _)
│   └── metrics.ts
├── ready/
│   ├── 01-banner.ts          # Runs on "ready"
│   └── 02-cache-warmup.ts    # Runs on "ready"
└── messageCreate/
    ├── _filters.ts           # Ignored (file starts with _)
    ├── 01-automod.ts
    ├── 01-automod.test.ts    # Ignored (*.test.*)
    └── 02-xp-tracker.ts
```

### Validation and ignored files

- **Strict event name validation**: At startup (and during `conflux build` / `conflux check`), every non-ignored folder name under `eventsDir` is validated against `Object.values(Events)` from `@fluxerjs/core`. Misspelled or unknown folder names fail fast with a clear error message.
- **Ignored directories**: Subdirectories whose names start with `_` (such as `src/events/_shared/`) are skipped completely.
- **Ignored files**: Inside each event folder, Conflux loads `.ts`, `.js`, `.mts`, `.mjs`, and `.cjs` files and automatically ignores `*.d.ts`, `*.d.mts`, `*.d.cts`, `*.test.*`, `*.spec.*`, and `_`-prefixed files.
- **Empty folders**: Event folders with no loadable handler files are ignored without registering a listener.

## Defining event handlers

### `defineEvent()` with `ClientEvents` inference

Use `defineEvent<K>()` to author strongly typed event handlers. TypeScript infers all Fluxer event payload arguments from `ClientEvents[K]` and appends Conflux's `EventHandlerContext` as the final parameter:

```ts
import { defineEvent } from "@confluxjs/conflux";

export default defineEvent<"messageCreate">(
  async (message, ctx) => {
    if (message.author.bot) return;

    console.log(`[${ctx.client.user?.username}] ${message.author.username}: ${message.content}`);
  },
  { priority: 10 },
);
```

For events with no payload arguments (such as `ready`), `ctx` is the only parameter:

```ts
import { defineEvent } from "@confluxjs/conflux";

export default defineEvent<"ready">(
  async (ctx) => {
    console.log(`Logged in as ${ctx.client.user?.username}`);
  },
  { once: true, priority: -10 },
);
```

### `EventHandlerContext`

Every event handler receives `ctx` as its final argument:

| Property / Method   | Type         | Description                                                                                                              |
| ------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `client`            | `Client`     | The `@fluxerjs/core` `Client` instance.                                                                                  |
| `conflux`           | `Conflux`    | The active `Conflux` runtime instance (`ctx.conflux.config`, `ctx.conflux.commands`, `ctx.conflux.reportError()`, etc.). |
| `stopPropagation()` | `() => void` | Stops remaining handlers for the **current emission only**.                                                              |
| `haltEvents()`      | `() => void` | Halts all Conflux event handlers on this `Conflux` instance until `conflux.resumeEvents()` is called.                    |

### Plain function exports (backwards-compatible)

Conflux also supports default-exporting a plain handler function with optional named `once` and `priority` exports:

```ts
import type { EventHandler } from "@confluxjs/conflux";

export const once = true;
export const priority = 5;

const onReady: EventHandler<"ready"> = (ctx) => {
  console.log(`Bot online with prefixes: ${ctx.conflux.config.prefix.join(", ")}`);
};

export default onReady;
```

## `once` listeners

Set `{ once: true }` to ensure a handler runs at most once for the lifetime of the client:

```ts
import { defineEvent } from "@confluxjs/conflux";

export default defineEvent<"ready">(
  async (ctx) => {
    await warmUpCaches(ctx.client);
  },
  { once: true, priority: 0 },
);
```

Internally, Conflux attaches a single `client.on(eventName, ...)` dispatcher per event folder and tracks executed `once` handlers in a `WeakSet<LoadedEventHandler>`. This guarantees that:

- A `once: true` handler runs on the first emission where it is reached, then is skipped on all subsequent emissions.
- Mixing `once: true` and repeating (`once: false`) handlers in the same event folder preserves their exact `priority` order on the first emission.
- If a higher-priority handler calls `ctx.stopPropagation()` before a `once: true` handler is reached, that `once` handler is not marked as executed and will still run on the next emission.

## Execution order: `priority` and filename tie-breaking

Within a single event folder, handlers execute **sequentially** (each handler is `await`ed before the next starts). Execution order is determined by:

1. **`priority`** (ascending numeric order — lower numbers run first; defaults to `0`). Negative numbers such as `-100` run before `0`, and positive numbers such as `100` run after.
2. **Filename tie-breaking** (lexicographical `localeCompare` on the resolved file path) when two handlers share the same `priority`.

```text
src/events/messageCreate/
├── spam-guard.ts     (priority: -100)  -> runs 1st
├── 01-analytics.ts   (priority: 0)     -> runs 2nd
├── 02-xp.ts          (priority: 0)     -> runs 3rd
└── audit-log.ts      (priority: 50)    -> runs 4th
```

::: tip
Prefix filenames with two-digit numbers (`01-`, `02-`) when you want readable directory listings, or use explicit `priority` values when handlers are split across independent features.
:::

## Propagation and pipeline control

Conflux v2 separates **per-dispatch** cancellation from **instance-wide** event pausing.

### Per-dispatch: `ctx.stopPropagation()`

Call `ctx.stopPropagation()` to cancel all remaining handlers for the **current** event emission without affecting future emissions or other events. This is ideal for automoderation or spam filters:

```ts
// src/events/messageCreate/01-automod.ts
import { defineEvent } from "@confluxjs/conflux";

export default defineEvent<"messageCreate">(
  async (message, ctx) => {
    if (message.author.bot) return;

    if (containsBannedInvite(message.content)) {
      await message.delete();
      // Prevent XP tracking and other messageCreate handlers from running for this message
      ctx.stopPropagation();
    }
  },
  { priority: -50 },
);
```

::: note
Prefix command dispatch is registered as its own `messageCreate` listener on `client`. Calling `ctx.stopPropagation()` inside a `src/events/messageCreate/` handler stops subsequent handlers in `src/events/messageCreate/`, not the built-in command dispatcher. To block commands, use [middleware](/guides/middleware) with `ctx.stop()` or `return false`.
:::

### Instance-scoped: `ctx.haltEvents()` and `conflux.resumeEvents()`

In Conflux v2, event pipeline state is managed per `Conflux` instance via `EventPipelineController` (replacing the v1 global `stopAllEvents()` singleton).

- `ctx.haltEvents()` (or `conflux.haltEvents()`) immediately pauses all Conflux event handlers on that `Conflux` instance—both remaining handlers in the current batch and all future event emissions.
- `conflux.isEventsHalted()` returns `true` while the pipeline is halted.
- `conflux.resumeEvents()` re-enables event processing on that instance.

```ts
// src/events/messageCreate/00-circuit-breaker.ts
import { defineEvent } from "@confluxjs/conflux";

let errorBurst = 0;

export default defineEvent<"messageCreate">(
  async (_message, ctx) => {
    if (errorBurst > 50) {
      ctx.haltEvents();
      console.warn("Circuit breaker tripped; pausing event handlers for 30s");
      setTimeout(() => {
        errorBurst = 0;
        ctx.conflux.resumeEvents();
        console.info("Event pipeline resumed");
      }, 30_000);
    }
  },
  { priority: -100 },
);
```

Because pipeline state is scoped to each `Conflux` instance, running multiple `Conflux` instances in tests or multi-bot processes never interferes across instances. Calling `conflux.stop()` also automatically halts the event pipeline before running `onShutdown` hooks and destroying the client.

## Parallel loading

At startup, `loadEventHandlerRegistry()` imports all event folders and all handler files within each folder concurrently using `Promise.all`, then sorts each event's handler list deterministically by `(priority, filePath)`. This minimizes cold-start latency in projects with many event modules while guaranteeing identical runtime execution order on every boot.

## Error isolation

Every individual handler invocation in a batch is wrapped in its own `try / catch`:

```ts
for (const entry of handlers) {
  if (propagationStopped || conflux.isEventsHalted()) break;
  try {
    await entry.handler(...fluxerArgs, ctx);
  } catch (error) {
    await conflux.reportError(error, { scope: "event", eventName });
  }
}
```

This provides two guarantees:

1. **No cascading failures**: If `01-analytics.ts` throws an error, `02-xp.ts` still runs for that event emission.
2. **Centralized error reporting**: Errors are forwarded to your custom `conflux.setErrorHandler()` (or `defaultConfluxErrorHandler` with automatic secret redaction) with `{ scope: "event", eventName }`, and never cause unhandled promise rejections that crash the Node.js process.
