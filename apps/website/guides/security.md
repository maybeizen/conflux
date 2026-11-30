---
title: Security & Production
description: Comprehensive security hardening, secret management, permission safety, supply-chain hygiene, and production deployment recipes for Conflux v2 bots
---

# Security & Production

Conflux v2 ships with production-oriented security defaults—standard `.env` precedence, automatic secret redaction, bounded argument tokenization, null-safe permission checks, and graceful shutdown. This guide covers how those safeguards work and how to harden a bot for production deployment.

## Token Management and `.env` Precedence

### Environment variable resolution

`resolveBotToken()` resolves your bot token in the following order:

1. Explicit `config.token` in `conflux.config.*` (avoid hardcoding tokens in source files).
2. `process.env[config.env]` if `env` is set in `conflux.config.*`.
3. Default candidate variables in order: `FLUXER_BOT_TOKEN`, `CONFLUX_BOT_TOKEN`, `BOT_TOKEN`.

### Standard `.env` precedence

`loadProjectEnv()` loads `.env` files in standard lowest-to-highest precedence order (highest wins):

1. Existing shell `process.env` (always wins)
2. `.env.<NODE_ENV>.local`
3. `.env.local`
4. `.env.<NODE_ENV>`
5. `.env`

Because shell environment variables always take precedence over files on disk, secrets injected by Docker, Kubernetes, systemd, or CI secret managers cannot be accidentally overwritten by a leftover `.env` file.

### Restricted `0600` file permissions

When scaffolding a new project, `@confluxjs/create-conflux` writes `.env` with `0600` permissions (owner read/write only) on POSIX systems and strips CR/LF characters from pasted tokens to prevent newline injection into `.env` files.

When creating `.env` files manually on servers or developer machines:

```bash
chmod 600 .env .env.local .env.production.local 2>/dev/null || true
```

Ensure all secret-bearing env files are excluded in `.gitignore`:

```txt
.env
.env.local
.env.*.local
.conflux/
dist/
```

## Automatic Secret Redaction

`runConflux()` automatically registers the resolved bot token on the `Conflux` instance via `conflux.registerSecret(token)`. Any error logged by `defaultConfluxErrorHandler` passes through `redactSecrets()`, replacing every exact occurrence of registered secrets (4 or more characters) with `[REDACTED]`.

Register any additional sensitive values your bot uses—database connection strings, Redis URLs, webhook secrets, or third-party API keys—inside `configure(conflux)`:

```ts
// src/index.ts
import { Client } from "@fluxerjs/core";
import type { ConfluxConfigure } from "@confluxjs/conflux";

export const client = new Client();

export const configure: ConfluxConfigure = (conflux) => {
  conflux.registerSecret(process.env.DATABASE_URL);
  conflux.registerSecret(process.env.REDIS_URL);
  conflux.registerSecret(process.env.THIRD_PARTY_API_KEY);
};
```

If you install a custom `conflux.setErrorHandler()`, call `redactSecrets(text, secrets)` explicitly before emitting logs or sending exceptions to external error trackers. See [Error Handling](/guides/error-handling) for complete structured logging and Sentry examples.

## Bounded Argument Tokenization

Untrusted message content is parsed by `tokenizeArgs()` before command dispatch. To protect against CPU and memory exhaustion from oversized or pathological payloads, `tokenizeArgs()` enforces hard limits:

- **Maximum input length**: `8192` characters (input beyond 8192 characters is truncated prior to scanning).
- **Maximum token count**: `256` tokens (scanning stops as soon as 256 tokens are collected).

In addition to these framework bounds:

- Always specify `min` and `max` constraints on `string`, `rest`, `number`, and `integer` arguments in your `defineCommand` `args` schema.
- Never interpolate raw `ctx.args` or `ctx.rawArgs` into shell commands (`child_process.exec`), raw SQL strings, or `eval()`. Use parameterized queries and `execFile` with explicit argument arrays if subprocesses are required.
- Sanitize or disable mentions when echoing user-supplied text back into a channel so users cannot abuse your bot to ping `@everyone` or `@here`.

## Safe Guild and Member Permission Checks

Conflux's `checkCommandPermissions()` evaluates `userPermissions` and `botPermissions` defensively:

- If `message.guild` is missing (for example, in a DM or uncached guild), any command requiring `userPermissions` or `botPermissions` is denied immediately rather than throwing a `TypeError`.
- User member resolution wraps `guild.members.resolve(message.author.id)` in `Promise.resolve(...).catch(() => null)` and fails closed (`"user-permissions"`) if the member or permission bitfield cannot be resolved.
- Bot member resolution falls back from `guild.members.me` to `guild.members.fetchMe().catch(() => null)` and fails closed (`"bot-permissions"`) if unavailable.

Combine `guildOnly`, `userPermissions`, and `botPermissions` on every moderation or state-mutating command:

```ts
import { defineCommand } from "@confluxjs/conflux";

export default defineCommand({
  name: "kick",
  guildOnly: true,
  userPermissions: ["KickMembers"],
  botPermissions: ["KickMembers"],
  args: {
    userId: { type: "string", required: true, min: 15, max: 25 },
    reason: { type: "rest", max: 500 },
  },
  async run(ctx) {
    // Perform role-hierarchy checks in your command before acting on target members
    await ctx.message.reply(`Validated kick request for ${ctx.args.userId}`);
  },
});
```

## Owner-Only Commands and Guild Allowlists

Restrict sensitive administrative or diagnostic commands using `config.owners`, `ownerOnly`, and `guilds`:

