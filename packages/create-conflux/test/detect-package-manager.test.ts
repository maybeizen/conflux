import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

const { spawnSyncMock } = vi.hoisted(() => ({
  spawnSyncMock: vi.fn(),
}));

vi.mock("node:child_process", () => ({
  spawnSync: spawnSyncMock,
}));

import {
  detectPackageManager,
  packageManagerRunCommand,
} from "../src/lib/detect-package-manager.js";

describe("detect-package-manager", () => {
  const originalUserAgent = process.env.npm_config_user_agent;
  const tempDirs: string[] = [];

  function makeTempDir(): string {
    const dir = mkdtempSync(join(tmpdir(), "create-conflux-pm-"));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    if (originalUserAgent === undefined) {
      delete process.env.npm_config_user_agent;
    } else {
      process.env.npm_config_user_agent = originalUserAgent;
    }
    spawnSyncMock.mockReset();
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("detects package manager from npm_config_user_agent", () => {
    const dir = makeTempDir();

    process.env.npm_config_user_agent = "pnpm/11.0.0 node/v22.0.0";
    expect(detectPackageManager(dir)).toBe("pnpm");

    process.env.npm_config_user_agent = "yarn/4.0.0 npm/? node/v22.0.0";
    expect(detectPackageManager(dir)).toBe("yarn");

    process.env.npm_config_user_agent = "bun/1.2.0";
    expect(detectPackageManager(dir)).toBe("bun");

    process.env.npm_config_user_agent = "npm/10.9.0 node/v22.0.0";
    expect(detectPackageManager(dir)).toBe("npm");
  });

  it("detects package manager from lockfiles when user agent is absent", () => {
    delete process.env.npm_config_user_agent;

    const pnpmDir = makeTempDir();
    writeFileSync(join(pnpmDir, "pnpm-lock.yaml"), "");
    expect(detectPackageManager(pnpmDir)).toBe("pnpm");

    const bunDir = makeTempDir();
    writeFileSync(join(bunDir, "bun.lock"), "");
    expect(detectPackageManager(bunDir)).toBe("bun");

    const bunBinaryDir = makeTempDir();
    writeFileSync(join(bunBinaryDir, "bun.lockb"), "");
    expect(detectPackageManager(bunBinaryDir)).toBe("bun");

    const yarnDir = makeTempDir();
    writeFileSync(join(yarnDir, "yarn.lock"), "");
    expect(detectPackageManager(yarnDir)).toBe("yarn");

    const npmDir = makeTempDir();
    writeFileSync(join(npmDir, "package-lock.json"), "");
    expect(detectPackageManager(npmDir)).toBe("npm");
  });

  it("detects package manager from PATH when no user agent or lockfile matches", () => {
    delete process.env.npm_config_user_agent;
    const dir = makeTempDir();

    spawnSyncMock.mockImplementation((_probe: string, args: string[]) => ({
      status: args[0] === "yarn" ? 0 : 1,
    }));
    expect(detectPackageManager(dir)).toBe("yarn");

    spawnSyncMock.mockReturnValue({ status: 1 });
    expect(detectPackageManager(dir)).toBe("npm");
  });

  it("formats run command for each package manager", () => {
    expect(packageManagerRunCommand("pnpm")).toBe("pnpm run dev");
    expect(packageManagerRunCommand("npm")).toBe("npm run dev");
    expect(packageManagerRunCommand("yarn")).toBe("yarn run dev");
    expect(packageManagerRunCommand("bun")).toBe("bun run dev");
  });
});
