import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { Events } from "@fluxerjs/core";

import type { FluxerClientEventName } from "../events/fluxer-events.js";
import type {
  AnyEventHandler,
  EventDefinition,
  EventHandlerRegistry,
  LoadedEventHandler,
} from "../events/types.js";
import { isLoadableModule } from "./directory-modules.js";

const FLUXER_EVENT_NAMES = new Set<string>(Object.values(Events));

function isEventDefinition(value: unknown): value is EventDefinition {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    (value as EventDefinition).__confluxEvent === true &&
    typeof (value as EventDefinition).handler === "function"
  );
}

function listEventNames(eventsDir: string): string[] {
  if (!existsSync(eventsDir)) {
    return [];
  }
  return readdirSync(eventsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("_"))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));
}

function sortedHandlerFiles(eventDir: string): string[] {
  return readdirSync(eventDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && isLoadableModule(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b))
    .map((name) => join(eventDir, name));
}

function assertKnownEventName(eventName: string, eventsDir: string): void {
  if (!FLUXER_EVENT_NAMES.has(eventName)) {
    throw new Error(
      `Unknown event folder "${eventName}" under ${eventsDir}. Name the folder with a Fluxer event string (for example ready, messageCreate). See Events in @fluxerjs/core.`,
    );
  }
}

async function loadEventFile(filePath: string): Promise<LoadedEventHandler> {
  const module = (await import(pathToFileURL(filePath).href)) as Record<string, unknown>;
  const exported = module.default;
  if (isEventDefinition(exported)) {
    return {
      filePath,
      once: exported.once,
      priority: exported.priority,
      handler: exported.handler as AnyEventHandler,
    };
  }
  if (typeof exported === "function") {
    return {
      filePath,
      once: Boolean(module.once),
      priority: typeof module.priority === "number" ? module.priority : 0,
      handler: exported as AnyEventHandler,
    };
  }
  throw new Error(`Event handler must default-export defineEvent(...) or a function: ${filePath}`);
}

/**
 * Discovers, validates, and loads all event handler modules under `eventsDir`,
 * sorting each event's handlers by ascending `priority` and then by file path.
 *
 * @param eventsDir - Root directory containing event-named subdirectories (e.g. `ready/`, `messageCreate/`).
 * @returns Populated {@link EventHandlerRegistry}.
 * @throws Error if an unknown Fluxer event folder or invalid handler export is encountered.
 */
export async function loadEventHandlerRegistry(eventsDir: string): Promise<EventHandlerRegistry> {
  const registry: EventHandlerRegistry = new Map();
  const eventNames = listEventNames(eventsDir);

  await Promise.all(
    eventNames.map(async (eventName) => {
      assertKnownEventName(eventName, eventsDir);
      const eventDir = join(eventsDir, eventName);
      const files = sortedHandlerFiles(eventDir);
      const handlers = await Promise.all(files.map((filePath) => loadEventFile(filePath)));
      handlers.sort((a, b) => a.priority - b.priority || a.filePath.localeCompare(b.filePath));
      if (handlers.length > 0) {
        registry.set(eventName as FluxerClientEventName, handlers);
      }
    }),
  );

  return registry;
}
