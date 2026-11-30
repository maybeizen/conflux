import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, parse, resolve } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

const CANCEL_SYMBOL = Symbol("cancel");

const { promptsMock, runGitInitMock, runInstallMock } = vi.hoisted(() => ({
  promptsMock: {
    intro: vi.fn(),
    outro: vi.fn(),
    cancel: vi.fn(),
    note: vi.fn(),
    text: vi.fn(),
    password: vi.fn(),
    confirm: vi.fn(),
    isCancel: vi.fn((val: unknown) => val === CANCEL_SYMBOL),
    log: {
      error: vi.fn(),
      info: vi.fn(),
    },
    tasks: vi.fn(async (tasks: Array<{ title: string; task: () => Promise<void> }>) => {
      for (const item of tasks) {
        await item.task();
      }
    }),
  },
  runGitInitMock: vi.fn(async () => {}),
  runInstallMock: vi.fn(async () => {}),
}));

vi.mock("@clack/prompts", () => promptsMock);
vi.mock("../src/lib/run-git-init.js", () => ({
  runGitInit: runGitInitMock,
}));
vi.mock("../src/lib/run-install.js", () => ({
  runInstall: runInstallMock,
}));

import { isSafeToRemove, runCreateConflux } from "../src/lib/create-project.js";

describe("create-project", () => {
  const tempDirs: string[] = [];

  function makeTempDir(prefix = "create-conflux-proj-"): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    vi.clearAllMocks();
    promptsMock.isCancel.mockImplementation((val: unknown) => val === CANCEL_SYMBOL);
    promptsMock.tasks.mockImplementation(
      async (tasks: Array<{ title: string; task: () => Promise<void> }>) => {
        for (const item of tasks) {
          await item.task();
        }
      },
    );
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  describe("isSafeToRemove", () => {
    it("allows only strict subdirectories inside baseCwd", () => {
      const base = resolve("/tmp/workspace");
      expect(isSafeToRemove(join(base, "my-bot"), base)).toBe(true);
      expect(isSafeToRemove(join(base, "nested", "my-bot"), base)).toBe(true);
      expect(isSafeToRemove(join(base, "..weird-subdir"), base)).toBe(true);

      expect(isSafeToRemove(base, base)).toBe(false);
      expect(isSafeToRemove(join(base, ".."), base)).toBe(false);
      expect(isSafeToRemove(resolve("/tmp/other-workspace"), base)).toBe(false);
      expect(isSafeToRemove(parse(base).root, base)).toBe(false);
      expect(isSafeToRemove(homedir(), parse(homedir()).root)).toBe(false);
    });
  });

  describe("non-interactive mode (--yes)", () => {
    it("scaffolds with defaults, runs git/install when enabled, and handles trailing slash on cwd", async () => {
      const base = makeTempDir();
      const code = await runCreateConflux({
        cwd: `${base}/`,
        yes: true,
        packageManager: "pnpm",
      });

      expect(code).toBe(0);
      const target = join(base, "my-conflux-bot");
      const pkg = JSON.parse(readFileSync(join(target, "package.json"), "utf8")) as {
        name: string;
      };
      expect(pkg.name).toBe("my-conflux-bot");
      expect(runGitInitMock).toHaveBeenCalledWith(target);
      expect(runInstallMock).toHaveBeenCalledWith("pnpm", target);
      expect(promptsMock.outro).toHaveBeenCalledWith(expect.stringContaining("cd my-conflux-bot"));
    });

    it("falls back to default package name when derived directory name is invalid npm name", async () => {
      const base = makeTempDir();
      const code = await runCreateConflux({
        cwd: base,
        name: "Invalid Uppercase Name",
        yes: true,
        git: false,
        install: false,
        packageManager: "npm",
      });

      expect(code).toBe(0);
      const pkg = JSON.parse(
        readFileSync(join(base, "Invalid Uppercase Name", "package.json"), "utf8"),
      ) as { name: string };
      expect(pkg.name).toBe("my-conflux-bot");
      expect(runGitInitMock).not.toHaveBeenCalled();
      expect(runInstallMock).not.toHaveBeenCalled();
    });

    it("falls back to my-conflux-bot when name is whitespace-only", async () => {
      const base = makeTempDir();
      const code = await runCreateConflux({
        cwd: base,
        name: "   ",
        yes: true,
        git: false,
        install: false,
      });
      expect(code).toBe(0);
      expect(existsSync(join(base, "my-conflux-bot", "package.json"))).toBe(true);
    });

    it("aborts when parent directory does not exist", async () => {
      const base = makeTempDir();
      const code = await runCreateConflux({
        cwd: base,
        name: "missing-parent/my-bot",
        yes: true,
      });
      expect(code).toBe(1);
      expect(promptsMock.log.error).toHaveBeenCalledWith(
        expect.stringContaining("Parent directory does not exist"),
      );
    });

    it("aborts when target path is an existing file", async () => {
      const base = makeTempDir();
      writeFileSync(join(base, "my-bot"), "not-a-dir");

      const code = await runCreateConflux({
        cwd: base,
        name: "my-bot",
        yes: true,
      });
      expect(code).toBe(1);
      expect(promptsMock.log.error).toHaveBeenCalledWith(
        expect.stringContaining("exists and is not a directory"),
      );
    });

    it("aborts when target directory is non-empty in non-interactive mode", async () => {
      const base = makeTempDir();
      const target = join(base, "existing-bot");
      mkdirSync(target);
      writeFileSync(join(target, "keep.txt"), "important");

      const code = await runCreateConflux({
        cwd: base,
        name: "existing-bot",
        yes: true,
      });
      expect(code).toBe(1);
      expect(promptsMock.log.error).toHaveBeenCalledWith(
        expect.stringContaining("Aborting in non-interactive mode"),
      );
      expect(existsSync(join(target, "keep.txt"))).toBe(true);
    });
  });

  describe("interactive mode", () => {
    it("runs full interactive flow with validators, bot token, overwrite confirmation, and git/install prompts", async () => {
      const base = makeTempDir();
      const target = join(base, "Bad Name");
      mkdirSync(target);
      writeFileSync(join(target, "stale.txt"), "old");

      promptsMock.text
        .mockImplementationOnce(async (opts: { validate?: (v?: string) => string | undefined }) => {
          expect(opts.validate?.("")).toBe("Directory is required");
          expect(opts.validate?.("   ")).toBe("Directory is required");
          expect(opts.validate?.("Bad Name")).toBeUndefined();
          return "Bad Name";
        })
        .mockImplementationOnce(async (opts: { validate?: (v?: string) => string | undefined }) => {
          expect(opts.validate?.("")).toBe("Name is required");
          expect(opts.validate?.("INVALID NAME")).toBeTruthy();
          expect(opts.validate?.("MyBot")).toBeTruthy();
          expect(opts.validate?.("good-bot")).toBeUndefined();
          return "good-bot";
        });

      promptsMock.password.mockImplementationOnce(
        async (opts: { validate?: (v?: string) => string | undefined }) => {
          expect(opts.validate?.("")).toBeUndefined();
          return "  my-secret-token  ";
        },
      );

      promptsMock.confirm
        .mockResolvedValueOnce(true) // overwrite confirm
        .mockResolvedValueOnce(true) // git init confirm
        .mockResolvedValueOnce(true); // install confirm

      const code = await runCreateConflux({
        cwd: base,
        name: "Bad Name",
        packageManager: "pnpm",
      });

      expect(code).toBe(0);
      expect(existsSync(join(target, "stale.txt"))).toBe(false);
      expect(readFileSync(join(target, ".env"), "utf8")).toBe("FLUXER_BOT_TOKEN=my-secret-token\n");
      const pkg = JSON.parse(readFileSync(join(target, "package.json"), "utf8")) as {
        name: string;
      };
      expect(pkg.name).toBe("good-bot");
      expect(promptsMock.outro).toHaveBeenCalledWith(
        expect.not.stringContaining("Set FLUXER_BOT_TOKEN"),
      );
    });

    it("handles cancellation at each interactive prompt", async () => {
      const base = makeTempDir();

      // 1. Cancel at directory prompt (also exercises default options/cwd)
      promptsMock.text.mockResolvedValueOnce(CANCEL_SYMBOL);
      expect(await runCreateConflux()).toBe(1);
      expect(promptsMock.cancel).toHaveBeenCalledWith("Cancelled");

      // 2. Cancel at package name prompt
      promptsMock.text.mockResolvedValueOnce("Invalid Name").mockResolvedValueOnce(CANCEL_SYMBOL);
      expect(await runCreateConflux({ cwd: base })).toBe(1);

      // 3. Cancel at bot token prompt
      promptsMock.text.mockResolvedValueOnce("valid-bot");
      promptsMock.password.mockResolvedValueOnce(CANCEL_SYMBOL);
      expect(await runCreateConflux({ cwd: base })).toBe(1);

      // 4. Cancel at overwrite confirmation
      const nonEmpty = join(base, "non-empty");
      mkdirSync(nonEmpty);
      writeFileSync(join(nonEmpty, "a.txt"), "1");
      promptsMock.text.mockResolvedValueOnce("non-empty");
      promptsMock.password.mockResolvedValueOnce("");
      promptsMock.confirm.mockResolvedValueOnce(CANCEL_SYMBOL);
      expect(await runCreateConflux({ cwd: base })).toBe(1);
      expect(promptsMock.log.info).toHaveBeenCalledWith(
        expect.stringContaining("manual-installation"),
      );

      // 5. Decline overwrite confirmation
      promptsMock.text.mockResolvedValueOnce("non-empty");
      promptsMock.password.mockResolvedValueOnce("");
      promptsMock.confirm.mockResolvedValueOnce(false);
      expect(await runCreateConflux({ cwd: base })).toBe(1);
      expect(promptsMock.cancel).toHaveBeenCalledWith("Cancelled — no files were changed.");

      // 6. Cancel at git prompt (also exercises undefined password return)
      promptsMock.text.mockResolvedValueOnce("fresh-bot");
      promptsMock.password.mockResolvedValueOnce(undefined);
      promptsMock.confirm.mockResolvedValueOnce(CANCEL_SYMBOL);
      expect(await runCreateConflux({ cwd: base })).toBe(1);

      // 7. Cancel at install prompt
      promptsMock.text.mockResolvedValueOnce("fresh-bot");
      promptsMock.password.mockResolvedValueOnce("");
      promptsMock.confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(CANCEL_SYMBOL);
      expect(await runCreateConflux({ cwd: base })).toBe(1);
    });

    it("refuses to clear unsafe target directory outside or equal to baseCwd", async () => {
      const parent = makeTempDir("unsafe-parent-");
      const subCwd = join(parent, "sub");
      const sibling = join(parent, "sibling-non-empty");
      mkdirSync(subCwd);
      mkdirSync(sibling);
      writeFileSync(join(sibling, "keep.txt"), "safe");

      promptsMock.text.mockResolvedValueOnce("../sibling-non-empty");
      promptsMock.password.mockResolvedValueOnce("");
      promptsMock.confirm
        .mockResolvedValueOnce(true) // overwrite confirm
        .mockResolvedValueOnce(false) // git
        .mockResolvedValueOnce(false); // install

      const code = await runCreateConflux({
        cwd: subCwd,
        name: "../sibling-non-empty",
      });

      expect(code).toBe(1);
      expect(promptsMock.log.error).toHaveBeenCalledWith(
        expect.stringContaining("Refusing to clear unsafe target directory"),
      );
      expect(existsSync(join(sibling, "keep.txt"))).toBe(true);
    });

    it("handles scaffolding into empty current directory (.) and empty directory outside baseCwd", async () => {
      const emptyCwd = makeTempDir("empty-cwd-");
      const codeDot = await runCreateConflux({
        cwd: emptyCwd,
        name: ".",
        yes: true,
        git: false,
        install: false,
      });
      expect(codeDot).toBe(0);
      expect(promptsMock.outro).toHaveBeenCalledWith(expect.stringContaining("cd ."));

      const parent = makeTempDir("outside-parent-");
      const subCwd = join(parent, "sub");
      mkdirSync(subCwd);
      const outsideTarget = join(parent, "outside-bot");
      const codeOutside = await runCreateConflux({
        cwd: subCwd,
        name: outsideTarget,
        yes: true,
        git: false,
        install: false,
      });
      expect(codeOutside).toBe(0);
      expect(promptsMock.outro).toHaveBeenCalledWith(
        expect.stringContaining(`cd ${outsideTarget}`),
      );
    });

    it("handles non-Error thrown inside tasks gracefully", async () => {
      const base = makeTempDir();
      promptsMock.tasks.mockRejectedValueOnce("unexpected-task-failure");

      const code = await runCreateConflux({
        cwd: base,
        name: "fail-bot",
        yes: true,
        git: false,
        install: false,
      });

      expect(code).toBe(1);
      expect(promptsMock.log.error).toHaveBeenCalledWith("unexpected-task-failure");
    });
  });
});
