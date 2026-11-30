import type { Client, ClientEvents } from "@fluxerjs/core";

import type { Conflux } from "../core/conflux.js";
import type { FluxerClientEventName } from "./fluxer-events.js";

export type { FluxerClientEventName };

/**
 * Context passed as the final argument to every Conflux event handler.
 */
export type EventHandlerContext = {
  /** The Fluxer `Client` instance. */
  client: Client;
  /** The {@link Conflux} runtime instance. */
  conflux: Conflux;
  /** Stops subsequent handlers for this single event emission. */
  stopPropagation: () => void;
  /** Halts all Conflux event handlers on this {@link Conflux} instance until `conflux.resumeEvents()`. */
  haltEvents: () => void;
};

/**
 * Strongly-typed event handler function for Fluxer event `K`.
 *
 * @typeParam K - Fluxer client event name.
 */
export type EventHandler<K extends FluxerClientEventName = FluxerClientEventName> = (
  ...args: [...ClientEvents[K], EventHandlerContext]
) => void | Promise<void>;

/**
 * Erased event handler signature stored in the runtime `EventHandlerRegistry`.
 */
export type AnyEventHandler = (...args: unknown[]) => void | Promise<void>;

/**
 * Execution metadata options accepted by {@link defineEvent}.
 */
export type EventHandlerOptions = {
  /** Execute this handler only once for the lifetime of the client (default `false`). */
  once?: boolean;
  /** Execution priority; lower numbers run first (default `0`). */
  priority?: number;
};

/**
 * Structured event definition returned by {@link defineEvent}.
 *
 * @typeParam K - Fluxer client event name.
 */
export type EventDefinition<K extends FluxerClientEventName = FluxerClientEventName> = {
  /** Internal marker identifying objects created by {@link defineEvent}. */
  readonly __confluxEvent: true;
  /** Optional explicit event name metadata. */
  event?: K;
  /** Whether the handler executes at most once. */
  once: boolean;
  /** Execution priority (lower runs first). */
  priority: number;
  /** Event handler callback. */
  handler: EventHandler<K>;
};

/**
 * Loaded event handler entry stored inside `EventHandlerRegistry`.
 */
export type LoadedEventHandler = {
  /** Absolute file path of the handler module. */
  filePath: string;
  /** Whether the handler executes at most once. */
  once: boolean;
  /** Execution priority (lower runs first). */
  priority: number;
  /** Erased handler function. */
  handler: AnyEventHandler;
};

/**
 * Map of Fluxer event names to their priority-sorted loaded handlers.
 */
export type EventHandlerRegistry = Map<FluxerClientEventName, LoadedEventHandler[]>;
