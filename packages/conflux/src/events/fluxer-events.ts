import type { ClientEvents } from "@fluxerjs/core";

/**
 * Union of all valid Fluxer `Client` event names supported by Conflux event folders and {@link defineEvent}.
 */
export type FluxerClientEventName = keyof ClientEvents;
