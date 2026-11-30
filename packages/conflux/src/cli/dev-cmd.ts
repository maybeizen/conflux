import { runProjectDevWatch } from "../dev/watch-project.js";

/**
 * Executes the `conflux dev` CLI command, logging fatal startup errors and exiting with code `1`.
 *
 * @param root - Optional project root directory.
 */
export function runDevCommand(root?: string): void {
  runProjectDevWatch(root).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    process.exit(1);
  });
}
