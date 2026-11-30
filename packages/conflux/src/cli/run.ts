import { runBuildCommand } from "./build-cmd.js";
import { runCheckCommand } from "./check-cmd.js";
import { runDevCommand } from "./dev-cmd.js";
import { CONFLUX_VERSION, runInfoCommand } from "./info-cmd.js";
import { CLI_USAGE, parseArgs } from "./parse-args.js";
import { runStartCommand } from "./start-cmd.js";

/**
 * Dispatches the Conflux CLI for the provided argument vector.
 *
 * @param argv - CLI arguments (defaults to `process.argv.slice(2)`).
 * @returns Process exit code (`0` on success, `1` on unknown command).
 */
export async function runCli(argv: string[] = process.argv.slice(2)): Promise<number> {
  const parsed = parseArgs(argv);
  if (parsed.version) {
    console.log(CONFLUX_VERSION);
    return 0;
  }
  if (parsed.help) {
    console.log(CLI_USAGE);
    return 0;
  }

  const projectRoot = parsed.root ?? undefined;
  switch (parsed.command) {
    case "build":
      await runBuildCommand({
        root: projectRoot,
        outDir: parsed.outDir ?? undefined,
        minify: parsed.minify,
        sourcemap: parsed.sourcemap,
      });
      return 0;
    case "start":
      await runStartCommand(projectRoot);
      return 0;
    case "check":
      await runCheckCommand({ root: projectRoot, verbose: parsed.verbose });
      return 0;
    case "info":
      await runInfoCommand(projectRoot);
      return 0;
    case "dev":
    case "run":
    case null:
      runDevCommand(projectRoot);
      return 0;
    default:
      console.error(`Unknown command: ${parsed.command}\n`);
      console.error(CLI_USAGE);
      return 1;
  }
}

/* v8 ignore start */
if (process.env.VITEST === undefined) {
  runCli()
    .then((exitCode) => {
      if (exitCode !== 0) {
        process.exit(exitCode);
      }
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error(message);
      process.exit(1);
    });
}
/* v8 ignore stop */
