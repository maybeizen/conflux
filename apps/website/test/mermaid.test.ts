import { describe, expect, it } from "vitest";

import {
  createMermaidDiagramId,
  decodeMermaidSource,
  encodeMermaidSource,
  getMermaidThemeVariables,
  isMermaidFenceInfo,
  renderMermaidFenceTag,
} from "../.vitepress/mermaid";

describe("mermaid helpers", () => {
  describe("isMermaidFenceInfo", () => {
    it("matches mermaid case-insensitively with surrounding whitespace", () => {
      expect(isMermaidFenceInfo("mermaid")).toBe(true);
      expect(isMermaidFenceInfo("  MERMAID  ")).toBe(true);
      expect(isMermaidFenceInfo("Mermaid")).toBe(true);
    });

    it("rejects non-mermaid fence info strings", () => {
      expect(isMermaidFenceInfo("")).toBe(false);
      expect(isMermaidFenceInfo("ts")).toBe(false);
      expect(isMermaidFenceInfo("mermaidjs")).toBe(false);
    });
  });

  describe("encodeMermaidSource & decodeMermaidSource", () => {
    it("round-trips multiline diagrams with quotes, arrows, and special characters", () => {
      const source = `
        flowchart LR
          A["User <input> & 'quotes'"] --> B["Conflux v2 → Handler"]
      `;
      const encoded = encodeMermaidSource(source);
      expect(encoded).not.toContain('"');
      expect(encoded).not.toContain("\n");
      expect(decodeMermaidSource(encoded)).toBe(source.trim());
    });

    it("falls back to the raw string when percent-encoding is malformed", () => {
      expect(decodeMermaidSource("%E0%A4%A")).toBe("%E0%A4%A");
      expect(decodeMermaidSource("graph TD; A-->B %ZZ")).toBe("graph TD; A-->B %ZZ");
    });
  });

  describe("renderMermaidFenceTag", () => {
    it("renders a MermaidDiagram component tag with encoded code attribute", () => {
      const tag = renderMermaidFenceTag("graph TD\n  A --> B\n");
      expect(tag).toBe(`<MermaidDiagram code="${encodeMermaidSource("graph TD\n  A --> B")}" />\n`);
    });
  });

  describe("createMermaidDiagramId", () => {
    it("uses sanitized custom suffix when provided", () => {
      expect(createMermaidDiagramId(3, "abc_123")).toBe("conflux-mermaid-3-abc_123");
      expect(createMermaidDiagramId(4, "a b/c!@#")).toBe("conflux-mermaid-4-abc");
      expect(createMermaidDiagramId(5, "!!!")).toBe("conflux-mermaid-5-0");
    });

    it("generates a valid random ID when suffix is omitted", () => {
      const id = createMermaidDiagramId(1);
      expect(id).toMatch(/^conflux-mermaid-1-[a-z0-9]+$/);
    });
  });

  describe("getMermaidThemeVariables", () => {
    it("returns dark-mode palette with neon-lime accents", () => {
      const vars = getMermaidThemeVariables(true);
      expect(vars.darkMode).toBe(true);
      expect(vars.primaryBorderColor).toBe("#ccff00");
      expect(vars.background).toBe("#111111");
    });

    it("returns light-mode palette with accessible emerald accents", () => {
      const vars = getMermaidThemeVariables(false);
      expect(vars.darkMode).toBe(false);
      expect(vars.primaryBorderColor).toBe("#387300");
      expect(vars.background).toBe("#ffffff");
    });
  });
});
