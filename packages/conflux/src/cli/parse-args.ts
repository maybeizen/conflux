/**
 * Parsed command-line arguments returned by {@link parseArgs}.
 */
export type ParsedCliArgs = {
  /** Positional subcommand name (e.g. `"dev"`, `"build"`, `"start"`, `"check"`, `"info"`), or `null`. */
  command: string | null;
  /** Project root directory override from `-r`/`--root`, or `null`. */
  root: string | null;
  /** Build output directory override from `-o`/`--out-dir`, or `null`. */
  outDir: string | null;
  /** Explicit minification toggle (`--minify` / `--no-minify`), or `undefined`. */
  minify: boolean | undefined;
  /** Explicit source map toggle (`--sourcemap` / `--no-sourcemap`), or `undefined`. */
  sourcemap: boolean | undefined;
  /** Whether `-h` or `--help` was passed. */
  help: boolean;
  /** Whether `-v` or `--version` was passed. */
  version: boolean;
  /** Whether `--verbose` was passed. */
  verbose: boolean;
};

/**
 * Parses `conflux` CLI arguments into a structured {@link ParsedCliArgs} object.
 *
 * @param argv - Raw argument array (typically `process.argv.slice(2)`).
 * @returns Structured CLI flags and subcommand.
 */
export function parseArgs(argv: string[]): ParsedCliArgs {
  let command: string | null = null;
  let root: string | null = null;
  let outDir: string | null = null;
  let minify: boolean | undefined;
  let sourcemap: boolean | undefined;
  let help = false;
  let version = false;
  let verbose = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === "--help" || arg === "-h") {
      help = true;
      continue;
    }
    if (arg === "--version" || arg === "-v") {
      version = true;
      continue;
    }
    if (arg === "--verbose") {
      verbose = true;
      continue;
    }
    if (arg === "--no-minify") {
      minify = false;
      continue;
    }
    if (arg === "--minify") {
      minify = true;
      continue;
    }
    if (arg === "--sourcemap") {
      sourcemap = true;
      continue;
    }
    if (arg === "--no-sourcemap") {
      sourcemap = false;
      continue;
    }
    if ((arg === "--root" || arg === "-r") && argv[i + 1] && !argv[i + 1]!.startsWith("-")) {
      root = argv[i + 1] ?? null;
      i += 1;
      continue;
    }
    if (arg.startsWith("--root=")) {
      root = arg.slice("--root=".length) || null;
      continue;
    }
    if ((arg === "--out-dir" || arg === "-o") && argv[i + 1] && !argv[i + 1]!.startsWith("-")) {
      outDir = argv[i + 1] ?? null;
      i += 1;
      continue;
    }
    if (arg.startsWith("--out-dir=")) {
      outDir = arg.slice("--out-dir=".length) || null;
      continue;
    }
    if (!arg.startsWith("-") && !command) {
      command = arg;
    }
  }

  return { command, root, outDir, minify, sourcemap, help, version, verbose };
}

/**
 * Formatted help text displayed for `conflux --help` and invalid commands.
 */
export const CLI_USAGE = `Usage: conflux <command> [options]

Commands:
  dev       Bundle to .conflux/, watch files, and restart on change
  build     Production bundle to outDir with manifest & validation
  start     Run the bot in production (uses built output when present)
  check     Validate config, env/token, commands, middleware, and events
  info      Display environment, config, and discovered module summary
  run       Alias for dev

Options:
  -r, --root <dir>     Project root directory (default: cwd)
  -o, --out-dir <dir>  Override build output directory
  --no-minify          Disable minification during build
  --sourcemap          Emit source maps during build
  --verbose            Show verbose diagnostic output
  -h, --help           Show this help message
  -v, --version        Show Conflux CLI version`;
