import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { DefaultTheme } from "vitepress";
import { defineConfig } from "vitepress";

import {
  type ApiSidebarGrouped,
  buildApiSidebarItems,
  resolveSearchConfig,
  resolveSiteBase,
  usesCustomDomain,
} from "./config-helpers.ts";
import apiSidebarGrouped from "./data/api-sidebar-grouped.json" with { type: "json" };
import { isMermaidFenceInfo, renderMermaidFenceTag } from "./mermaid.ts";

const apiGroups = (apiSidebarGrouped as ApiSidebarGrouped).groups;

const docsSidebar: DefaultTheme.SidebarItem[] = [
  {
    text: "Getting started",
    collapsed: false,
    items: [
      { text: "Overview", link: "/guides/" },
      { text: "Getting started", link: "/guides/getting-started" },
      { text: "Manual installation", link: "/guides/manual-installation" },
      { text: "Migrating to v2", link: "/guides/migration-v2" },
    ],
  },
  {
    text: "Core concepts",
    collapsed: false,
    items: [
      { text: "Configuration", link: "/guides/configuration" },
      { text: "Commands", link: "/guides/commands" },
      { text: "Events", link: "/guides/events" },
      { text: "Middleware", link: "/guides/middleware" },
    ],
  },
  {
    text: "Guides",
    collapsed: false,
    items: [
      { text: "Architecture", link: "/guides/architecture" },
      { text: "Performance", link: "/guides/performance" },
      { text: "Error handling", link: "/guides/error-handling" },
      { text: "Testing", link: "/guides/testing" },
      { text: "Security & Production", link: "/guides/security" },
    ],
  },
  {
    text: "Operations",
    collapsed: false,
    items: [{ text: "CLI Reference", link: "/guides/cli" }],
  },
  {
    text: "Contributing",
    collapsed: false,
    items: [
      { text: "Repository structure", link: "/contributing/repository-structure" },
      { text: "Credits", link: "/contributing/credits" },
    ],
  },
  ...buildApiSidebarItems(apiGroups),
];

const search = resolveSearchConfig({
  appId: process.env.PUBLIC_ALGOLIA_APP_ID,
  apiKey: process.env.PUBLIC_ALGOLIA_SEARCH_KEY,
  indexName: process.env.PUBLIC_ALGOLIA_INDEX_NAME,
});

const GITHUB_URL = "https://github.com/maybeizen/conflux";
const websiteRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

const base = resolveSiteBase({
  vitepressBase: process.env.VITEPRESS_BASE,
  githubActions: process.env.GITHUB_ACTIONS === "true",
  githubRepository: process.env.GITHUB_REPOSITORY,
  hasCustomDomain: usesCustomDomain(websiteRoot),
});

/**
 * VitePress configuration for the Conflux.js v2 documentation site.
 */
export default defineConfig({
  base,
  title: "Conflux.js",
  description: "Conflux v2 — modern, typed, secure meta-framework for Fluxer bots.",
  appearance: "dark",
  lastUpdated: true,
  cleanUrls: true,
  head: [["link", { rel: "icon", type: "image/svg+xml", href: `${base}favicon.svg` }]],
  markdown: {
    theme: {
      light: "github-light",
      dark: "github-dark",
    },
    config(md) {
      const defaultFence = md.renderer.rules.fence?.bind(md.renderer.rules);
      md.renderer.rules.fence = (tokens, idx, options, env, self) => {
        const token = tokens[idx];
        if (token && isMermaidFenceInfo(token.info)) {
          return renderMermaidFenceTag(token.content);
        }
        return defaultFence
          ? defaultFence(tokens, idx, options, env, self)
          : self.renderToken(tokens, idx, options);
      };
    },
  },
  themeConfig: {
    logo: "/vector.svg",
    siteTitle: "Conflux.js",
    nav: [
      { text: "Guides", link: "/guides/getting-started" },
      { text: "CLI", link: "/guides/cli" },
      { text: "API", link: "/api/" },
      { text: "v2.0", link: "/guides/migration-v2" },
    ],
    socialLinks: [{ icon: "github", link: GITHUB_URL }],
    sidebar: {
      "/guides/": docsSidebar,
      "/contributing/": docsSidebar,
      "/api/": docsSidebar,
    },
    editLink: {
      pattern: `${GITHUB_URL}/edit/dev/apps/website/:path`,
      text: "Edit this page on GitHub",
    },
    footer: {
      message:
        '<a href="https://fluxer.js.org/" target="_blank" rel="noreferrer">Fluxer.js</a> · ' +
        '<a href="https://fluxer.app/" target="_blank" rel="noreferrer">Fluxer.app</a> · ' +
        '<a href="https://docs.fluxer.app/" target="_blank" rel="noreferrer">Fluxer docs</a> · ' +
        `<a href="${GITHUB_URL}" target="_blank" rel="noreferrer">GitHub</a>`,
      copyright: "MIT Licensed · Conflux.js contributors",
    },
    search,
  },
});
