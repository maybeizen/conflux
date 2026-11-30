import { pathToFileURL } from "node:url";

import { Client } from "@fluxerjs/core";

import type { Conflux } from "../core/conflux.js";

function isFluxerClient(value: unknown): value is Client {
  if (value instanceof Client) {
    return true;
  }
  if (!value || typeof value !== "object") {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.login === "function" &&
    typeof candidate.on === "function" &&
    typeof candidate.once === "function"
  );
}

/**
 * Resolved exports loaded from a bot's entry module.
 */
export type EntryModule = {
  /** Fluxer `Client` instance exported as `client` or `default`. */
  client: Client;
  /** Optional `configure(conflux)` lifecycle hook. */
  configure?: (conflux: Conflux) => void | Promise<void>;
};

/**
 * Dynamically imports and validates the bot entry module at `entryPath`.
 *
 * @param entryPath - Absolute path to the compiled or source entry module.
 * @returns The validated `client` and optional `configure` hook.
 * @throws Error if the module does not export a valid Fluxer `Client` or if `configure` is not a function.
 */
export async function loadEntryModule(entryPath: string): Promise<EntryModule> {
  const entryModule = await import(pathToFileURL(entryPath).href);
  const namedExport = entryModule.client;
  let client: Client | null = null;
  if (isFluxerClient(namedExport)) {
    client = namedExport;
  } else if (isFluxerClient(entryModule.default)) {
    client = entryModule.default;
  }
  if (!client) {
    throw new Error(
      `Conflux entry must export a @fluxerjs/core Client as named export \`client\` or as default export: ${entryPath}`,
    );
  }
  const configure = entryModule.configure;
  if (configure !== undefined && typeof configure !== "function") {
    throw new Error(`Conflux entry export \`configure\` must be a function: ${entryPath}`);
  }
  return { client, configure };
}

/**
 * Loads the bot entry module and returns only its Fluxer `Client` instance.
 *
 * @param entryPath - Absolute path to the bot entry module.
 * @returns The exported Fluxer `Client` instance.
 */
export async function loadEntryClient(entryPath: string): Promise<Client> {
  const entry = await loadEntryModule(entryPath);
  return entry.client;
}