```ts
// conflux.config.ts
import { defineConfig } from "@confluxjs/conflux";

export default defineConfig({
  prefix: "!",
  owners: (process.env.BOT_OWNERS ?? "").split(",").filter(Boolean),
});
```

```ts
// src/commands/admin/eval-stats.ts
import { defineCommand } from "@confluxjs/conflux";

export default defineCommand({
  name: "stats",
  ownerOnly: true,
  guilds: [process.env.ADMIN_GUILD_ID ?? ""].filter(Boolean),
  hidden: true,
  async run(ctx) {
    const mem = process.memoryUsage();
    await ctx.message.reply(`Heap used: ${Math.round(mem.heapUsed / 1024 / 1024)} MB`);
  },
});
```

In `conflux.onCommandDenied()`, consider returning silently for `"owner-only"` and `"guild-restricted"` denials so unauthorized users cannot probe for hidden internal commands.

## Supply-Chain Hygiene

Keep your bot's dependency tree audited in CI:

- **Lockfile enforcement**: Always install with `pnpm install --frozen-lockfile` in CI and Docker builds.
- **Automated vulnerability audits**: Run `pnpm audit --audit-level=high` on every pull request and scheduled build.
- **Static analysis (CodeQL)**: Enable GitHub CodeQL (`github/codeql-action/init@v4` with `queries: security-extended`) on JavaScript/TypeScript repositories to catch injection, prototype pollution, and secret exposure regressions automatically.
- **Grouped dependency updates**: Configure Dependabot or Renovate with grouped minor/patch updates so security fixes land promptly without PR fatigue.

## Production Deployment Recipes

### Multi-stage Docker image

Build your bot in a dedicated builder stage and copy only production dependencies and `dist/` (including `conflux.manifest.json`) into a minimal non-root runtime image:

```dockerfile
# syntax=docker/dockerfile:1
FROM node:22-alpine AS builder
WORKDIR /app

RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm exec conflux build

FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
RUN corepack enable

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --prod --frozen-lockfile

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/conflux.config.* ./

USER node
CMD ["pnpm", "exec", "conflux", "start"]
```

Run the container with secrets injected via environment variables (or Docker/Kubernetes secrets), never baked into the image:

```bash
docker run -d \
  --name my-conflux-bot \
  --restart unless-stopped \
  --read-only \
  --tmpfs /tmp \
  --env-file /etc/my-bot/bot.env \
  my-conflux-bot:latest
```

::: info Note on `--read-only` containers and TypeScript configs
If you run with a `--read-only` root filesystem and use `conflux.config.ts`, Conflux bundles the TS config into `.conflux/.config-cache/`. Either mount a `tmpfs` at `/app/.conflux` or use a plain `conflux.config.mjs` in production so no temporary config cache directory is needed.
:::

### Hardened `systemd` service

For Linux VMs, run `conflux start` under a dedicated unprivileged user with a `0600` environment file:

```ini
# /etc/systemd/system/conflux-bot.service
[Unit]
Description=Conflux v2 Fluxer Bot
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=conflux
Group=conflux
WorkingDirectory=/opt/conflux-bot
Environment=NODE_ENV=production
EnvironmentFile=/etc/conflux-bot/bot.env
ExecStart=/usr/bin/env pnpm exec conflux start
Restart=on-failure
RestartSec=5
KillSignal=SIGTERM
TimeoutStopSec=15

# Sandboxing & hardening
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/opt/conflux-bot/.conflux

[Install]
WantedBy=multi-user.target
```

Enable and manage the service:

```bash
sudo chmod 600 /etc/conflux-bot/bot.env
sudo chown conflux:conflux /etc/conflux-bot/bot.env
sudo systemctl daemon-reload
sudo systemctl enable --now conflux-bot
sudo journalctl -u conflux-bot -f
```

### Graceful restarts and zero-downtime handoffs

Because `runConflux()` listens for `SIGTERM` and `SIGINT` by default, process supervisors (`systemd`, Docker, Kubernetes, PM2) trigger a clean shutdown sequence:

1. `conflux.stop()` immediately calls `conflux.haltEvents()` so no new event batches start.
2. Every `conflux.onShutdown()` hook runs sequentially (close database pools, flush telemetry, drain background queues).
3. `client.destroy()` closes the Fluxer gateway connection cleanly before the process exits with code `0`.

To minimize user-visible disruption during deployments:

- Keep `onShutdown` hooks fast and bounded (under 5–10 seconds) so your orchestrator's `TimeoutStopSec` or `terminationGracePeriodSeconds` does not escalate to `SIGKILL`.
- Use an external `CooldownStore` (such as Redis) and external session/database storage so state persists seamlessly across restarts.
- Run `conflux check` and `conflux build` in CI before rolling out a new release so broken builds never reach production hosts.

## Production Readiness Checklist

1. Run `pnpm audit --audit-level=high` and `pnpm test` in CI.
2. Run `conflux check` in CI to verify config, entry, commands, middleware, and events.
3. Run `conflux build` to generate the minified `dist/` bundle and `conflux.manifest.json`.
4. Inject `FLUXER_BOT_TOKEN` and other secrets via your host's secret manager (never commit `.env` files).
5. Register additional secrets with `conflux.registerSecret()` and wire a structured `setErrorHandler()`.
6. Register cleanup logic (DB pools, Redis clients, timers) via `conflux.onShutdown()`.
7. Start with `NODE_ENV=production` and `conflux start` under a non-root user.
