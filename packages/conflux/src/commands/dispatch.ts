import type { Client, Message } from "@fluxerjs/core";

import type { Conflux } from "../core/conflux.js";
import { checkCommandPermissions } from "./check-permissions.js";
import { buildCooldownKey, normalizeCooldown } from "./cooldown.js";
import { parseCommandArgs, tokenizeArgs } from "./parse-args.js";
import type {
  CommandContext,
  CommandData,
  CommandMiddleware,
  CommandRegistry,
  LoadedCommand,
} from "./types.js";

function matchPrefix(
  content: string,
  prefixes: string[],
  botUserId: string | undefined,
  mentionPrefix: boolean,
): { prefix: string; rest: string } | null {
  // Check longest prefixes first so multi-character prefixes (e.g. "!!") match before "!".
  const sorted = [...prefixes].filter(Boolean).sort((a, b) => b.length - a.length);
  for (const prefix of sorted) {
    if (content.startsWith(prefix)) {
      return { prefix, rest: content.slice(prefix.length) };
    }
  }
  if (mentionPrefix && botUserId) {
    const mentionPatterns = [`<@${botUserId}>`, `<@!${botUserId}>`];
    for (const mention of mentionPatterns) {
      if (content.startsWith(mention)) {
        return { prefix: mention, rest: content.slice(mention.length).trimStart() };
      }
    }
  }
  return null;
}

function createCommandContext(params: {
  message: Message;
  client: Client;
  conflux: Conflux;
  prefix: string;
  commandName: string;
  subcommandName?: string;
  rawArgs: string[];
  args: Record<string, unknown>;
  data: CommandData;
}): CommandContext {
  const state = new Map<string, unknown>();
  let isStopped = false;
  return {
    message: params.message,
    client: params.client,
    conflux: params.conflux,
    prefix: params.prefix,
    commandName: params.commandName,
    subcommandName: params.subcommandName,
    rawArgs: params.rawArgs,
    args: params.args,
    data: params.data,
    state,
    set<T = unknown>(key: string, value: T): void {
      state.set(key, value);
    },
    get<T = unknown>(key: string): T | undefined {
      return state.get(key) as T | undefined;
    },
    stop(): void {
      isStopped = true;
    },
    get stopped(): boolean {
      return isStopped;
    },
  };
}

async function runMiddlewareAfterExecute(
  conflux: Conflux,
  started: CommandMiddleware[],
  ctx: CommandContext,
  commandName: string,
): Promise<void> {
  for (let i = started.length - 1; i >= 0; i -= 1) {
    const afterFn = started[i]?.afterExecute;
    if (!afterFn) {
      continue;
    }
    try {
      await afterFn(ctx);
    } catch (error) {
      await conflux.reportError(error, {
        scope: "middleware-after",
        commandName,
        middlewareIndex: i,
      });
    }
  }
}

/**
 * Dispatches an incoming Fluxer message through prefix matching, subcommand routing,
 * guard and permission checks, cooldown enforcement, declarative argument parsing,
 * middleware chains, and the command handler.
 *
 * @param message - Incoming Fluxer message.
 * @param client - Active Fluxer client instance.
 * @param conflux - Active {@link Conflux} runtime instance.
 * @param registry - Loaded command and middleware registry.
 */
