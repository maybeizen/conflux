import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { runCreateConflux } from "../src/index.js";
import { getDefaultTemplateRoot, getPackageVersion } from "../src/lib/paths.js";
import { scaffoldTemplate } from "../src/lib/scaffold-template.js";
import { writeEnvFiles } from "../src/lib/write-env.js";

describe("create-conflux core utilities", () => {
  const tempDirs: string[] = [];

  function makeTempDir(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("exports runCreateConflux from package entrypoint", () => {
    expect(typeof runCreateConflux).toBe("function");
  });

  it("resolves the bundled default template directory", () => {
    const root = getDefaultTemplateRoot();
    expect(statSync(join(root, "package.json")).isFile()).toBe(true);
    expect(statSync(join(root, "conflux.config.ts")).isFile()).toBe(true);
  });

  it("throws when template directory cannot be located from a custom baseDir", () => {
    const dir = makeTempDir("create-conflux-missing-tpl-");
    expect(() => getDefaultTemplateRoot(dir)).toThrow(/Conflux template directory not found/);
  });

  it("reads the package version from package.json and falls back when unreadable", () => {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
      version: string;
    };
    expect(getPackageVersion()).toBe(pkg.version);

    const emptyRoot = makeTempDir("create-conflux-ver-");
    const nested = join(emptyRoot, "a", "b");
    mkdirSync(nested, { recursive: true });
    expect(getPackageVersion(nested)).toBe("2.0.0");

    writeFileSync(join(emptyRoot, "a", "package.json"), "{invalid-json", "utf8");
    expect(getPackageVersion(nested)).toBe("2.0.0");

    writeFileSync(join(emptyRoot, "a", "package.json"), JSON.stringify({ version: "3.1.4" }));
    expect(getPackageVersion(nested)).toBe("3.1.4");
  });

  it("writes .env with 0600 permissions, creates .env.example, and strips newlines from tokens", async () => {
    const dir = makeTempDir("create-conflux-env-");

    await writeEnvFiles(dir, "secret-token\r\nINJECTED=1");
    expect(readFileSync(join(dir, ".env.example"), "utf8")).toBe("FLUXER_BOT_TOKEN=\n");
    expect(readFileSync(join(dir, ".env"), "utf8")).toBe(
      "FLUXER_BOT_TOKEN=secret-tokenINJECTED=1\n",
    );

    if (process.platform !== "win32") {
      const mode = statSync(join(dir, ".env")).mode & 0o777;
      expect(mode).toBe(0o600);
    }
  });

  it("preserves existing .env.example and skips creating .env when token is empty or whitespace-only", async () => {
    const dir = makeTempDir("create-conflux-env-empty-");
    writeFileSync(join(dir, ".env.example"), "FLUXER_BOT_TOKEN=custom\n", "utf8");

    await writeEnvFiles(dir, "  \r\n  ");
    expect(readFileSync(join(dir, ".env.example"), "utf8")).toBe("FLUXER_BOT_TOKEN=custom\n");
    expect(() => statSync(join(dir, ".env"))).toThrow();
  });

  it("scaffolds v2 default template with updated package name and gitignore rules", async () => {
    const dir = makeTempDir("create-conflux-tpl-");

    await scaffoldTemplate(dir, "awesome-fluxer-bot");
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as {
      name: string;
      dependencies: Record<string, string>;
    };
    expect(pkg.name).toBe("awesome-fluxer-bot");
    expect(pkg.dependencies["@confluxjs/conflux"]).toBe("^2.0.0");

    const gitignore = readFileSync(join(dir, ".gitignore"), "utf8");
    expect(gitignore).toContain(".env.local");
    expect(gitignore).toContain(".env.*.local");
    expect(() => statSync(join(dir, "_gitignore"))).toThrow();
  });
});
