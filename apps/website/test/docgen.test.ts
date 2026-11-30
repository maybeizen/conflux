import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  apiGroupFromHref,
  buildGroupedSidebar,
  collectMarkdownFiles,
  lowercaseLinkTarget,
  normalizeApiFileNames,
  processGeneratedApiDocs,
  rewriteApiMarkdownLinks,
  routeFromFile,
  titleFromBaseName,
  toPosixPath,
  withTitleFrontmatter,
} from "../../../scripts/docgen/helpers";

describe("docgen helpers", () => {
  const tempDirs: string[] = [];

  function makeTempDir(): string {
    const dir = mkdtempSync(join(tmpdir(), "conflux-docgen-test-"));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  describe("toPosixPath", () => {
    it("converts Windows backslashes to POSIX forward slashes", () => {
      expect(toPosixPath("packages\\conflux\\src\\index.ts")).toBe("packages/conflux/src/index.ts");
      expect(toPosixPath("apps/website/api")).toBe("apps/website/api");
    });
  });

  describe("titleFromBaseName", () => {
    it("returns API Reference for readme and index stems", () => {
      expect(titleFromBaseName("README")).toBe("API Reference");
      expect(titleFromBaseName("readme")).toBe("API Reference");
      expect(titleFromBaseName("index")).toBe("API Reference");
    });

    it("converts snake_case and kebab-case names to title case", () => {
      expect(titleFromBaseName("define_command")).toBe("Define Command");
      expect(titleFromBaseName("command-context")).toBe("Command Context");
      expect(titleFromBaseName("conflux")).toBe("Conflux");
    });
  });

  describe("routeFromFile", () => {
    it("maps api index/readme to /api/ and other files to lowercased routes", () => {
      const root = "/workspace/apps/website";
      expect(routeFromFile(root, join(root, "api", "README.md"))).toBe("/api/");
      expect(routeFromFile(root, join(root, "api", "index.md"))).toBe("/api/");
      expect(routeFromFile(root, join(root, "api", "classes", "Conflux.md"))).toBe(
        "/api/classes/conflux",
      );
    });
  });

  describe("withTitleFrontmatter", () => {
    it("prepends YAML frontmatter when none is present", () => {
      expect(withTitleFrontmatter("# Heading\n", "Conflux")).toBe(
        '---\ntitle: "Conflux"\n---\n\n# Heading\n',
      );
    });

    it("replaces existing LF and CRLF frontmatter blocks", () => {
      const lf = "---\ntitle: Old\ndescription: x\n---\n# Body\n";
      expect(withTitleFrontmatter(lf, "New")).toBe('---\ntitle: "New"\n---\n\n# Body\n');

      const crlf = "---\r\ntitle: Old\r\n---\r\n# Body\r\n";
      expect(withTitleFrontmatter(crlf, 'Quoted "Title"')).toBe(
        '---\ntitle: "Quoted \\"Title\\""\n---\n\n# Body\r\n',
      );
    });
  });

  describe("lowercaseLinkTarget & rewriteApiMarkdownLinks", () => {
    it("preserves external URLs and in-page anchors", () => {
      expect(lowercaseLinkTarget("https://Fluxer.js.org/Docs")).toBe("https://Fluxer.js.org/Docs");
      expect(lowercaseLinkTarget("http://Example.com/A")).toBe("http://Example.com/A");
      expect(lowercaseLinkTarget("mailto:Security@Conflux.js.org")).toBe(
        "mailto:Security@Conflux.js.org",
      );
      expect(lowercaseLinkTarget("#Methods")).toBe("#Methods");
    });

    it("lowercases relative paths while preserving dot segments", () => {
      expect(lowercaseLinkTarget("../Classes/Conflux.md")).toBe("../classes/conflux.md");
      expect(lowercaseLinkTarget("./Functions/DefineCommand.md#Usage")).toBe(
        "./functions/definecommand.md#usage",
      );
      expect(lowercaseLinkTarget("/API/Index")).toBe("/api/index");
    });

    it("rewrites markdown links inside document text", () => {
      const md =
        "See [Conflux]( ../Classes/Conflux.md ) and [Site](https://Fluxer.app) and [Top](#Top).";
      expect(rewriteApiMarkdownLinks(md)).toBe(
        "See [Conflux](../classes/conflux.md) and [Site](https://Fluxer.app) and [Top](#Top).",
      );
    });
  });

  describe("apiGroupFromHref & buildGroupedSidebar", () => {
    it("classifies routes into their respective API groups", () => {
      expect(apiGroupFromHref("/api/")).toBe("overview");
      expect(apiGroupFromHref("/api/index")).toBe("overview");
      expect(apiGroupFromHref("/api/classes/conflux")).toBe("classes");
      expect(apiGroupFromHref("/api/interfaces/cooldownstore")).toBe("interfaces");
      expect(apiGroupFromHref("/api/functions/definecommand")).toBe("functions");
      expect(apiGroupFromHref("/api/type-aliases/commandcontext")).toBe("types");
    });

    it("groups and sorts sidebar entries in canonical order", () => {
      const grouped = buildGroupedSidebar([
        { title: "RunConflux", href: "/api/functions/runconflux" },
        { title: "DefineCommand", href: "/api/functions/definecommand" },
        { title: "API Reference", href: "/api/" },
        { title: "Conflux", href: "/api/classes/conflux" },
        { title: "CommandContext", href: "/api/type-aliases/commandcontext" },
      ]);

      expect(grouped.groups.map((g) => g.id)).toEqual([
        "overview",
        "classes",
        "interfaces",
        "functions",
        "types",
      ]);
      expect(grouped.groups[3]?.items.map((i) => i.title)).toEqual(["DefineCommand", "RunConflux"]);
      expect(grouped.groups[2]?.items).toEqual([]);
    });
  });

  describe("filesystem post-processing", () => {
    it("collects only markdown files recursively and normalizes filenames", () => {
      const dir = makeTempDir();
      mkdirSync(join(dir, "classes"), { recursive: true });
      writeFileSync(join(dir, "classes", "Conflux.md"), "# Conflux\n");
      writeFileSync(join(dir, "classes", "notes.txt"), "ignored");

      expect(collectMarkdownFiles(dir)).toHaveLength(1);
      normalizeApiFileNames(dir);
      expect(existsSync(join(dir, "classes", "conflux.md"))).toBe(true);
    });

    it("post-processes generated API docs and writes grouped sidebar manifest", () => {
      const websiteRoot = makeTempDir();
      const outDir = join(websiteRoot, "api");
      const groupedSidebarPath = join(
        websiteRoot,
        ".vitepress",
        "data",
        "api-sidebar-grouped.json",
      );

      mkdirSync(join(outDir, "classes"), { recursive: true });
      mkdirSync(join(outDir, "functions"), { recursive: true });

      writeFileSync(join(outDir, "README.md"), "# Index\nSee [Conflux](classes/Conflux.md).\n");
      writeFileSync(
        join(outDir, "classes", "Conflux.md"),
        "# Conflux\nCalls [defineCommand](../functions/DefineCommand.md).\n",
      );
      writeFileSync(join(outDir, "functions", "DefineCommand.md"), "# defineCommand\n");

      const sidebar = processGeneratedApiDocs({
        websiteRoot,
        outDir,
        groupedSidebarPath,
      });

      expect(sidebar).toEqual([
        { title: "API Reference", href: "/api/" },
        { title: "Conflux", href: "/api/classes/conflux" },
        { title: "Definecommand", href: "/api/functions/definecommand" },
      ]);

      expect(existsSync(join(outDir, "README.md"))).toBe(false);
      expect(readFileSync(join(outDir, "index.md"), "utf8")).toBe(
        '---\ntitle: "API Reference"\n---\n\n# Index\nSee [Conflux](classes/conflux.md).\n',
      );
      expect(readFileSync(join(outDir, "classes", "conflux.md"), "utf8")).toBe(
        '---\ntitle: "Conflux"\n---\n\n# Conflux\nCalls [defineCommand](../functions/definecommand.md).\n',
      );

      const manifest = JSON.parse(readFileSync(groupedSidebarPath, "utf8")) as {
        groups: { id: string; items: { title: string; href: string }[] }[];
      };
      expect(manifest.groups.find((g) => g.id === "overview")?.items).toEqual([
        { title: "API Reference", href: "/api/" },
      ]);
      expect(manifest.groups.find((g) => g.id === "classes")?.items).toEqual([
        { title: "Conflux", href: "/api/classes/conflux" },
      ]);
    });
  });
});
