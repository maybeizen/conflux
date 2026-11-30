import type {
  EventDefinition,
  EventHandler,
  EventHandlerOptions,
  FluxerClientEventName,
} from "./types.js";

/**
 * Defines a typed Conflux v2 event handler with optional `once` and `priority` metadata.
 *
 * @typeParam K - Fluxer client event name from `ClientEvents`.
 * @param handler - Event listener function receiving Fluxer event arguments followed by {@link EventHandlerContext}.
 * @param options - Optional execution metadata (`once`, `priority`, and optional `event` name).
 * @returns A structured {@link EventDefinition} recognized by the Conflux event loader.
 *
 * @example
 * ```ts
 * import { defineEvent } from "@confluxjs/conflux";
 *
 * export default defineEvent<"ready">(
 *   (ctx) => {
 *     console.log(`Logged in as ${ctx.client.user?.username}`);
 *   },
 *   { once: true },
 * );
 * ```
 */
export function defineEvent<K extends FluxerClientEventName>(
  handler: EventHandler<K>,
  options?: EventHandlerOptions & { event?: K },
): EventDefinition<K> {
  return {
    __confluxEvent: true,
    event: options?.event,
    once: options?.once ?? false,
    priority: options?.priority ?? 0,
    handler,
  };
}
