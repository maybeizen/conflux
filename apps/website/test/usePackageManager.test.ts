import { afterEach, describe, expect, it, vi } from "vitest";
import { createRenderer, defineComponent, h, nextTick, watch } from "vue";

import {
  formatPackageManagerCommand,
  hashPackageManagerRootId,
  hydratePackageManagerSelection,
  isPackageManager,
  PACKAGE_MANAGER_STORAGE_KEY,
  PACKAGE_MANAGERS,
  type PackageManager,
  readStoredPackageManager,
  resetPackageManagerSelection,
  usePackageManagerSelection,
  writeStoredPackageManager,
} from "../.vitepress/theme/usePackageManager";

function createMemoryStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem: vi.fn((key: string) => store.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      store.set(key, value);
    }),
    store,
  };
}

function mountInNode(setup: () => void) {
  const noop = () => {};
  const { createApp } = createRenderer<Record<string, unknown>, Record<string, unknown>>({
    patchProp: noop,
    insert: noop,
    remove: noop,
    createElement: () => ({}),
    createText: () => ({}),
    createComment: () => ({}),
    setText: noop,
    setElementText: noop,
    parentNode: () => null,
    nextSibling: () => null,
  });

  const Comp = defineComponent({
    setup() {
      setup();
      return () => h("div");
    },
  });

  const app = createApp(Comp);
  app.mount({});
  return app;
}

