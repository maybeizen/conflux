import type { ResolvedConfluxConfig } from "../config/types.js";

/**
 * Default environment variable names checked in order when resolving the bot token.
 */
export const TOKEN_ENV_CANDIDATES = ["FLUXER_BOT_TOKEN", "CONFLUX_BOT_TOKEN", "BOT_TOKEN"] as const;

function nonEmptyToken(value: string | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Resolves the Fluxer bot authentication token from configuration or environment variables.
 *
 * @remarks
 * Resolution order:
 * 1. Explicit `config.token`
 * 2. Named environment variable `config.env`
 * 3. First non-empty variable in {@link TOKEN_ENV_CANDIDATES}
 *
 * Whitespace-only values are treated as unset.
 *
 * @param config - Resolved Conflux configuration.
 * @returns The trimmed non-empty bot token.
 * @throws Error if no non-empty token can be resolved.
 */
export function resolveBotToken(config: ResolvedConfluxConfig): string {
  const direct = nonEmptyToken(config.token);
  if (direct) {
    return direct;
  }
  if (config.env) {
    const fromNamed = nonEmptyToken(process.env[config.env]);
    if (fromNamed) {
      return fromNamed;
    }
    throw new Error(
      `Bot token env var "${config.env}" is not set (check .env or your environment)`,
    );
  }
  for (const name of TOKEN_ENV_CANDIDATES) {
    const value = nonEmptyToken(process.env[name]);
    if (value) {
      return value;
    }
  }
  throw new Error(
    `No bot token found. Set one of ${TOKEN_ENV_CANDIDATES.join(", ")} in .env or use token/env in conflux.config`,
  );
}
