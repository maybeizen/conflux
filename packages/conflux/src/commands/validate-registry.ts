import type { DiscoveredCommandPaths } from "./discover-paths.js";
import type { LoadedCommand } from "./types.js";

/**
 * Ensures at most one `+global-middleware` module exists under `commandsDir`.
 *
 * @param discovered - Discovered command and middleware paths.
 * @param commandsDir - Root commands directory (used in error diagnostics).
 * @throws Error if more than one global middleware file is discovered.
 */
export function validateDiscoveredMiddleware(
  discovered: DiscoveredCommandPaths,
  commandsDir: string,
): void {
  if (discovered.globalMiddlewarePaths.length > 1) {
    throw new Error(
      `Only one +global-middleware module is allowed under ${commandsDir}. Found: ${discovered.globalMiddlewarePaths.join(", ")}`,
    );
  }
}

/**
 * Validates that every command trigger name and alias is non-empty and unique.
 *
 * @param commands - Loaded commands to validate.
 * @param caseSensitive - Whether trigger uniqueness is checked case-sensitively (default `false`).
 * @throws Error if any trigger is empty/whitespace or collides with another command.
 */
export function validateCommandTriggers(commands: LoadedCommand[], caseSensitive = false): void {
  const triggerOwners = new Map<string, string>();
  for (const command of commands) {
    const triggers = [command.data.name, ...(command.data.aliases ?? [])];
    for (const trigger of triggers) {
      if (!trigger || !trigger.trim()) {
        throw new Error(`Command at ${command.filePath} has an empty trigger name or alias`);
      }
      const key = caseSensitive ? trigger : trigger.toLowerCase();
      const existing = triggerOwners.get(key);
      if (existing) {
        throw new Error(
          `Duplicate command trigger "${trigger}" in ${command.filePath} (already used by ${existing})`,
        );
      }
      triggerOwners.set(key, command.filePath);
    }
  }
}
