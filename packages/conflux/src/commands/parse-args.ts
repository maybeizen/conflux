import type { CommandArgDef, CommandArgsSchema } from "./types.js";

const MAX_TOKENS = 256;
const MAX_INPUT_LENGTH = 8192;

/**
 * Tokenizes a raw argument string, supporting single and double quotes with backslash escaping.
 *
 * @remarks
 * Input length is capped at 8,192 characters and output is capped at 256 tokens
 * to protect against oversized payloads.
 *
 * @param input - Raw argument text following the command prefix.
 * @returns Ordered array of parsed string tokens.
 */
export function tokenizeArgs(input: string): string[] {
  const safeInput = input.length > MAX_INPUT_LENGTH ? input.slice(0, MAX_INPUT_LENGTH) : input;
  const tokens: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  let inToken = false;

  for (let i = 0; i < safeInput.length; i += 1) {
    const ch = safeInput[i]!;
    if (quote !== null) {
      if (ch === "\\" && i + 1 < safeInput.length) {
        current += safeInput[i + 1]!;
        i += 1;
        continue;
      }
      if (ch === quote) {
        quote = null;
        continue;
      }
      current += ch;
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      inToken = true;
      continue;
    }

    if (/\s/.test(ch)) {
      if (inToken) {
        tokens.push(current);
        current = "";
        inToken = false;
        if (tokens.length >= MAX_TOKENS) {
          break;
        }
      }
      continue;
    }

    current += ch;
    inToken = true;
  }

  if (inToken && tokens.length < MAX_TOKENS) {
    tokens.push(current);
  }

  return tokens;
}

/**
 * Discriminated union returned by {@link parseCommandArgs}.
 */
export type ParseCommandArgsResult =
  { ok: true; values: Record<string, unknown> } | { ok: false; argName: string; error: string };

const TRUE_VALUES = new Set(["true", "1", "yes", "y", "on"]);
const FALSE_VALUES = new Set(["false", "0", "no", "n", "off"]);

function parseSingleValue(
  name: string,
  raw: string,
  def: CommandArgDef,
): { ok: true; value: unknown } | { ok: false; error: string } {
  switch (def.type) {
    case "string":
    case "rest": {
      if (def.min !== undefined && raw.length < def.min) {
        return { ok: false, error: `Argument "${name}" must be at least ${def.min} characters` };
      }
      if (def.max !== undefined && raw.length > def.max) {
        return { ok: false, error: `Argument "${name}" must be at most ${def.max} characters` };
      }
      return { ok: true, value: raw };
    }
    case "number":
    case "integer": {
      if (raw.trim().length === 0) {
        return { ok: false, error: `Argument "${name}" must be a valid ${def.type}` };
      }
      const num = Number(raw);
      if (!Number.isFinite(num)) {
        return { ok: false, error: `Argument "${name}" must be a valid ${def.type}` };
      }
      if (def.type === "integer" && !Number.isInteger(num)) {
        return { ok: false, error: `Argument "${name}" must be an integer` };
      }
      if (def.min !== undefined && num < def.min) {
        return { ok: false, error: `Argument "${name}" must be >= ${def.min}` };
      }
      if (def.max !== undefined && num > def.max) {
        return { ok: false, error: `Argument "${name}" must be <= ${def.max}` };
      }
      return { ok: true, value: num };
    }
    case "boolean": {
      const lower = raw.toLowerCase();
      if (TRUE_VALUES.has(lower)) return { ok: true, value: true };
      if (FALSE_VALUES.has(lower)) return { ok: true, value: false };
      return { ok: false, error: `Argument "${name}" must be a boolean (true/false)` };
    }
    case "choice": {
      const choices = def.choices ?? [];
      const match = choices.find((c) => c.toLowerCase() === raw.toLowerCase());
      if (match === undefined) {
        return {
          ok: false,
          error: `Argument "${name}" must be one of: ${choices.join(", ")}`,
        };
      }
      return { ok: true, value: match };
    }
  }
}

/**
 * Parses and validates positional arguments against a declarative {@link CommandArgsSchema}.
 *
 * @param rawArgs - Tokenized positional arguments.
 * @param schema - Optional declarative argument schema.
 * @returns A {@link ParseCommandArgsResult} containing either parsed `values` or the first validation error.
 */
export function parseCommandArgs(
  rawArgs: string[],
  schema: CommandArgsSchema | undefined,
): ParseCommandArgsResult {
  if (!schema) {
    return { ok: true, values: {} };
  }

  const values: Record<string, unknown> = {};
  const entries = Object.entries(schema);

  for (let i = 0; i < entries.length; i += 1) {
    const [name, def] = entries[i]!;
    const raw = def.type === "rest" ? rawArgs.slice(i).join(" ") : rawArgs[i];

    if (raw === undefined || raw === "") {
      if (def.default !== undefined) {
        values[name] = def.default;
        continue;
      }
      if (def.required) {
        return { ok: false, argName: name, error: `Missing required argument "${name}"` };
      }
      values[name] = undefined;
      continue;
    }

    const parsed = parseSingleValue(name, raw, def);
    if (!parsed.ok) {
      return { ok: false, argName: name, error: parsed.error };
    }
    values[name] = parsed.value;
    if (def.type === "rest") {
      break;
    }
  }

  return { ok: true, values };
}