export async function dispatchPrefixCommand(
  message: Message,
  client: Client,
  conflux: Conflux,
  registry: CommandRegistry,
): Promise<void> {
  if (!message.author || message.author.bot) {
    return;
  }

  const prefixes = await conflux.resolvePrefixes(message);
  const matched = matchPrefix(
    message.content,
    prefixes,
    client.user?.id,
    conflux.config.mentionPrefix,
  );
  if (!matched) {
    return;
  }

  const tokens = tokenizeArgs(matched.rest.trim());
  const trigger = tokens[0];
  if (!trigger) {
    return;
  }

  const caseSensitive = conflux.config.caseSensitive;
  const triggerKey = caseSensitive ? trigger : trigger.toLowerCase();
  const command: LoadedCommand | undefined = registry.byTrigger.get(triggerKey);
  if (!command) {
    return;
  }

  let rawArgs = tokens.slice(1);
  let subcommandName: string | undefined;
  let effectiveArgsSchema = command.argsSchema;
  let effectiveRun = command.run;
  let effectiveAfter = command.after;
  let effectiveUserPerms = command.data.userPermissions;
  let effectiveBotPerms = command.data.botPermissions;
  let effectiveGuildOnly = command.data.guildOnly;
  let effectiveDmOnly = command.data.dmOnly;
  let effectiveOwnerOnly = command.data.ownerOnly;
  let effectiveCooldown = command.data.cooldown ?? conflux.config.defaultCooldown;

  if (command.subcommands.size > 0 && rawArgs.length > 0) {
    const subKey = caseSensitive ? rawArgs[0]! : rawArgs[0]!.toLowerCase();
    const sub = command.subcommands.get(subKey);
    if (sub) {
      subcommandName = sub.name;
      rawArgs = rawArgs.slice(1);
      effectiveArgsSchema = sub.def.args;
      effectiveRun = sub.def.run;
      effectiveAfter = sub.def.after;
      effectiveUserPerms = sub.def.userPermissions ?? effectiveUserPerms;
      effectiveBotPerms = sub.def.botPermissions ?? effectiveBotPerms;
      effectiveGuildOnly = sub.def.guildOnly ?? effectiveGuildOnly;
      effectiveDmOnly = sub.def.dmOnly ?? effectiveDmOnly;
      effectiveOwnerOnly = sub.def.ownerOnly ?? effectiveOwnerOnly;
      effectiveCooldown = sub.def.cooldown ?? effectiveCooldown;
    }
  }

  if (!effectiveRun) {
    return;
  }

  const commandName = subcommandName ? `${trigger} ${subcommandName}` : trigger;

  if (effectiveGuildOnly && !message.guildId) {
    await conflux.notifyCommandDenied({
      reason: "guild-only",
      message,
      client,
      conflux,
      command: command.data,
      commandName,
    });
    return;
  }

  if (effectiveDmOnly && message.guildId) {
    await conflux.notifyCommandDenied({
      reason: "dm-only",
      message,
      client,
      conflux,
      command: command.data,
      commandName,
    });
    return;
  }

  if (effectiveOwnerOnly && !conflux.config.owners.includes(message.author.id)) {
    await conflux.notifyCommandDenied({
      reason: "owner-only",
      message,
      client,
      conflux,
      command: command.data,
      commandName,
    });
    return;
  }

  if (command.data.guilds?.length) {
    if (!message.guildId || !command.data.guilds.includes(message.guildId)) {
      await conflux.notifyCommandDenied({
        reason: "guild-restricted",
        message,
        client,
        conflux,
        command: command.data,
        commandName,
      });
      return;
    }
  }

  const permDenied = await checkCommandPermissions(message, effectiveUserPerms, effectiveBotPerms);
  if (permDenied) {
    await conflux.notifyCommandDenied({
      reason: permDenied,
      message,
      client,
      conflux,
      command: command.data,
      commandName,
    });
    return;
  }

  const normalizedCooldown = normalizeCooldown(effectiveCooldown);
  if (normalizedCooldown) {
    const cdKey = buildCooldownKey(
      subcommandName ? `${command.data.name}:${subcommandName}` : command.data.name,
      normalizedCooldown.scope,
      {
        userId: message.author.id,
        channelId: message.channelId,
        guildId: message.guildId,
      },
    );
    const remainingMs = await conflux.cooldowns.getRemaining(cdKey);
    if (remainingMs > 0) {
      await conflux.notifyCooldown({
        message,
        client,
        conflux,
        command: command.data,
        commandName,
        remainingMs,
      });
      return;
    }
    await conflux.cooldowns.set(cdKey, normalizedCooldown.duration);
  }

  const parsedArgs = parseCommandArgs(rawArgs, effectiveArgsSchema);
  if (!parsedArgs.ok) {
    await conflux.notifyArgError({
      message,
      client,
      conflux,
      command: command.data,
      commandName,
      argName: parsedArgs.argName,
      error: parsedArgs.error,
    });
    return;
  }

  const ctx = createCommandContext({
    message,
    client,
    conflux,
    prefix: matched.prefix,
    commandName,
    subcommandName,
    rawArgs,
    args: parsedArgs.values,
    data: command.data,
  });

  const middlewares = command.middleware;
  const startedMiddleware: CommandMiddleware[] = [];

  try {
    for (let i = 0; i < middlewares.length; i += 1) {
      const mw = middlewares[i]!;
      if (!mw.beforeExecute) {
        startedMiddleware.push(mw);
        continue;
      }
      try {
        const result = await mw.beforeExecute(ctx);
        if (result === false || ctx.stopped) {
          return;
        }
        startedMiddleware.push(mw);
      } catch (error) {
        await conflux.reportError(error, {
          scope: "middleware-before",
          commandName,
          middlewareIndex: i,
        });
        return;
      }
    }

    try {
      await effectiveRun(ctx);
    } catch (error) {
      await conflux.reportError(error, { scope: "command", commandName });
      return;
    }

    if (effectiveAfter && !ctx.stopped) {
      try {
        await effectiveAfter(ctx);
      } catch (error) {
        await conflux.reportError(error, { scope: "command-after", commandName });
      }
    }
  } finally {
    await runMiddlewareAfterExecute(conflux, startedMiddleware, ctx, commandName);
  }
}