describe("usePackageManager", () => {
  afterEach(() => {
    resetPackageManagerSelection();
    vi.unstubAllGlobals();
  });

  describe("isPackageManager", () => {
    it("accepts all supported package managers", () => {
      for (const pm of PACKAGE_MANAGERS) {
        expect(isPackageManager(pm)).toBe(true);
      }
    });

    it("rejects unsupported strings and non-string values", () => {
      expect(isPackageManager("cargo")).toBe(false);
      expect(isPackageManager("")).toBe(false);
      expect(isPackageManager("PNPM")).toBe(false);
      expect(isPackageManager(null)).toBe(false);
      expect(isPackageManager(undefined)).toBe(false);
      expect(isPackageManager(42)).toBe(false);
    });
  });

  describe("SSR safety & storage helpers", () => {
    it("returns null / false safely when running without window (SSR)", () => {
      expect(typeof globalThis.window).toBe("undefined");
      expect(readStoredPackageManager()).toBeNull();
      expect(writeStoredPackageManager("bun")).toBe(false);
    });

    it("returns null / false when explicit null storage is provided", () => {
      expect(readStoredPackageManager(null)).toBeNull();
      expect(writeStoredPackageManager("yarn", null)).toBe(false);
    });

    it("reads and writes valid package managers via custom storage", () => {
      const storage = createMemoryStorage();
      expect(readStoredPackageManager(storage)).toBeNull();

      expect(writeStoredPackageManager("bun", storage)).toBe(true);
      expect(storage.setItem).toHaveBeenCalledWith(PACKAGE_MANAGER_STORAGE_KEY, "bun");
      expect(readStoredPackageManager(storage)).toBe("bun");
    });

    it("ignores invalid stored values", () => {
      const storage = createMemoryStorage({ [PACKAGE_MANAGER_STORAGE_KEY]: "pip" });
      expect(readStoredPackageManager(storage)).toBeNull();
    });

    it("handles storage errors gracefully on read and write", () => {
      const throwingStorage = {
        getItem: () => {
          throw new Error("SecurityError");
        },
        setItem: () => {
          throw new Error("QuotaExceededError");
        },
      };

      expect(readStoredPackageManager(throwingStorage)).toBeNull();
      expect(writeStoredPackageManager("npm", throwingStorage)).toBe(false);
    });

    it("reads and writes globalThis.localStorage when window is defined", () => {
      const storage = createMemoryStorage({ [PACKAGE_MANAGER_STORAGE_KEY]: "yarn" });
      vi.stubGlobal("window", {});
      vi.stubGlobal("localStorage", storage);

      expect(readStoredPackageManager()).toBe("yarn");
      expect(writeStoredPackageManager("npm")).toBe(true);
      expect(storage.store.get(PACKAGE_MANAGER_STORAGE_KEY)).toBe("npm");
    });

    it("handles missing or throwing globalThis.localStorage in browser", () => {
      vi.stubGlobal("window", {});
      vi.stubGlobal("localStorage", undefined);
      expect(readStoredPackageManager()).toBeNull();

      const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
      Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        get() {
          throw new Error("Access denied");
        },
      });
      try {
        expect(readStoredPackageManager()).toBeNull();
        expect(writeStoredPackageManager("pnpm")).toBe(false);
      } finally {
        if (originalDescriptor) {
          Object.defineProperty(globalThis, "localStorage", originalDescriptor);
        } else {
          delete (globalThis as Record<string, unknown>).localStorage;
        }
      }
    });
  });

  describe("hydratePackageManagerSelection", () => {
    it("hydrates from valid stored value when uninitialized", () => {
      const storage = createMemoryStorage({ [PACKAGE_MANAGER_STORAGE_KEY]: "bun" });
      expect(hydratePackageManagerSelection("pnpm", storage)).toBe("bun");
    });

    it("falls back to defaultManager when storage has no valid value", () => {
      const storage = createMemoryStorage({ [PACKAGE_MANAGER_STORAGE_KEY]: "invalid" });
      expect(hydratePackageManagerSelection("yarn", storage)).toBe("yarn");
    });

    it("preserves existing selection if already initialized", () => {
      const storage = createMemoryStorage({ [PACKAGE_MANAGER_STORAGE_KEY]: "npm" });
      expect(hydratePackageManagerSelection("pnpm", storage)).toBe("npm");
      expect(hydratePackageManagerSelection("bun", createMemoryStorage())).toBe("npm");
    });
  });

  describe("usePackageManagerSelection", () => {
    it("defaults cleanly during SSR without touching localStorage", () => {
      const { active } = usePackageManagerSelection("yarn");
      expect(active.value).toBe("yarn");
    });

    it("propagates updates reactively across multiple switcher instances and persists to localStorage", async () => {
      const storage = createMemoryStorage();
      vi.stubGlobal("window", {});
      vi.stubGlobal("localStorage", storage);

      const first = usePackageManagerSelection("pnpm");
      const second = usePackageManagerSelection("npm");

      const observed: PackageManager[] = [];
      const stop = watch(second.active, (value) => {
        observed.push(value);
      });

      expect(first.active.value).toBe("pnpm");
      expect(second.active.value).toBe("npm");

      first.active.value = "bun";
      await nextTick();

      expect(first.active.value).toBe("bun");
      expect(second.active.value).toBe("bun");
      expect(observed).toEqual(["bun"]);
      expect(storage.store.get(PACKAGE_MANAGER_STORAGE_KEY)).toBe("bun");

      stop();
    });

    it("ignores invalid runtime assignments", () => {
      const { active } = usePackageManagerSelection("pnpm");
      active.value = "invalid" as unknown as PackageManager;
      expect(active.value).toBe("pnpm");
    });

    it("hydrates from localStorage on component mount", () => {
      const storage = createMemoryStorage({ [PACKAGE_MANAGER_STORAGE_KEY]: "yarn" });
      vi.stubGlobal("window", {});
      vi.stubGlobal("localStorage", storage);

      let mountedActive: PackageManager | undefined;
      const app = mountInNode(() => {
        const { active } = usePackageManagerSelection("pnpm");
        mountedActive = active.value;
      });

      const { active } = usePackageManagerSelection("pnpm");
      expect(mountedActive).toBe("pnpm");
      expect(active.value).toBe("yarn");
      app.unmount();
    });
  });

  describe("command formatting & rootId hashing", () => {
    it("expands escaped newline sequences in commands", () => {
      expect(formatPackageManagerCommand("pnpm install\\npnpm dev")).toBe("pnpm install\npnpm dev");
      expect(formatPackageManagerCommand("npm run build")).toBe("npm run build");
    });

    it("generates deterministic pm-prefixed root IDs", () => {
      const entries = [
        { id: "npm" as const, command: "npm i conflux" },
        { id: "pnpm" as const, command: "pnpm add conflux" },
      ];
      const idA = hashPackageManagerRootId(entries);
      const idB = hashPackageManagerRootId(entries);
      const idC = hashPackageManagerRootId([{ id: "bun", command: "bun add conflux" }]);

      expect(idA).toMatch(/^pm-[0-9a-f]{1,10}$/);
      expect(idA).toBe(idB);
      expect(idA).not.toBe(idC);
    });
  });
});
