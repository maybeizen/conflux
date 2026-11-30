import type { CommandMiddleware } from "./types.js";

/**
 * Defines a Conflux v2 command middleware.
 *
 * @remarks
 * Both `beforeExecute` and `afterExecute` are optional. Returning `false` or calling
 * `ctx.stop()` inside `beforeExecute` short-circuits command execution cleanly.
 *
 * @param middleware - Middleware hooks to register.
 * @returns The middleware object unchanged.
 */
export function defineMiddleware(middleware: CommandMiddleware): CommandMiddleware {
  return middleware;
}
