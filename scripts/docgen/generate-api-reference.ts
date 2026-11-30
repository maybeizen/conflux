import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { processGeneratedApiDocs, type SidebarEntry, toPosixPath } from "./helpers.ts";

/**
 * Options for running the TypeDoc API reference generator.
 */
export type GenerateApiReferenceOptions = {
  /** Absolute path to the repository root. Defaults to two directories above this script. */
  root?: string;
};

/**
 * Generates Markdown API reference pages for `@confluxjs/conflux` via TypeDoc and builds
 * the grouped VitePress sidebar manifest.
 *
 * @param options - Optional directory overrides.
 * @returns The list of generated sidebar entries.
 */
export function generateApiReference(options: GenerateApiReferenceOptions = {}): SidebarEntry[] {
  const root = options.root ?? join(dirname(fileURLToPath(import.meta.url)), "../..");
  const entry = toPosixPath(join(root, "packages/conflux/src/entries/index.ts"));
  const tsconfig = toPosixPath(join(root, "packages/conflux/tsconfig.json"));
  const websiteRoot = join(root, "apps/website");
  const outDir = join(websiteRoot, "api");
  const groupedSidebarPath = join(websiteRoot, ".vitepress/data/api-sidebar-grouped.json");

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  const run = spawnSync(
    "pnpm",
    [
      "exec",
      "typedoc",
      "--entryPoints",
      entry,
      "--tsconfig",
      tsconfig,
      "--plugin",
      "typedoc-plugin-markdown",
      "--out",
      outDir,
      "--readme",
      "none",
      "--excludePrivate",
      "--excludeInternal",
      "--hidePageHeader",
      "--hideBreadcrumbs",
    ],
    { cwd: root, stdio: "inherit" },
  );

  if (run.status !== 0) {
    process.exit(run.status ?? 1);
  }

  const sidebar = processGeneratedApiDocs({
    websiteRoot,
    outDir,
    groupedSidebarPath,
  });

  console.log(`Wrote ${sidebar.length} API pages to ${relative(root, outDir)}`);
  return sidebar;
}

const isMainModule =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  generateApiReference();
}
