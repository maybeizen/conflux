/**
 * Redacts sensitive secret values from log messages and stack traces.
 *
 * @remarks
 * Secrets shorter than 4 characters are ignored to avoid corrupting normal log output.
 *
 * @param text - Input text (such as an error message or stack trace) to sanitize.
 * @param secrets - Sensitive values to replace with `[REDACTED]`.
 * @returns The sanitized text with all matching secrets replaced.
 */
export function redactSecrets(text: string, secrets: readonly (string | undefined)[]): string {
  let result = text;
  for (const secret of secrets) {
    if (!secret || secret.length < 4) {
      continue;
    }
    if (result.includes(secret)) {
      result = result.split(secret).join("[REDACTED]");
    }
  }
  return result;
}
