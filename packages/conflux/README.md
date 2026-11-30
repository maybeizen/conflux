# `@confluxjs/conflux`

Conflux v2 bot framework CLI and runtime for [`@fluxerjs/core`](https://fluxer.js.org/).

## Install

```bash
pnpm add @confluxjs/conflux @fluxerjs/core
```

## Quick Example

```ts
// src/commands/ping.ts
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

## CLI

- `conflux dev` — Watch, bundle to `.conflux/`, and gracefully restart
- `conflux build` — Production bundle with `conflux.manifest.json` and post-build validation
- `conflux start` — Run in production
- `conflux check` — Offline validation of config, env/token, commands, middleware, and events
- `conflux info` — Inspect versions, resolved config, and discovered modules

See [`V2.md`](../../V2.md) and [conflux.js.org](https://conflux.js.org) for full documentation.
