/**
 * Theme variable map passed to `mermaid.initialize({ theme: "base", themeVariables })`.
 */
export type MermaidThemeVariables = {
  darkMode: boolean;
  background: string;
  primaryColor: string;
  primaryTextColor: string;
  primaryBorderColor: string;
  secondaryColor: string;
  secondaryTextColor: string;
  secondaryBorderColor: string;
  tertiaryColor: string;
  lineColor: string;
  textColor: string;
  nodeBorder: string;
  clusterBkg: string;
  clusterBorder: string;
  edgeLabelBackground: string;
  fontFamily: string;
};

/**
 * Checks whether a Markdown fenced code block info string identifies a Mermaid diagram.
 *
 * @param info - The raw fence info string from a Markdown token (e.g. `"mermaid"` or `" MERMAID "`).
 * @returns `true` when the fence should be rendered as a Mermaid diagram.
 */
export function isMermaidFenceInfo(info: string): boolean {
  return info.trim().toLowerCase() === "mermaid";
}

/**
 * Encodes Mermaid diagram source for safe embedding inside a Vue HTML attribute.
 *
 * @param source - Raw Mermaid diagram markup.
 * @returns Percent-encoded, trimmed Mermaid source string.
 */
export function encodeMermaidSource(source: string): string {
  return encodeURIComponent(source.trim());
}

/**
 * Decodes a percent-encoded Mermaid diagram source string.
 *
 * @remarks
 * Falls back to returning the original input verbatim when malformed percent-encoding
 * sequences are encountered so the diagram fallback block remains readable.
 *
 * @param encoded - The `code` prop passed to `<MermaidDiagram>`.
 * @returns Decoded Mermaid markup, or `encoded` if decoding fails.
 */
export function decodeMermaidSource(encoded: string): string {
  try {
    return decodeURIComponent(encoded);
  } catch {
    return encoded;
  }
}

/**
 * Renders the `<MermaidDiagram>` Vue component tag for a Markdown `mermaid` fence.
 *
 * @param source - Raw Mermaid diagram markup from a Markdown code fence.
 * @returns HTML string invoking `<MermaidDiagram>` with the encoded diagram source.
 */
export function renderMermaidFenceTag(source: string): string {
  return `<MermaidDiagram code="${encodeMermaidSource(source)}" />\n`;
}

/**
 * Generates a unique, DOM-safe element ID for a Mermaid render pass.
 *
 * @param counter - Monotonically increasing render sequence number.
 * @param randomSuffix - Optional alphanumeric suffix; defaults to a random base-36 token.
 * @returns A valid HTML element ID prefixed with `conflux-mermaid-`.
 */
export function createMermaidDiagramId(
  counter: number,
  randomSuffix: string = Math.random().toString(36).slice(2, 8),
): string {
  const sanitized = randomSuffix.replace(/[^a-zA-Z0-9_-]/g, "") || "0";
  return `conflux-mermaid-${counter}-${sanitized}`;
}

/**
 * Returns the Conflux-branded Mermaid theme variables for dark or light mode.
 *
 * @param isDark - Whether the VitePress site is currently in dark mode.
 * @returns Theme variable map tailored to the active color scheme.
 */
export function getMermaidThemeVariables(isDark: boolean): MermaidThemeVariables {
  if (isDark) {
    return {
      darkMode: true,
      background: "#111111",
      primaryColor: "#1a1f14",
      primaryTextColor: "#f5f5f5",
      primaryBorderColor: "#ccff00",
      secondaryColor: "#18181b",
      secondaryTextColor: "#e5e5e5",
      secondaryBorderColor: "#3f3f46",
      tertiaryColor: "#141414",
      lineColor: "#a3e635",
      textColor: "#f5f5f5",
      nodeBorder: "#ccff00",
      clusterBkg: "#141414",
      clusterBorder: "#2e2e32",
      edgeLabelBackground: "#141414",
      fontFamily: "var(--vp-font-family-base)",
    };
  }

  return {
    darkMode: false,
    background: "#ffffff",
    primaryColor: "#f0fdf4",
    primaryTextColor: "#141414",
    primaryBorderColor: "#387300",
    secondaryColor: "#f4f4f5",
    secondaryTextColor: "#18181b",
    secondaryBorderColor: "#d4d4d8",
    tertiaryColor: "#fafafa",
    lineColor: "#387300",
    textColor: "#18181b",
    nodeBorder: "#387300",
    clusterBkg: "#fafafa",
    clusterBorder: "#d4d4d8",
    edgeLabelBackground: "#ffffff",
    fontFamily: "var(--vp-font-family-base)",
  };
}
