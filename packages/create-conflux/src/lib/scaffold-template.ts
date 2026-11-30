import { cp, readFile, rename, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

import { getDefaultTemplateRoot } from "./paths.js";

/**
 * Copies the bundled Conflux v2 default template into `targetDir` and sets `package.json`'s `name` field.
 *
 * @param targetDir - Destination directory for the scaffolded project.
 * @param packageName - Valid npm package name to write into the generated `package.json`.
 * @returns A promise that resolves when template files have been copied and `package.json` updated.
 * @throws \{Error\} Thrown if the template directory cannot be located or filesystem operations fail.
 * @remarks
 * Any `.env` file present in the template directory is excluded so secrets are never copied into new projects.
 * The template's `_gitignore` file (named with a leading underscore so `npm pack` preserves it in published tarballs) is renamed to `.gitignore` in `targetDir`.
 */
export async function scaffoldTemplate(targetDir: string, packageName: string): Promise<void> {
  const templateRoot = getDefaultTemplateRoot();
  await cp(templateRoot, targetDir, {
    recursive: true,
    filter(src) {
      return basename(src) !== ".env";
    },
  });
  await rename(join(targetDir, "_gitignore"), join(targetDir, ".gitignore"));
  const packageJsonPath = join(targetDir, "package.json");
  const raw = await readFile(packageJsonPath, "utf8");
  const pkg = JSON.parse(raw) as { name: string };
  pkg.name = packageName;
  await writeFile(packageJsonPath, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");
}
