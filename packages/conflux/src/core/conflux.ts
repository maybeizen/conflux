import type { Client, Message } from "@fluxerjs/core";

import { type CooldownStore, MemoryCooldownStore } from "../commands/cooldown.js";
import type {
  CommandArgErrorContext,
  CommandCooldownContext,
  CommandDeniedContext,
  CommandRegistry,
} from "../commands/types.js";
import { resolveConfluxConfig } from "../config/defaults.js";
import type { ConfluxOptions, ResolvedConfluxConfig } from "../config/types.js";
import { EventPipelineController } from "../events/pipeline.js";
import type { ConfluxErrorContext, ConfluxErrorHandler } from "../runtime/handle-error.js";
import { defaultConfluxErrorHandler, invokeConfluxErrorHandler } from "../runtime/handle-error.js";

/**
 * Resolves one or more command prefixes, optionally dynamically per incoming `Message`.
 *
 * @param message - Incoming Fluxer message, if available.
 * @returns A prefix string or array of prefix strings.
 */
export type PrefixResolver = (message?: Message) => string | string[] | Promise<string | string[]>;

/**
 * Optional `configure(conflux)` hook exported from the bot entry module.
 *
 * @param conflux - The newly created {@link Conflux} runtime instance.
 */
export type ConfluxConfigure = (conflux: Conflux) => void | Promise<void>;

/**
 * Callback invoked when a command invocation is denied by a guard or permission check.
 *
 * @param ctx - Denial details including the reason and triggering message.
 */
export type CommandDeniedHandler = (ctx: CommandDeniedContext) => void | Promise<void>;

/**
 * Callback invoked when a command invocation is blocked by an active cooldown.
 *
 * @param ctx - Cooldown details including remaining time in milliseconds.
 */
export type CommandCooldownHandler = (ctx: CommandCooldownContext) => void | Promise<void>;

/**
 * Callback invoked when declarative command argument parsing fails.
 *
 * @param ctx - Argument error details including the failing argument name and message.
 */
export type CommandArgErrorHandler = (ctx: CommandArgErrorContext) => void | Promise<void>;

/**
 * Lifecycle callback invoked with the active {@link Conflux} instance (for example, during shutdown).
 *
 * @param conflux - The {@link Conflux} runtime instance.
 */
export type ConfluxLifecycleHook = (conflux: Conflux) => void | Promise<void>;

/**
 * Core Conflux v2 runtime instance holding configuration, client, command registry,
 * cooldown store, event pipeline state, and lifecycle hooks.
 */
export class Conflux {
  /** Original options passed to the constructor. */
  readonly options: ConfluxOptions;
  /** Fully resolved configuration for this runtime instance. */
  readonly config: ResolvedConfluxConfig;
  /** Attached Fluxer `Client` instance, or `null` before boot. */
  client: Client | null = null;
  /** Loaded command and middleware registry, or `null` before boot. */
  commands: CommandRegistry | null = null;
  /** Cooldown storage backend (defaults to {@link MemoryCooldownStore}). */
  cooldowns: CooldownStore = new MemoryCooldownStore();

  private readonly eventPipeline = new EventPipelineController();
  private readonly secrets: string[] = [];
  private prefixResolver: PrefixResolver | null = null;
  private errorHandler: ConfluxErrorHandler | null = null;
  private commandDeniedHandler: CommandDeniedHandler | null = null;
  private cooldownHandler: CommandCooldownHandler | null = null;
  private argErrorHandler: CommandArgErrorHandler | null = null;
  private readonly shutdownHooks: ConfluxLifecycleHook[] = [];
  private stopping = false;

  /**
   * Creates a new {@link Conflux} runtime instance.
   *
   * @param options - Optional root directory or pre-resolved configuration.
   */
  constructor(options: ConfluxOptions = {}) {
    this.options = options;
    this.config = options.config ?? resolveConfluxConfig({}, options.root ?? process.cwd());
  }

  /**
   * Registers a sensitive string (such as the bot token) to be redacted from default error logs.
   *
   * @param secret - Secret string to register (values shorter than 4 characters are ignored).
   */
  registerSecret(secret: string | undefined): void {
    if (secret && secret.length >= 4 && !this.secrets.includes(secret)) {
      this.secrets.push(secret);
    }
  }

  /**
   * Sets a custom prefix resolver invoked for each incoming message.
   *
   * @param resolver - Function returning one or more prefixes.
   */
  setPrefix(resolver: PrefixResolver): void {
    this.prefixResolver = resolver;
  }

  /**
   * Sets or clears the global error handler for command, middleware, event, and lifecycle errors.
   *
   * @param handler - Custom error handler, or `null` to restore the default handler.
   */
  setErrorHandler(handler: ConfluxErrorHandler | null): void {
    this.errorHandler = handler;
  }

  /**
   * Replaces the cooldown storage backend.
   *
   * @param store - Custom {@link CooldownStore} implementation.
   */
  setCooldownStore(store: CooldownStore): void {
    this.cooldowns = store;
  }

