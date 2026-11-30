import pc from "picocolors";

import { type CreateConfluxOptions, runCreateConflux } from "../lib/create-project.js";
import type { PackageManager } from "../lib/detect-package-manager.js";
import { getPackageVersion } from "../lib/paths.js";

const VALID_PMS = new Set<PackageManager>(["pnpm", "npm", "yarn", "bun"]);

/**
 * Structured result returned by {@link parseCreateArgs}.
 */
export type ParsedCreateArgs = {
  /** Whether `-h` or `--help` was supplied. */
  help: boolean;
  /** Whether `-v` or `--version` was supplied. */
  version: boolean;
  /** Scaffolding options extracted from CLI flags and positional arguments. */
  options: CreateConfluxOptions;
};

function parsePackageManagerValue(raw: string | undefined): PackageManager {
  if (!raw) {
    throw new Error('Missing value for "--pm". Expected one of: pnpm, npm, yarn, bun.');
  }
  const candidate = raw as PackageManager;
  if (!VALID_PMS.has(candidate)) {
    throw new Error(`Unknown package manager "${raw}". Expected one of: pnpm, npm, yarn, bun.`);
  }
  return candidate;
}

/**
 * Parses `create-conflux` command-line arguments into structured flags and {@link CreateConfluxOptions}.
 *
 * @param argv - Raw argument array (typically `process.argv.slice(2)`).
 * @returns The parsed {@link ParsedCreateArgs} object.
 * @throws \{Error\} Thrown when `--pm` is provided without a value or with an unsupported package manager name.
 */
export function parseCreateArgs(argv: string[]): ParsedCreateArgs {
  let help = false;
  let version = false;
  let endOfOptions = false;
  const options: CreateConfluxOptions = {};

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (endOfOptions) {
      if (!options.name) {
        options.name = arg;
      }
      continue;
    }
    if (arg === "--") {
      endOfOptions = true;
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      help = true;
      continue;
    }
    if (arg === "--version" || arg === "-v") {
      version = true;
      continue;
    }
    if (arg === "--yes" || arg === "-y") {
      options.yes = true;
      continue;
    }
    if (arg === "--git") {
      options.git = true;
      continue;
    }
    if (arg === "--no-git") {
      options.git = false;
      continue;
    }
    if (arg === "--install") {
      options.install = true;
      continue;
    }
    if (arg === "--no-install") {
      options.install = false;
      continue;
    }
    if (arg === "--pm") {
      options.packageManager = parsePackageManagerValue(argv[i + 1]);
      i += 1;
      continue;
    }
    if (arg.startsWith("--pm=")) {
      options.packageManager = parsePackageManagerValue(arg.slice("--pm=".length));
      continue;
    }
    if (!arg.startsWith("-") && !options.name) {
      options.name = arg;
    }
  }

  return { help, version, options };
}

/**
 * Entry point for the `create-conflux` CLI binary.
 *
 * @param argv - Command-line arguments to parse; defaults to `process.argv.slice(2)`.
 * @returns A promise that settles after invoking `process.exit` with the appropriate exit code.
 */
export async function runCli(argv: string[] = process.argv.slice(2)): Promise<void> {
  let parsed: ParsedCreateArgs;
  try {
    parsed = parseCreateArgs(argv);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    process.exit(1);
    return;
  }

  const { help, version, options } = parsed;

  if (version) {
    console.log(getPackageVersion());
    process.exit(0);
    return;
  }

  if (help) {
    console.log(`Usage: create-conflux [dir-or-name] [options]

Scaffold a new Conflux v2 bot project interactively or non-interactively.

Arguments:
  dir-or-name          Target project directory (e.g. my-bot)

Options:
  -y, --yes            Skip interactive prompts and use defaults
  --pm <manager>       Package manager to use (pnpm, npm, yarn, bun)
  --git / --no-git     Initialize (or skip) a Git repository
  --install / --no-install  Install (or skip) dependencies
  -v, --version        Show CLI version
  -h, --help           Show this help message

Examples:
  ${pc.cyan("pnpm create @confluxjs/create-conflux")}
  ${pc.cyan("pnpm create @confluxjs/create-conflux my-bot --yes")}
  ${pc.cyan("npm create @confluxjs/create-conflux@latest")}
`);
    process.exit(0);
    return;
  }

  try {
    const code = await runCreateConflux(options);
    process.exit(code);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    process.exit(1);
  }
}
