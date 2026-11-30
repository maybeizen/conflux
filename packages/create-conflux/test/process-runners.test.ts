import { EventEmitter } from "node:events";

import { afterEach, describe, expect, it, vi } from "vitest";

const { spawnMock } = vi.hoisted(() => ({
  spawnMock: vi.fn(),
}));

vi.mock("node:child_process", () => ({
  spawn: spawnMock,
}));

import { runGitInit } from "../src/lib/run-git-init.js";
import { runInstall } from "../src/lib/run-install.js";

function createFakeChild(): EventEmitter {
  return new EventEmitter();
}

describe("process runners", () => {
  afterEach(() => {
    spawnMock.mockReset();
  });

  describe("runGitInit", () => {
    it("resolves when git init exits with code 0", async () => {
      const child = createFakeChild();
      spawnMock.mockReturnValueOnce(child);

      const promise = runGitInit("/tmp/project");
      child.emit("close", 0, null);
      await expect(promise).resolves.toBeUndefined();
      expect(spawnMock).toHaveBeenCalledWith("git", ["init"], {
        cwd: "/tmp/project",
        stdio: "inherit",
        shell: process.platform === "win32",
      });
    });

    it("rejects on non-zero exit code, signal termination, or spawn error", async () => {
      const childNonZero = createFakeChild();
      spawnMock.mockReturnValueOnce(childNonZero);
      const p1 = runGitInit("/tmp/project");
      childNonZero.emit("close", 128, null);
      await expect(p1).rejects.toThrow("git init failed with exit code 128");

      const childSignal = createFakeChild();
      spawnMock.mockReturnValueOnce(childSignal);
      const p2 = runGitInit("/tmp/project");
      childSignal.emit("close", null, "SIGTERM");
      await expect(p2).rejects.toThrow("git init was terminated by signal SIGTERM");

      const childError = createFakeChild();
      spawnMock.mockReturnValueOnce(childError);
      const p3 = runGitInit("/tmp/project");
      childError.emit("error", new Error("ENOENT"));
      await expect(p3).rejects.toThrow("ENOENT");
    });
  });

  describe("runInstall", () => {
    it.each(["pnpm", "npm", "yarn", "bun"] as const)(
      "invokes %s install and resolves on exit code 0",
      async (pm) => {
        const child = createFakeChild();
        spawnMock.mockReturnValueOnce(child);

        const promise = runInstall(pm, "/tmp/project");
        child.emit("close", 0, null);
        await expect(promise).resolves.toBeUndefined();
        expect(spawnMock).toHaveBeenCalledWith(pm, ["install"], {
          cwd: "/tmp/project",
          stdio: "inherit",
          shell: process.platform === "win32",
        });
      },
    );

    it("rejects on non-zero exit code, signal termination, or spawn error", async () => {
      const childNonZero = createFakeChild();
      spawnMock.mockReturnValueOnce(childNonZero);
      const p1 = runInstall("pnpm", "/tmp/project");
      childNonZero.emit("close", 1, null);
      await expect(p1).rejects.toThrow("pnpm install failed with exit code 1");

      const childSignal = createFakeChild();
      spawnMock.mockReturnValueOnce(childSignal);
      const p2 = runInstall("npm", "/tmp/project");
      childSignal.emit("close", null, "SIGKILL");
      await expect(p2).rejects.toThrow("npm install was terminated by signal SIGKILL");

      const childError = createFakeChild();
      spawnMock.mockReturnValueOnce(childError);
      const p3 = runInstall("bun", "/tmp/project");
      childError.emit("error", new Error("spawn EACCES"));
      await expect(p3).rejects.toThrow("spawn EACCES");
    });
  });
});
