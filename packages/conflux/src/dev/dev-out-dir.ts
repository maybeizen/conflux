import { join } from "node:path";

/**
 * Relative directory name used for Conflux development builds and cache files.
 */
export const CONFLUX_DEV_OUT_DIR = ".conflux";

/**
 * Resolves the absolute `.conflux` output directory path for a project.
 *
 * @param projectRoot - Project root directory.
 * @returns Absolute path to `<projectRoot>/.conflux`.
 */
export function resolveDevOutDir(projectRoot: string): string {
  return join(projectRoot, CONFLUX_DEV_OUT_DIR);
}
