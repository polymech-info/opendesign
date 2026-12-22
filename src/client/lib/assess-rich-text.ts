export type RichTextEditorSupport = {
  supported: boolean;
  reasons: string[];
};

type Blocker = {
  reason: string;
  test: (body: string) => boolean;
};

const EXTENDED_FENCE_LANGS = new Set(["math", "mermaid", "mmd", "xblox", "chart", "csv"]);
const FRONTMATTER_RE = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

const PROSE_BLOCKERS: Blocker[] = [
  { reason: "Container directives (`:::type`)", test: (body) => /^:::[\w-]+/m.test(body) },
  { reason: "LaTeX math (`$…$` or `$$…$$`)", test: (body) => /\$\$[\s\S]+?\$\$|\$(?!\$)[^\n$]+\$/.test(body) },
  { reason: "Citations (`[@key`)", test: (body) => /\[@-?[\w:.@-]+/.test(body) },
  { reason: "Footnotes (`[^id`)", test: (body) => /\[\^[\w-]+\]/.test(body) },
  { reason: "Template variables (`{{name}}`)", test: (body) => /\{\{[\s\w.-]+\}\}/.test(body) },
  { reason: "Raw `<script>` tags", test: (body) => /<script\b/i.test(body) },
  { reason: "Raw HTML elements", test: looksLikeRawHtml },
];

const FENCE_OPEN_RE = /^( {0,3})(`{3,}|~{3,})(.*)$/;

function markdownBody(content: string): string {
  const match = FRONTMATTER_RE.exec(content);
  return match ? content.slice(match[0].length).trimStart() : content;
}

function scanMarkdownCode(body: string): { prose: string; topLevelFenceLangs: string[] } {
  const proseLines: string[] = [];
  const topLevelFenceLangs: string[] = [];
  let fenceMarker: string | null = null;
  let fenceLen = 0;

  for (const rawLine of body.split("\n")) {
    const line = rawLine.replace(/\r$/, "");
    const match = FENCE_OPEN_RE.exec(line);
    if (fenceMarker) {
      const closer = match && match[2][0] === fenceMarker && match[2].length >= fenceLen && !match[3].trim();
      if (closer) {
        fenceMarker = null;
        fenceLen = 0;
      }
      continue;
    }
    if (match) {
      fenceMarker = match[2][0];
      fenceLen = match[2].length;
      const lang = match[3].trim().split(/\s+/)[0]?.toLowerCase() ?? "";
      if (lang) topLevelFenceLangs.push(lang);
      continue;
    }
    proseLines.push(line.replace(/`[^`]*`/g, ""));
  }

  return { prose: proseLines.join("\n"), topLevelFenceLangs };
}

function looksLikeRawHtml(body: string): boolean {
  const re = /<\/?([a-z][\w-]*)([^>]*)>/gi;
  const known =
    /^(script|style|iframe|object|div|span|table|thead|tbody|tr|td|th|pre|img|br|hr|input|ul|ol|li|p|a|section|article|header|footer|nav|svg|video|audio|canvas)$/i;
  for (const match of body.matchAll(re)) {
    const name = match[1] ?? "";
    const rest = match[2] ?? "";
    const token = match[0];
    if (token.startsWith("</") || token.endsWith("/>")) return true;
    if (known.test(name)) return true;
    if (/[\w:-]=/.test(rest)) return true;
  }
  return false;
}

/** Decide whether MDXEditor rich-text mode is safe for this markdown. */
export function assessRichTextEditorSupport(content: string): RichTextEditorSupport {
  const body = markdownBody(content);
  const { prose, topLevelFenceLangs } = scanMarkdownCode(body);
  const reasons = PROSE_BLOCKERS.filter((blocker) => blocker.test(prose)).map((blocker) => blocker.reason);
  if (topLevelFenceLangs.some((lang) => EXTENDED_FENCE_LANGS.has(lang))) {
    reasons.push("Extended code fences (math, mermaid, xblox, …)");
  }
  return { supported: reasons.length === 0, reasons };
}

export function richTextUnsupportedMessage(reasons: string[]): string {
  if (reasons.length === 0) return "";
  if (reasons.length === 1) return `Visual editor unavailable: ${reasons[0]}. Use Source mode.`;
  return `Visual editor unavailable for this document (${reasons.slice(0, 3).join("; ")}${reasons.length > 3 ? "; …" : ""}). Use Source mode.`;
}
