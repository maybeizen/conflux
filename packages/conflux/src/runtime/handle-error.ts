import { redactSecrets } from "../env/redact.js";

/**
 * Execution scope in which a Conflux runtime error occurred.
 */
export type ConfluxErrorScope =
  "command" | "command-after" | "middleware-before" | "middleware-after" | "event" | "lifecycle";

/**
 * Structured context describing where a runtime error originated.
 */
export type ConfluxErrorContext = {
  /** Subsystem scope where the error was caught. */
  scope: ConfluxErrorScope;
  /** Command trigger name, when `scope` is command or middleware related. */
  commandName?: string;
  /** Fluxer event name, when `scope` is `"event"`. */
  eventName?: string;
  /** Zero-based index of the middleware in the command's chain, when applicable. */
  middlewareIndex?: number;
};

/**
 * Global error handler callback configured via `conflux.setErrorHandler(...)`.
 *
 * @param error - Thrown error or rejection value.
 * @param context - Structured origin metadata.
 */
export type ConfluxErrorHandler = (
  error: unknown,
  context: ConfluxErrorContext,
) => void | Promise<void>;

/**
 * Default error handler that logs formatted, secret-redacted diagnostics to `console.error`.
 *
 * @param error - Thrown error or rejection value.
 * @param context - Structured origin metadata.
 * @param secrets - Registered secrets to redact from the error output.
 */
export function defaultConfluxErrorHandler(
  error: unknown,
  context: ConfluxErrorContext,
  secrets: readonly (string | undefined)[] = [],
): void {
  const prefix = `[conflux:${context.scope}]`;
  const detail =
    context.commandName !== undefined
      ? ` command=${context.commandName}`
      : context.eventName !== undefined
        ? ` event=${context.eventName}`
        : "";
  const raw = error instanceof Error ? (error.stack ?? error.message) : String(error);
  console.error(`${prefix}${detail}`, redactSecrets(raw, secrets));
}

/**
 * Safely invokes a user-provided error handler, falling back to {@link defaultConfluxErrorHandler}
 * if the custom handler itself throws or rejects.
 *
 * @param handler - Error handler callback to invoke.
 * @param error - Original error to report.
 * @param context - Structured origin metadata.
 * @param secrets - Registered secrets to redact if fallback logging occurs.
 */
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