  /**
   * Registers or clears the handler invoked when a command is denied by guards or permissions.
   *
   * @param handler - Denial handler, or `null` to clear.
   */
  onCommandDenied(handler: CommandDeniedHandler | null): void {
    this.commandDeniedHandler = handler;
  }

  /**
   * Registers or clears the handler invoked when a command is blocked by an active cooldown.
   *
   * @param handler - Cooldown handler, or `null` to clear.
   */
  onCooldown(handler: CommandCooldownHandler | null): void {
    this.cooldownHandler = handler;
  }

  /**
   * Registers or clears the handler invoked when declarative argument parsing fails.
   *
   * @param handler - Argument error handler, or `null` to clear.
   */
  onArgError(handler: CommandArgErrorHandler | null): void {
    this.argErrorHandler = handler;
  }

  /**
   * Registers a hook to run during graceful shutdown ({@link Conflux.stop}).
   *
   * @param hook - Lifecycle callback executed in registration order.
   */
  onShutdown(hook: ConfluxLifecycleHook): void {
    this.shutdownHooks.push(hook);
  }

  /**
   * Halts all Conflux event handlers on this instance until {@link Conflux.resumeEvents} is called.
   */
  haltEvents(): void {
    this.eventPipeline.halt();
  }

  /**
   * Resumes Conflux event handlers on this instance after a halt.
   */
  resumeEvents(): void {
    this.eventPipeline.resume();
  }

  /**
   * Returns whether event handling is currently halted on this instance.
   *
   * @returns `true` if halted, otherwise `false`.
   */
  isEventsHalted(): boolean {
    return this.eventPipeline.isHalted();
  }

  /**
   * Reports an error through the configured error handler (or the secret-redacting default handler).
   *
   * @param error - Thrown error or rejection value.
   * @param context - Structured metadata describing where the error occurred.
   */
  async reportError(error: unknown, context: ConfluxErrorContext): Promise<void> {
    const handler: ConfluxErrorHandler =
      this.errorHandler ?? ((err, ctx) => defaultConfluxErrorHandler(err, ctx, this.secrets));
    await invokeConfluxErrorHandler(handler, error, context, this.secrets);
  }

  /**
   * Invokes the registered `onCommandDenied` handler if present.
   *
   * @param ctx - Command denial context.
   */
  async notifyCommandDenied(ctx: CommandDeniedContext): Promise<void> {
    if (!this.commandDeniedHandler) {
      return;
    }
    try {
      await this.commandDeniedHandler(ctx);
    } catch (error) {
      await this.reportError(error, { scope: "command", commandName: ctx.commandName });
    }
  }

  /**
   * Invokes the registered `onCooldown` handler if present.
   *
   * @param ctx - Command cooldown context.
   */
  async notifyCooldown(ctx: CommandCooldownContext): Promise<void> {
    if (!this.cooldownHandler) {
      return;
    }
    try {
      await this.cooldownHandler(ctx);
    } catch (error) {
      await this.reportError(error, { scope: "command", commandName: ctx.commandName });
    }
  }

  /**
   * Invokes the registered `onArgError` handler if present.
   *
   * @param ctx - Command argument error context.
   */
  async notifyArgError(ctx: CommandArgErrorContext): Promise<void> {
    if (!this.argErrorHandler) {
      return;
    }
    try {
      await this.argErrorHandler(ctx);
    } catch (error) {
      await this.reportError(error, { scope: "command", commandName: ctx.commandName });
    }
  }

  /**
   * Resolves the active command prefixes for an incoming message.
   *
   * @param message - Incoming Fluxer message, passed to custom prefix resolvers.
   * @returns Non-empty list of valid prefix strings.
   */
  async resolvePrefixes(message?: Message): Promise<string[]> {
    if (!this.prefixResolver) {
      return this.config.prefix.length > 0 ? this.config.prefix : ["!"];
    }
    const result = await this.prefixResolver(message);
    const list = Array.isArray(result) ? result : [result];
    return list.filter((prefix) => typeof prefix === "string" && prefix.length > 0);
  }

  /**
   * Gracefully shuts down the bot: halts events, runs registered `onShutdown` hooks,
   * and destroys the Fluxer client if attached.
   *
   * @remarks
   * Calling `stop()` multiple times is idempotent; subsequent calls return immediately.
   */
  async stop(): Promise<void> {
    if (this.stopping) {
      return;
    }
    this.stopping = true;
    this.haltEvents();
    for (const hook of this.shutdownHooks) {
      try {
        await hook(this);
      } catch (error) {
        await this.reportError(error, { scope: "lifecycle" });
      }
    }
    if (this.client && typeof (this.client as { destroy?: () => unknown }).destroy === "function") {
      try {
        await Promise.resolve((this.client as { destroy: () => unknown }).destroy());
      } catch (error) {
        await this.reportError(error, { scope: "lifecycle" });
      }
    }
  }
}

/**
 * Factory helper that creates a new {@link Conflux} runtime instance.
 *
 * @param options - Optional root directory or pre-resolved configuration.
 * @returns A new {@link Conflux} instance.
 */
export function createConflux(options?: ConfluxOptions): Conflux {
  return new Conflux(options ?? {});
}
