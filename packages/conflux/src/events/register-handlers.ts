import type { Client } from "@fluxerjs/core";

import type { Conflux } from "../core/conflux.js";
import type { EventHandlerContext, EventHandlerRegistry, LoadedEventHandler } from "./types.js";

async function runHandlerBatch(
  handlers: LoadedEventHandler[],
  fluxerArgs: unknown[],
  client: Client,
  conflux: Conflux,
  eventName: string,
  ranOnce: WeakSet<LoadedEventHandler>,
): Promise<void> {
  let propagationStopped = false;
  const ctx: EventHandlerContext = {
    client,
    conflux,
    stopPropagation: () => {
      propagationStopped = true;
    },
    haltEvents: () => {
      conflux.haltEvents();
    },
  };

  for (const entry of handlers) {
    if (propagationStopped || conflux.isEventsHalted()) {
      break;
    }
    if (entry.once) {
      if (ranOnce.has(entry)) {
        continue;
      }
      ranOnce.add(entry);
    }
    try {
      await entry.handler(...fluxerArgs, ctx);
    } catch (error) {
      await conflux.reportError(error, { scope: "event", eventName });
    }
  }
}

/**
 * Registers all loaded event handlers from `registry` onto the Fluxer `client`.
 *
 * @remarks
 * Handlers for each event execute sequentially in priority order, receiving
 * {@link EventHandlerContext} as their final argument. Supports `once` semantics,
 * per-emission `stopPropagation()`, and instance-scoped `haltEvents()`.
 *
 * @param client - Active Fluxer client instance.
 * @param conflux - Active {@link Conflux} runtime instance.
 * @param registry - Map of Fluxer event names to sorted handler lists.
 */
export function registerConfluxEventHandlers(
  client: Client,
  conflux: Conflux,
  registry: EventHandlerRegistry,
): void {
  const ranOnce = new WeakSet<LoadedEventHandler>();

  for (const [eventName, handlers] of registry) {
    client.on(eventName, (...fluxerArgs: unknown[]) => {
      if (conflux.isEventsHalted()) {
        return;
      }
      void runHandlerBatch(handlers, fluxerArgs, client, conflux, eventName, ranOnce).catch(
        /* v8 ignore next 3 */
        (error: unknown) => {
          void conflux.reportError(error, { scope: "event", eventName });
        },
      );
    });
  }
}
