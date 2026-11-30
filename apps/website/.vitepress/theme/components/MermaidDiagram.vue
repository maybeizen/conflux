<script setup lang="ts">
import { useData } from "vitepress";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

import {
  createMermaidDiagramId,
  decodeMermaidSource,
  getMermaidThemeVariables,
} from "../../mermaid";

const props = defineProps<{
  code: string;
}>();

const { isDark } = useData();
const svg = ref("");
const errorMessage = ref("");

const decodedCode = computed(() => decodeMermaidSource(props.code));

let renderCounter = 0;
let isUnmounted = false;

async function renderDiagram(): Promise<void> {
  if (typeof window === "undefined") {
    return;
  }
  const currentRender = ++renderCounter;
  try {
    const mermaid = (await import("mermaid")).default;
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme: "base",
      themeVariables: getMermaidThemeVariables(isDark.value),
    });
    const id = createMermaidDiagramId(currentRender);
    const rendered = await mermaid.render(id, decodedCode.value);
    if (isUnmounted || currentRender !== renderCounter) {
      return;
    }
    svg.value = rendered.svg;
    errorMessage.value = "";
  } catch (error) {
    if (isUnmounted || currentRender !== renderCounter) {
      return;
    }
    errorMessage.value = error instanceof Error ? error.message : String(error);
  }
}

onMounted(() => {
  void renderDiagram();
});

onBeforeUnmount(() => {
  isUnmounted = true;
});

watch([isDark, decodedCode], () => {
  void renderDiagram();
});
</script>

<template>
  <div class="mermaid-diagram vp-raw">
    <!-- eslint-disable-next-line vue/no-v-html -->
    <div v-if="svg" class="mermaid-svg" v-html="svg" />
    <pre v-else-if="errorMessage" class="mermaid-fallback"><code>{{ decodedCode }}</code></pre>
    <div v-else class="mermaid-loading" role="status" aria-live="polite">
      <span>Rendering diagram…</span>
    </div>
  </div>
</template>
