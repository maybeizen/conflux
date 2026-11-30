import { afterEach, describe, expect, it, vi } from "vitest";

const { runCreateConfluxMock } = vi.hoisted(() => ({
  runCreateConfluxMock: vi.fn(),
}));

vi.mock("../src/lib/create-project.js", () => ({
  runCreateConflux: runCreateConfluxMock,
}));

import { parseCreateArgs, runCli } from "../src/cli/main.js";
import { getPackageVersion } from "../src/lib/paths.js";

describe("cli/main", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    runCreateConfluxMock.mockReset();
  });

  describe("parseCreateArgs", () => {
    it("parses non-interactive CLI flags", () => {
      const parsed = parseCreateArgs([
        "my-bot",
        "--yes",
        "--no-git",
        "--no-install",
        "--pm",
        "pnpm",
      ]);
      expect(parsed).toEqual({
        help: false,
        version: false,
        options: {
          name: "my-bot",
          yes: true,
          git: false,
          install: false,
          packageManager: "pnpm",
        },
      });
    });

    it("parses short flags, positive flags, --pm=<manager>, and -- separator", () => {
      expect(parseCreateArgs(["-h", "-v", "-y", "--git", "--install", "--pm=bun"])).toEqual({
        help: true,
        version: true,
        options: {
          yes: true,
          git: true,
          install: true,
          packageManager: "bun",
        },
      });

      expect(parseCreateArgs(["--help", "--version", "--", "-weird-name", "ignored"])).toEqual({
        help: true,
        version: true,
        options: {
          name: "-weird-name",
        },
      });
    });

    it("ignores extra positional arguments after the first name", () => {
      const parsed = parseCreateArgs(["first-bot", "second-bot"]);
      expect(parsed.options.name).toBe("first-bot");
    });

    it("throws on missing or invalid --pm values", () => {
      expect(() => parseCreateArgs(["--pm"])).toThrow(/Missing value for "--pm"/);
      expect(() => parseCreateArgs(["--pm="])).toThrow(/Missing value for "--pm"/);
      expect(() => parseCreateArgs(["--pm", "deno"])).toThrow(/Unknown package manager "deno"/);
      expect(() => parseCreateArgs(["--pm=cargo"])).toThrow(/Unknown package manager "cargo"/);
    });
  });

  describe("runCli", () => {
    it("prints version and exits with 0 for --version", async () => {
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
      const exitSpy = vi
        .spyOn(process, "exit")
        .mockImplementation((() => undefined) as unknown as typeof process.exit);

      await runCli(["--version"]);

      expect(logSpy).toHaveBeenCalledWith(getPackageVersion());
      expect(exitSpy).toHaveBeenCalledWith(0);
      expect(runCreateConfluxMock).not.toHaveBeenCalled();
    });

    it("prints usage help and exits with 0 for --help", async () => {
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
      const exitSpy = vi
        .spyOn(process, "exit")
        .mockImplementation((() => undefined) as unknown as typeof process.exit);

      await runCli(["-h"]);

      expect(logSpy).toHaveBeenCalledWith(expect.stringContaining("Usage: create-conflux"));
      expect(exitSpy).toHaveBeenCalledWith(0);
      expect(runCreateConfluxMock).not.toHaveBeenCalled();
    });

    it("prints error and exits with 1 on invalid CLI arguments", async () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const exitSpy = vi
        .spyOn(process, "exit")
        .mockImplementation((() => undefined) as unknown as typeof process.exit);

      await runCli(["--pm", "invalid"]);

      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("Unknown package manager"));
      expect(exitSpy).toHaveBeenCalledWith(1);
    });

    it("delegates to runCreateConflux and exits with its return code", async () => {
      runCreateConfluxMock.mockResolvedValueOnce(0);
      const exitSpy = vi
        .spyOn(process, "exit")
        .mockImplementation((() => undefined) as unknown as typeof process.exit);

      await runCli(["my-bot", "--yes", "--no-git", "--no-install"]);

      expect(runCreateConfluxMock).toHaveBeenCalledWith({
        name: "my-bot",
        yes: true,
        git: false,
        install: false,
      });
      expect(exitSpy).toHaveBeenCalledWith(0);
    });

    it("catches Error and non-Error rejections from runCreateConflux and exits with 1", async () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const exitSpy = vi
        .spyOn(process, "exit")
        .mockImplementation((() => undefined) as unknown as typeof process.exit);

      runCreateConfluxMock.mockRejectedValueOnce(new Error("boom"));
      await runCli(["my-bot"]);
      expect(errorSpy).toHaveBeenCalledWith("boom");
      expect(exitSpy).toHaveBeenCalledWith(1);

      runCreateConfluxMock.mockRejectedValueOnce("string-failure");
      await runCli(["my-bot"]);
      expect(errorSpy).toHaveBeenCalledWith("string-failure");
      expect(exitSpy).toHaveBeenCalledWith(1);
    });
  });
});
