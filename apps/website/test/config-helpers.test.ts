import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  buildApiSidebarItems,
  normalizeBasePath,
  resolveSearchConfig,
  resolveSiteBase,
  usesCustomDomain,
} from "../.vitepress/config-helpers";

describe("config-helpers", () => {
  const tempDirs: string[] = [];

  function makeTempWebsiteDir(): string {
    const dir = mkdtempSync(join(tmpdir(), "conflux-website-test-"));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  describe("normalizeBasePath", () => {
    it("normalizes empty, root, and slash-only inputs to '/'", () => {
      expect(normalizeBasePath("")).toBe("/");
      expect(normalizeBasePath("   ")).toBe("/");
      expect(normalizeBasePath("/")).toBe("/");
      expect(normalizeBasePath("///")).toBe("/");
    });

    it("ensures single leading and trailing slashes for subpaths", () => {
      expect(normalizeBasePath("conflux")).toBe("/conflux/");
      expect(normalizeBasePath("/conflux")).toBe("/conflux/");
      expect(normalizeBasePath("/conflux/")).toBe("/conflux/");
      expect(normalizeBasePath("  //docs/v2//  ")).toBe("/docs/v2/");
    });
  });

  describe("usesCustomDomain", () => {
    it("returns false when public/CNAME does not exist", () => {
      const root = makeTempWebsiteDir();
      expect(usesCustomDomain(root)).toBe(false);
    });

    it("returns false when public/CNAME is empty or whitespace", () => {
      const root = makeTempWebsiteDir();
      mkdirSync(join(root, "public"), { recursive: true });
      writeFileSync(join(root, "public", "CNAME"), "   \n  ");
      expect(usesCustomDomain(root)).toBe(false);
    });

    it("returns true when public/CNAME contains a domain", () => {
      const root = makeTempWebsiteDir();
      mkdirSync(join(root, "public"), { recursive: true });
      writeFileSync(join(root, "public", "CNAME"), "conflux.js.org\n");
      expect(usesCustomDomain(root)).toBe(true);
    });
  });

  describe("resolveSiteBase", () => {
    it("prioritizes explicit vitepressBase over GitHub Actions settings", () => {
      expect(
        resolveSiteBase({
          vitepressBase: "preview/v2",
          githubActions: true,
          githubRepository: "maybeizen/conflux",
          hasCustomDomain: false,
        }),
      ).toBe("/preview/v2/");
    });

    it("uses repository name in GitHub Actions when no custom domain is configured", () => {
      expect(
        resolveSiteBase({
          githubActions: true,
          githubRepository: "maybeizen/conflux-docs",
          hasCustomDomain: false,
        }),
      ).toBe("/conflux-docs/");
    });

    it("falls back to '/conflux/' when GITHUB_REPOSITORY is missing or malformed", () => {
      expect(
        resolveSiteBase({
          githubActions: true,
          hasCustomDomain: false,
        }),
      ).toBe("/conflux/");

      expect(
        resolveSiteBase({
          githubActions: true,
          githubRepository: "no-slash",
          hasCustomDomain: false,
        }),
      ).toBe("/conflux/");
    });

    it("returns '/' when a custom domain is present or outside GitHub Actions", () => {
      expect(
        resolveSiteBase({
          githubActions: true,
          githubRepository: "maybeizen/conflux",
          hasCustomDomain: true,
        }),
      ).toBe("/");

      expect(
        resolveSiteBase({
          githubActions: false,
          githubRepository: "maybeizen/conflux",
          hasCustomDomain: false,
        }),
      ).toBe("/");
    });
  });

  describe("buildApiSidebarItems", () => {
    it("filters empty groups, keeps overview expanded, and collapses other groups", () => {
      const items = buildApiSidebarItems([
        {
          id: "overview",
          title: "Overview",
          items: [{ title: "API Reference", href: "/api/" }],
        },
        {
          id: "interfaces",
          title: "Interfaces",
          items: [],
        },
        {
          id: "classes",
          title: "Classes",
          items: [{ title: "Conflux", href: "/api/classes/conflux" }],
        },
      ]);

      expect(items).toEqual([
        {
          text: "Overview",
          collapsed: false,
          items: [{ text: "API Reference", link: "/api/" }],
        },
        {
          text: "Classes",
          collapsed: true,
          items: [{ text: "Conflux", link: "/api/classes/conflux" }],
        },
      ]);
    });
  });

  describe("resolveSearchConfig", () => {
    it("returns Algolia provider when all credentials are provided", () => {
      expect(
        resolveSearchConfig({
          appId: " APP123 ",
          apiKey: " KEY456 ",
          indexName: " conflux ",
        }),
      ).toEqual({
        provider: "algolia",
        options: {
          appId: "APP123",
          apiKey: "KEY456",
          indexName: "conflux",
        },
      });
    });

    it("falls back to local search when any credential is missing or blank", () => {
      expect(resolveSearchConfig({})).toEqual({ provider: "local" });
      expect(
        resolveSearchConfig({
          appId: "APP123",
          apiKey: "   ",
          indexName: "conflux",
        }),
      ).toEqual({ provider: "local" });
    });
  });
});
