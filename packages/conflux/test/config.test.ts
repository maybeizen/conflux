import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { resolvePrefixList, validateConfluxConfig } from "../src/config/defaults.js";
import {
  CONFIG_FILENAMES,
  defineConfig,
  findConfigPath,
  loadConfluxConfig,
  resolveConfluxConfig,
} from "../src/config/index.js";
import { defineConfig as entryDefineConfig } from "../src/entries/config.js";

describe("config loading & validation", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("exposes config entry helpers and filenames", () => {
    expect(CONFIG_FILENAMES).toContain("conflux.config.ts");
    expect(entryDefineConfig).toBe(defineConfig);
    expect(defineConfig()).toEqual({});
  });

  it("normalizes prefix lists", () => {
    expect(resolvePrefixList()).toEqual(["!"]);
    expect(resolvePrefixList("?")).toEqual(["?"]);
    expect(resolvePrefixList(["!", "", "??"])).toEqual(["!", "??"]);
  });

  it("validates invalid prefix, owners, and defaultCooldown options", () => {
    expect(() => validateConfluxConfig({ prefix: 123 as unknown as string })).toThrow(/`prefix`/);
    expect(() => validateConfluxConfig({ prefix: ["!", 42 as unknown as string] })).toThrow(
      /`prefix`/,
    );
    expect(() => validateConfluxConfig({ owners: "not-array" as unknown as string[] })).toThrow(
      /`owners`/,
    );
    expect(() => validateConfluxConfig({ owners: [123 as unknown as string] })).toThrow(/`owners`/);
    expect(() => validateConfluxConfig({ defaultCooldown: { duration: -1 } })).toThrow(
      /`defaultCooldown\.duration`/,
    );
    expect(() => validateConfluxConfig({ defaultCooldown: { duration: Number.NaN } })).toThrow(
      /`defaultCooldown\.duration`/,
    );
    expect(() =>
      validateConfluxConfig({
        defaultCooldown: { duration: 1000, scope: "invalid" as "user" },
      }),
    ).toThrow(/`defaultCooldown\.scope`/);

    expect(() =>
      validateConfluxConfig({
        prefix: ["!"],
        owners: ["1"],
        defaultCooldown: { duration: 1000, scope: "guild" },
      }),
    ).not.toThrow();
  });

  it("resolves defaults when no config file exists", async () => {
    const dir = mkdtempSync(join(tmpdir(), "conflux-cfg-none-"));
    tempDirs.push(dir);

    expect(findConfigPath(dir)).toBeNull();
    const resolved = await loadConfluxConfig(dir);
    expect(resolved.root).toBe(resolve(dir));
    expect(resolved.entry).toBe(resolve(dir, "src/index.ts"));
    expect(resolved.outDir).toBe(resolve(dir, "dist"));
    expect(resolved.prefix).toEqual(["!"]);
    expect(resolved.mentionPrefix).toBe(false);
    expect(resolved.caseSensitive).toBe(false);
    expect(resolved.owners).toEqual([]);
  });

  it("loads .mjs object, async factory, and pre-resolved configs", async () => {
    const dir1 = mkdtempSync(join(tmpdir(), "conflux-cfg-mjs-"));
    const dir2 = mkdtempSync(join(tmpdir(), "conflux-cfg-fn-"));
    const dir3 = mkdtempSync(join(tmpdir(), "conflux-cfg-resolved-"));
    const dir4 = mkdtempSync(join(tmpdir(), "conflux-cfg-fn-resolved-"));
    tempDirs.push(dir1, dir2, dir3, dir4);

    writeFileSync(
      join(dir1, "conflux.config.mjs"),
      `export default { prefix: "?", mentionPrefix: true, owners: ["u1"] };\n`,
    );
    expect(findConfigPath(dir1)).toBe(resolve(dir1, "conflux.config.mjs"));
    const cfg1 = await loadConfluxConfig(dir1);
    expect(cfg1.prefix).toEqual(["?"]);
    expect(cfg1.mentionPrefix).toBe(true);
    expect(cfg1.owners).toEqual(["u1"]);

    writeFileSync(
      join(dir2, "conflux.config.mjs"),
      `export default async () => ({ prefix: ["$", "!"], caseSensitive: true });\n`,
    );
    const cfg2 = await loadConfluxConfig(dir2);
    expect(cfg2.prefix).toEqual(["$", "!"]);
    expect(cfg2.caseSensitive).toBe(true);

    const preResolved = resolveConfluxConfig({ prefix: "%" }, dir3);
    writeFileSync(
      join(dir3, "conflux.config.mjs"),
      `export default ${JSON.stringify(preResolved)};\n`,
    );
    expect(await loadConfluxConfig(dir3)).toEqual(preResolved);

    writeFileSync(
      join(dir4, "conflux.config.mjs"),
      `export default () => (${JSON.stringify(preResolved)});\n`,
    );
    expect(await loadConfluxConfig(dir4)).toEqual(preResolved);
  });

  it("bundles .ts configs and cleans up temp cache file on success and failure", async () => {
    const dir = mkdtempSync(join(tmpdir(), "conflux-cfg-ts-"));
    tempDirs.push(dir);

    writeFileSync(
      join(dir, "conflux.config.ts"),
      `const p: string = ">"; export default { prefix: p, owners: ["admin"] };\n`,
    );
    const cfg = await loadConfluxConfig(dir);
    expect(cfg.prefix).toEqual([">"]);
    expect(cfg.owners).toEqual(["admin"]);

    const cacheDir = join(dir, ".conflux", ".config-cache");
    expect(existsSync(cacheDir)).toBe(true);
    expect(readdirSync(cacheDir)).toEqual([]);

    // Broken TS config should fail and still leave no orphaned cache files
    writeFileSync(join(dir, "conflux.config.ts"), `export default {{{ broken syntax;\n`);
    await expect(loadConfluxConfig(dir)).rejects.toThrow();
    expect(readdirSync(cacheDir)).toEqual([]);
  });
});
