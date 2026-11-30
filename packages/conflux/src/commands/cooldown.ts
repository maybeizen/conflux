import type { CooldownConfig, CooldownScope } from "../config/types.js";

/**
 * Pluggable cooldown storage interface (defaults to {@link MemoryCooldownStore}).
 */
export interface CooldownStore {
  /**
   * Returns the remaining cooldown in milliseconds, or `0` if not on cooldown.
   *
   * @param key - Scoped cooldown key.
   * @param now - Optional reference timestamp in milliseconds (defaults to `Date.now()`).
   * @returns Remaining cooldown duration in milliseconds.
   */
  getRemaining(key: string, now?: number): number | Promise<number>;
  /**
   * Records a cooldown expiration for `key` lasting `durationMs` milliseconds.
   *
   * @param key - Scoped cooldown key.
   * @param durationMs - Cooldown duration in milliseconds.
   * @param now - Optional reference timestamp in milliseconds (defaults to `Date.now()`).
   */
  set(key: string, durationMs: number, now?: number): void | Promise<void>;
  /**
   * Clears a single cooldown key, or all entries when `key` is omitted.
   *
   * @param key - Optional scoped cooldown key to remove.
   */
  clear(key?: string): void | Promise<void>;
}

/**
 * In-memory cooldown store with bounded capacity and lazy/periodic pruning to prevent unbounded growth.
 */
export class MemoryCooldownStore implements CooldownStore {
  private readonly entries = new Map<string, number>();
  private readonly maxEntries: number;

  /**
   * Creates a new {@link MemoryCooldownStore}.
   *
   * @param maxEntries - Maximum number of entries retained in memory (clamped to at least `1`, default `10_000`).
   */
  constructor(maxEntries = 10_000) {
    this.maxEntries = Math.max(1, Math.floor(maxEntries));
  }

  /**
   * Returns remaining cooldown time in milliseconds, lazily removing expired entries.
   *
   * @param key - Scoped cooldown key.
   * @param now - Reference timestamp in milliseconds (defaults to `Date.now()`).
   * @returns Remaining milliseconds, or `0` when not on cooldown.
   */
  getRemaining(key: string, now = Date.now()): number {
    const expiresAt = this.entries.get(key);
    if (expiresAt === undefined) {
      return 0;
    }
    const remaining = expiresAt - now;
    if (remaining <= 0) {
      this.entries.delete(key);
      return 0;
    }
    return remaining;
  }

  /**
   * Stores a cooldown entry, pruning expired entries or evicting the oldest key if capacity is reached.
   *
   * @param key - Scoped cooldown key.
   * @param durationMs - Cooldown duration in milliseconds (non-positive or non-finite values are ignored).
   * @param now - Reference timestamp in milliseconds (defaults to `Date.now()`).
   */
  set(key: string, durationMs: number, now = Date.now()): void {
    if (!Number.isFinite(durationMs) || durationMs <= 0) {
      return;
    }
    if (this.entries.has(key)) {
      this.entries.delete(key);
    } else if (this.entries.size >= this.maxEntries) {
      this.prune(now);
      if (this.entries.size >= this.maxEntries) {
        const oldestKey = this.entries.keys().next().value;
        if (oldestKey !== undefined) {
          this.entries.delete(oldestKey);
        }
      }
    }
    this.entries.set(key, now + durationMs);
  }

  /**
   * Removes a single cooldown entry or clears all entries when `key` is omitted.
   *
   * @param key - Optional cooldown key to clear.
   */
  clear(key?: string): void {
    if (key === undefined) {
      this.entries.clear();
      return;
    }
    this.entries.delete(key);
  }

  /**
   * Removes all entries that have expired at or before `now`.
   *
   * @param now - Reference timestamp in milliseconds (defaults to `Date.now()`).
   * @returns The number of expired entries removed.
   */
  prune(now = Date.now()): number {
    let removed = 0;
    for (const [key, expiresAt] of this.entries) {
      if (expiresAt <= now) {
        this.entries.delete(key);
        removed += 1;
      }
    }
    return removed;
  }
}

/**
 * Normalizes a numeric or object cooldown definition into a `{ duration, scope }` pair.
 *
 * @param cooldown - Cooldown duration in milliseconds, {@link CooldownConfig}, or `undefined`.
 * @returns Normalized cooldown settings, or `null` if disabled or non-positive.
 */
export function normalizeCooldown(
  cooldown: number | CooldownConfig | undefined,
): { duration: number; scope: CooldownScope } | null {
  if (cooldown === undefined) {
    return null;
  }
  if (typeof cooldown === "number") {
    return Number.isFinite(cooldown) && cooldown > 0 ? { duration: cooldown, scope: "user" } : null;
  }
  return Number.isFinite(cooldown.duration) && cooldown.duration > 0
    ? { duration: cooldown.duration, scope: cooldown.scope ?? "user" }
    : null;
}

/**
 * Builds a deterministic storage key for a command cooldown based on its scope.
 *
 * @param commandKey - Canonical command or `command:subcommand` identifier.
 * @param scope - Cooldown rate-limiting scope.
 * @param ids - Contextual user, channel, and optional guild IDs.
 * @returns Scoped cooldown storage key.
 */
export function buildCooldownKey(
  commandKey: string,
  scope: CooldownScope,
  ids: { userId: string; channelId: string; guildId?: string | null },
): string {
  switch (scope) {
    case "user":
      return `${commandKey}:u:${ids.userId}`;
    case "channel":
      return `${commandKey}:c:${ids.channelId}`;
    case "guild":
      return `${commandKey}:g:${ids.guildId ?? ids.channelId}`;
    case "global":
      return `${commandKey}:global`;
  }
}
