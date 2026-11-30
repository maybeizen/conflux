/* eslint-disable simple-import-sort/imports */
import type { Theme } from "vitepress";
import DefaultTheme from "vitepress/theme";
import type { App } from "vue";

// Load custom stylesheet after DefaultTheme so Conflux tokens override VitePress defaults.
import "./custom.css";

import MermaidDiagram from "./components/MermaidDiagram.vue";
import PackageManagerSwitcher from "./components/PackageManagerSwitcher.vue";
/* eslint-enable simple-import-sort/imports */

/**
 * Custom VitePress theme extending the default theme with Conflux styling and global components.
 */
const theme: Theme = {
  extends: DefaultTheme,
  enhanceApp({ app }: { app: App }) {
    app.component("MermaidDiagram", MermaidDiagram);
    app.component("PackageManagerSwitcher", PackageManagerSwitcher);
  },
};

export default theme;
