import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  assessOverwriteRisk,
  formatConflictSummary,
  listTemplateRelativeFiles,
  MANUAL_INSTALL_URL,
  manualInstallationHint,
  requiresOverwriteConfirmation,
} from "../src/lib/overwrite-risk.js";

describe("overwrite-risk", () => {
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

  it("lists relative template files recursively, maps _gitignore to .gitignore, and excludes .env", async () => {
    const tpl = makeTempDir("tpl-");
    mkdirSync(join(tpl, "src"), { recursive: true });
    writeFileSync(join(tpl, "package.json"), "{}");
    writeFileSync(join(tpl, "_gitignore"), "node_modules\n");
    writeFileSync(join(tpl, "src", "index.ts"), "");
    writeFileSync(join(tpl, ".env"), "SECRET=1");

    const files = await listTemplateRelativeFiles(tpl);
    expect(files.sort()).toEqual([".gitignore", "package.json", "src/index.ts"]);
  });

  it("assesses non-existent, empty, non-empty, conflicting, and file targets", async () => {
    const tpl = makeTempDir("tpl-");
    writeFileSync(join(tpl, "package.json"), "{}");
    writeFileSync(join(tpl, "conflux.config.ts"), "");

    const missingTarget = join(makeTempDir("parent-"), "does-not-exist");
    const missingRisk = await assessOverwriteRisk(missingTarget, tpl, { writeEnv: true });
    expect(missingRisk).toEqual({
      targetExists: false,
      targetIsFile: false,
      isNonEmpty: false,
      conflictingPaths: [],
      willOverwriteEnv: false,
    });
    expect(requiresOverwriteConfirmation(missingRisk)).toBe(false);

    const emptyTarget = makeTempDir("empty-");
    const emptyRisk = await assessOverwriteRisk(emptyTarget, tpl, { writeEnv: false });
    expect(emptyRisk).toEqual({
      targetExists: true,
      targetIsFile: false,
      isNonEmpty: false,
      conflictingPaths: [],
      willOverwriteEnv: false,
    });
    expect(requiresOverwriteConfirmation(emptyRisk)).toBe(false);

    const conflictTarget = makeTempDir("conflict-");
    writeFileSync(join(conflictTarget, "package.json"), "{}");
    writeFileSync(join(conflictTarget, ".env"), "FLUXER_BOT_TOKEN=old\n");
    const conflictRisk = await assessOverwriteRisk(conflictTarget, tpl, { writeEnv: true });
    expect(conflictRisk).toEqual({
      targetExists: true,
      targetIsFile: false,
      isNonEmpty: true,
      conflictingPaths: ["package.json"],
      willOverwriteEnv: true,
    });
    expect(requiresOverwriteConfirmation(conflictRisk)).toBe(true);

    const noEnvWriteRisk = await assessOverwriteRisk(conflictTarget, tpl, { writeEnv: false });
    expect(noEnvWriteRisk.willOverwriteEnv).toBe(false);

    const fileParent = makeTempDir("file-parent-");
    const fileTarget = join(fileParent, "existing-file");
    writeFileSync(fileTarget, "hello");
    const fileRisk = await assessOverwriteRisk(fileTarget, tpl, { writeEnv: true });
    expect(fileRisk).toEqual({
      targetExists: true,
      targetIsFile: true,
      isNonEmpty: true,
      conflictingPaths: [],
      willOverwriteEnv: false,
    });
    expect(requiresOverwriteConfirmation(fileRisk)).toBe(true);
  });

  it("formats conflict summaries and manual installation hint", () => {
    expect(manualInstallationHint()).toContain(MANUAL_INSTALL_URL);

    expect(
      formatConflictSummary(
        {
          targetExists: true,
          targetIsFile: true,
          isNonEmpty: true,
          conflictingPaths: [],
          willOverwriteEnv: false,
        },
        "/tmp/file",
      ),
    ).toBe("/tmp/file already exists and is not a directory.");

    expect(
      formatConflictSummary(
        {
          targetExists: true,
          targetIsFile: false,
          isNonEmpty: true,
          conflictingPaths: [],
          willOverwriteEnv: false,
        },
        "/tmp/non-empty",
      ),
    ).toContain("Proceeding will clear existing files in this directory before scaffolding.");

    const manyPaths = Array.from({ length: 14 }, (_, i) => `file-${i}.ts`);
    const summary = formatConflictSummary(
      {
        targetExists: true,
        targetIsFile: false,
        isNonEmpty: true,
        conflictingPaths: manyPaths,
        willOverwriteEnv: true,
      },
      "/tmp/many",
    );
    expect(summary).toContain("/tmp/many is not empty.");
    expect(summary).toContain("…and 2 more");
    expect(summary).toContain("An existing .env file would be replaced with your bot token.");

    const singleSummary = formatConflictSummary(
      {
        targetExists: true,
        targetIsFile: false,
        isNonEmpty: true,
        conflictingPaths: ["package.json"],
        willOverwriteEnv: false,
      },
      "/tmp/one",
    );
    expect(singleSummary).toContain("package.json");
    expect(singleSummary).not.toContain("…and");
  });
});
