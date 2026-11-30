<script setup lang="ts">
import { withBase } from "vitepress/client";
import { computed, onBeforeUnmount, ref } from "vue";

import {
  formatPackageManagerCommand,
  hashPackageManagerRootId,
  type PackageManager,
  usePackageManagerSelection,
} from "../usePackageManager";

type Manager = PackageManager;

const props = withDefaults(
  defineProps<{
    npm: string;
    pnpm: string;
    yarn: string;
    bun: string;
    defaultManager?: Manager;
  }>(),
  { defaultManager: "pnpm" },
);

const managers = computed(() => [
  {
    id: "npm" as const,
    label: "npm",
    command: formatPackageManagerCommand(props.npm),
    icon: withBase("/icons/npm.svg"),
  },
  {
    id: "pnpm" as const,
    label: "pnpm",
    command: formatPackageManagerCommand(props.pnpm),
    icon: withBase("/icons/pnpm.svg"),
  },
  {
    id: "yarn" as const,
    label: "yarn",
    command: formatPackageManagerCommand(props.yarn),
    icon: withBase("/icons/yarn.svg"),
  },
  {
    id: "bun" as const,
    label: "bun",
    command: formatPackageManagerCommand(props.bun),
    icon: withBase("/icons/bun.svg"),
  },
]);

const rootId = computed(() => hashPackageManagerRootId(managers.value));

const { active } = usePackageManagerSelection(props.defaultManager);

const activeCommand = computed(
  () => managers.value.find((m) => m.id === active.value)?.command ?? "",
);

const copied = ref(false);
let copyResetTimer: ReturnType<typeof globalThis.setTimeout> | null = null;

function clearCopyTimer() {
  if (copyResetTimer !== null) {
    globalThis.clearTimeout(copyResetTimer);
    copyResetTimer = null;
  }
}

function selectManager(id: Manager) {
  active.value = id;
  copied.value = false;
  clearCopyTimer();
}

async function copyActiveCommand() {
  const text = activeCommand.value;
  if (!text) return;

  let didCopy = false;
  const nav = globalThis.navigator;
  if (nav?.clipboard?.writeText) {
    try {
      await nav.clipboard.writeText(text);
      didCopy = true;
    } catch {
      didCopy = false;
    }
  }

  const doc = globalThis.document;
  if (!didCopy && doc) {
    try {
      const textarea = doc.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      doc.body.appendChild(textarea);
      textarea.select();
      didCopy = doc.execCommand("copy");
      doc.body.removeChild(textarea);
    } catch {
      didCopy = false;
    }
  }

  if (didCopy) {
    copied.value = true;
    clearCopyTimer();
    copyResetTimer = globalThis.setTimeout(() => {
      copied.value = false;
      copyResetTimer = null;
    }, 2000);
  }
}

onBeforeUnmount(() => {
  clearCopyTimer();
});
</script>

<template>
  <div class="pm-switcher vp-raw" :data-pm-root="rootId">
    <div class="pm-header">
      <div class="pm-tabs" role="tablist" aria-label="Package manager">
        <button
          v-for="manager in managers"
          :key="manager.id"
          type="button"
          role="tab"
          class="pm-tab"
          :class="{ 'pm-tab-active': active === manager.id }"
          :data-pm="manager.id"
          :aria-selected="active === manager.id"
          @click="selectManager(manager.id)"
        >
          <span class="pm-tab-icon" aria-hidden="true">
            <img :src="manager.icon" alt="" />
          </span>
          <span class="pm-tab-label">{{ manager.label }}</span>
        </button>
      </div>
      <button
        type="button"
        class="pm-copy"
        :class="{ 'pm-copy-done': copied }"
        :aria-label="copied ? 'Copied command to clipboard' : 'Copy command to clipboard'"
        :title="copied ? 'Copied' : 'Copy command'"
        @click="copyActiveCommand"
      >
        <svg
          v-if="!copied"
          class="pm-copy-icon"
          xmlns="http://www.w3.org/2000/svg"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
          <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
        </svg>
        <svg
          v-else
          class="pm-copy-icon"
          xmlns="http://www.w3.org/2000/svg"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M20 6 9 17l-5-5" />
        </svg>
        <span class="pm-copy-label">{{ copied ? "Copied" : "Copy" }}</span>
      </button>
    </div>
    <pre
      v-for="manager in managers"
      v-show="active === manager.id"
      :key="`${manager.id}-panel`"
      class="pm-panel"
      role="tabpanel"
    ><code>{{ manager.command }}</code></pre>
  </div>
</template>
