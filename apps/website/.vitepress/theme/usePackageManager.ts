import { computed, getCurrentInstance, onMounted, type Ref, ref } from "vue";

/**
 * Supported JavaScript package managers displayed in documentation command switchers.
 */
export const PACKAGE_MANAGERS = ["npm", "pnpm", "yarn", "bun"] as const;

/**
 * Union type of supported package manager identifiers.
 */
export type PackageManager = (typeof PACKAGE_MANAGERS)[number];

/**
 * Browser `localStorage` key used to persist the user's preferred package manager.
 */
export const PACKAGE_MANAGER_STORAGE_KEY = "conflux-package-manager";

/**
 * Minimal storage interface used for reading a persisted package manager preference.
 */
export type StorageReader = Pick<Storage, "getItem">;

/**
 * Minimal storage interface used for persisting a package manager preference.
 */
export type StorageWriter = Pick<Storage, "setItem">;

const sharedManager = ref<PackageManager | null>(null);

/**
 * Type guard that checks whether an arbitrary value is a valid {@link PackageManager}.
 *
 * @param value - Value to validate.
 * @returns `true` if `value` is one of `"npm"`, `"pnpm"`, `"yarn"`, or `"bun"`.
 */
export function isPackageManager(value: unknown): value is PackageManager {
  return typeof value === "string" && (PACKAGE_MANAGERS as readonly string[]).includes(value);
}

/**
 * Safely resolves the global `localStorage` object when running in a browser environment.
 *
 * @returns The browser `Storage` instance, or `null` during SSR or when storage access throws.
 */
function resolveDefaultStorage(): Storage | null {
  if (typeof globalThis.window === "undefined") {
    return null;
  }
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Reads and validates the persisted package manager selection from storage.
 *
 * @remarks
 * Returns `null` safely during SSR, when storage is unavailable or throws (e.g. private
 * browsing restrictions), or when the stored value is not a valid {@link PackageManager}.
 *
 * @param storage - Optional storage implementation; defaults to `globalThis.localStorage`.
 * @returns The validated stored package manager, or `null` if none is available.
 */
export function readStoredPackageManager(storage?: StorageReader | null): PackageManager | null {
  const target = storage === undefined ? resolveDefaultStorage() : storage;
  if (!target) {
    return null;
  }
  try {
    const raw = target.getItem(PACKAGE_MANAGER_STORAGE_KEY);
    return isPackageManager(raw) ? raw : null;
  } catch {
    return null;
  }
}

/**
 * Persists the selected package manager to storage.
 *
 * @param manager - Package manager identifier to persist.
 * @param storage - Optional storage implementation; defaults to `globalThis.localStorage`.
 * @returns `true` when the value was written successfully, or `false` if storage is unavailable or throws.
 */
export function writeStoredPackageManager(
  manager: PackageManager,
  storage?: StorageWriter | null,
): boolean {
  const target = storage === undefined ? resolveDefaultStorage() : storage;
  if (!target) {
    return false;
  }
  try {
    target.setItem(PACKAGE_MANAGER_STORAGE_KEY, manager);
    return true;
  } catch {
    return false;
  }
}

/**
 * Hydrates the shared package manager state from storage if it has not yet been initialized.
 *
 * @param defaultManager - Fallback package manager when storage has no valid preference.
 * @param storage - Optional storage implementation; defaults to `globalThis.localStorage`.
 * @returns The resulting active package manager.
 */
export function hydratePackageManagerSelection(
  defaultManager: PackageManager = "pnpm",
  storage?: StorageReader | null,
): PackageManager {
  if (sharedManager.value === null) {
    sharedManager.value = readStoredPackageManager(storage) ?? defaultManager;
  }
  return sharedManager.value;
}

/**
 * Resets the module-scoped shared package manager selection to uninitialized (`null`).
 *
 * @remarks
 * Primarily intended for test isolation between runs.
 */
export function resetPackageManagerSelection(): void {
  sharedManager.value = null;
}

/**
 * Formats a command string prop by converting escaped `\n` sequences into real newlines.
 *
 * @param command - Raw command string passed to `<PackageManagerSwitcher>`.
 * @returns Multi-line command string ready for display and clipboard copy.
 */
export function formatPackageManagerCommand(command: string): string {
  return command.replace(/\\n/g, "\n");
}

/**
 * Computes a deterministic DOM-friendly root identifier for a set of package manager commands.
 *
 * @param entries - List of package manager IDs and formatted commands.
 * @returns A stable identifier prefixed with `pm-`.
 */
export function hashPackageManagerRootId(
  entries: ReadonlyArray<{ id: PackageManager; command: string }>,
): string {
  const key = entries.map((entry) => `${entry.id}:${entry.command}`).join("|");
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash << 5) - hash + key.charCodeAt(i);
    hash |= 0;
  }
  return `pm-${(hash >>> 0).toString(16).slice(0, 10)}`;
}

/**
 * Reactive composable that shares and persists the active package manager across all
 * `<PackageManagerSwitcher>` instances on the page.
 *
 * @remarks
 * Safe to invoke during VitePress SSR: `localStorage` is only accessed on client mount
 * (or when the user updates `active.value`), preventing hydration mismatches.
 *
 * @param defaultManager - Initial package manager to display when no preference is stored.
 * @returns Object containing the reactive `active` package manager ref.
 */
export function usePackageManagerSelection(defaultManager: PackageManager = "pnpm"): {
  active: Ref<PackageManager>;
} {
  if (getCurrentInstance()) {
    onMounted(() => {
      hydratePackageManagerSelection(defaultManager);
    });
  }

  const active = computed<PackageManager>({
    get: () => sharedManager.value ?? defaultManager,
    set: (value: PackageManager) => {
      if (!isPackageManager(value)) {
        return;
      }
      sharedManager.value = value;
      writeStoredPackageManager(value);
    },
  });

  return { active: active as Ref<PackageManager> };
}
