import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { resolveConfluxConfig } from "../src/config/defaults.js";
import {
  loadProjectEnv,
  parseEnvContent,
  redactSecrets,
  resolveBotToken,
  TOKEN_ENV_CANDIDATES,
} from "../src/env/index.js";

describe("env & security", () => {
  const tempDirs: string[] = [];
  const envBackup: Record<string, string | undefined> = {};
  const trackedKeys = [
    "TEST_CONFLUX_A",
    "TEST_CONFLUX_B",
    "TEST_CONFLUX_C",
    "TEST_CONFLUX_SHELL",
    "CUSTOM_BOT_TOKEN",
    ...TOKEN_ENV_CANDIDATES,
  ];

  function saveEnv(): void {
    for (const key of trackedKeys) {
      if (!(key in envBackup)) {
        envBackup[key] = process.env[key];
      }
    }
  }

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
    for (const key of trackedKeys) {
      if (key in envBackup) {
        if (envBackup[key] === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = envBackup[key];
        }
        delete envBackup[key];
      } else {
        delete process.env[key];
      }
    }
  });

  it("parses quoted values, escapes, exports, inline comments, and ignores invalid lines", () => {
    const parsed = parseEnvContent(`
      # full line comment
      NO_EQUALS_LINE
      =MISSING_KEY
      123INVALID=nope
      PLAIN=hello # trailing comment
      HASH_IN_VAL=foo#bar
      export EXPORTED="line1\\nline2\\r\\t\\"quoted\\"\\\\"
      LITERAL_BACKSLASH_N="\\\\n"
      UNCLOSED_DOUBLE="abc
      SINGLE='keep # hash'
      UNCLOSED_SINGLE='xyz
      export\tTAB_EXPORT=ok
      EMPTY=
      ONLY_COMMENT=# ignored
    `);
    expect(parsed).toEqual({
      PLAIN: "hello",
      HASH_IN_VAL: "foo#bar",
      EXPORTED: 'line1\nline2\r\t"quoted"\\',
      LITERAL_BACKSLASH_N: "\\n",
      UNCLOSED_DOUBLE: "abc",
      SINGLE: "keep # hash",
      UNCLOSED_SINGLE: "xyz",
      TAB_EXPORT: "ok",
      EMPTY: "",
      ONLY_COMMENT: "",
    });
  });

  it("applies standard precedence: shell > .env.<mode>.local > .env.local > .env.<mode> > .env", () => {
    saveEnv();
    const dir = mkdtempSync(join(tmpdir(), "conflux-env-"));
    tempDirs.push(dir);

    writeFileSync(
      join(dir, ".env"),
      "TEST_CONFLUX_A=from-env\nTEST_CONFLUX_B=from-env\nTEST_CONFLUX_C=from-env\nTEST_CONFLUX_SHELL=from-env\n",
    );
    writeFileSync(join(dir, ".env.test"), "TEST_CONFLUX_B=from-mode\nTEST_CONFLUX_C=from-mode\n");
    writeFileSync(
      join(dir, ".env.local"),
      "TEST_CONFLUX_B=from-local\nTEST_CONFLUX_SHELL=from-local\n",
    );
    writeFileSync(join(dir, ".env.test.local"), "TEST_CONFLUX_C=from-mode-local\n");
    process.env.TEST_CONFLUX_SHELL = "from-shell";

    const loaded = loadProjectEnv(dir, { mode: "test" });
    expect(loaded).toHaveLength(4);
    expect(process.env.TEST_CONFLUX_A).toBe("from-env");
    expect(process.env.TEST_CONFLUX_B).toBe("from-local");
    expect(process.env.TEST_CONFLUX_C).toBe("from-mode-local");
    expect(process.env.TEST_CONFLUX_SHELL).toBe("from-shell");
  });

  it("supports custom file lists, empty mode, and missing files", () => {
    saveEnv();
    const dir = mkdtempSync(join(tmpdir(), "conflux-env-custom-"));
    tempDirs.push(dir);

    writeFileSync(join(dir, ".env.custom"), "TEST_CONFLUX_A=custom-val\n");
    const loaded = loadProjectEnv(dir, { files: [".env.missing", ".env.custom"] });
    expect(loaded).toEqual([join(dir, ".env.custom")]);
    expect(process.env.TEST_CONFLUX_A).toBe("custom-val");

    const emptyLoaded = loadProjectEnv(dir, { mode: "" });
    expect(emptyLoaded).toEqual([]);
  });

  it("redacts sensitive tokens from error strings and skips short/missing secrets", () => {
    const secret = "flx_super_secret_token_12345";
    const text = `Auth failed for token ${secret} (retry ${secret})`;
    expect(redactSecrets(text, [secret, "ab", undefined, "not-present-secret"])).toBe(
      "Auth failed for token [REDACTED] (retry [REDACTED])",
    );
  });

  it("resolves token from config.token, config.env, and candidate env vars while ignoring whitespace", () => {
    saveEnv();
    for (const candidate of TOKEN_ENV_CANDIDATES) {
      delete process.env[candidate];
    }

    const directCfg = resolveConfluxConfig({ token: "  direct-token  " }, "/tmp");
    expect(resolveBotToken(directCfg)).toBe("direct-token");

    process.env.CUSTOM_BOT_TOKEN = "  named-token ";
    const namedCfg = resolveConfluxConfig({ token: "   ", env: "CUSTOM_BOT_TOKEN" }, "/tmp");
    expect(resolveBotToken(namedCfg)).toBe("named-token");

    process.env.CUSTOM_BOT_TOKEN = "   ";
    expect(() => resolveBotToken(namedCfg)).toThrow(/CUSTOM_BOT_TOKEN/);

    process.env.CONFLUX_BOT_TOKEN = "candidate-token";
    const defaultCfg = resolveConfluxConfig({}, "/tmp");
    expect(resolveBotToken(defaultCfg)).toBe("candidate-token");

    delete process.env.CONFLUX_BOT_TOKEN;
    expect(() => resolveBotToken(defaultCfg)).toThrow(/No bot token found/);
  });
});
