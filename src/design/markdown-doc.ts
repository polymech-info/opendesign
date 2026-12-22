import { defaultFlowchartSource, looksLikeDiagramCanvas, mermaidFence } from "./mermaid";
import { mermaidFromCanvasJson } from "./mermaid-canvas";

export type MermaidFence = {
  index: number;
  start: number;
  end: number;
  info: string;
  source: string;
  pageId?: string;
};

const FENCE_RE = /```([^\n`]*)\n([\s\S]*?)```/g;
const PAGE_RE = /^\s*%%\s*opend-page:\s*(\S+)\s*$/m;

export function defaultMarkdown(name: string): string {
  const title = name.trim() || "Untitled Design";
  return `# ${title}\n`;
}

export function defaultDiagramMarkdown(name: string, source = defaultFlowchartSource(), pageId?: string): string {
  return `${defaultMarkdown(name)}\n${mermaidFence(source, pageId)}\n`;
}

export function stripPageBinding(source: string): { source: string; pageId?: string } {
  const match = source.match(PAGE_RE);
  if (!match) return { source: source.trim() };
  return {
    source: source.replace(PAGE_RE, "").trim(),
    pageId: match[1],
  };
}

export function listMermaidFences(markdown: string): MermaidFence[] {
  const fences: MermaidFence[] = [];
  const re = new RegExp(FENCE_RE.source, "g");
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = re.exec(markdown))) {
    const info = (match[1] || "").trim();
    const lang = info.split(/\s+/)[0]?.toLowerCase() || "";
    if (lang !== "mermaid" && lang !== "mmd") continue;
    const bound = stripPageBinding(match[2] || "");
    fences.push({
      index,
      start: match.index,
      end: match.index + match[0].length,
      info,
      source: bound.source,
      pageId: bound.pageId,
    });
    index += 1;
  }
  return fences;
}

export function replaceMermaidFence(markdown: string, index: number, source: string, pageId?: string): string {
  const fences = listMermaidFences(markdown);
  const fence = fences[index];
  if (!fence) return markdown;
  const next = mermaidFence(source, pageId ?? fence.pageId);
  return markdown.slice(0, fence.start) + next + markdown.slice(fence.end);
}

export function insertMermaidFence(markdown: string, source = defaultFlowchartSource(), pageId?: string): string {
  const base = markdown.trimEnd();
  return `${base}${base ? "\n\n" : ""}${mermaidFence(source, pageId)}\n`;
}

export function duplicateMermaidFence(markdown: string, index: number): string {
  const fences = listMermaidFences(markdown);
  const fence = fences[index];
  if (!fence) return markdown;
  const copy = mermaidFence(fence.source);
  return `${markdown.slice(0, fence.end)}\n\n${copy}${markdown.slice(fence.end)}`;
}

export function bindFencePage(markdown: string, index: number, pageId: string): string {
  const fences = listMermaidFences(markdown);
  const fence = fences[index];
  if (!fence) return markdown;
  return replaceMermaidFence(markdown, index, fence.source, pageId);
}

export function githubMarkdown(opts: {
  name: string;
  markdown?: string | null;
  pages?: Array<{ id: string; canvas_json?: string }>;
}): string {
  const pages = opts.pages ?? [];
  let markdown = (opts.markdown ?? "").trim();
  if (!markdown) {
    const diagramPage = pages.find((page) => page.canvas_json && looksLikeDiagramCanvas(page.canvas_json));
    if (diagramPage?.canvas_json) {
      const { source } = mermaidFromCanvasJson(diagramPage.canvas_json);
      markdown = defaultDiagramMarkdown(opts.name, source).trim();
    } else {
      markdown = defaultMarkdown(opts.name).trim();
    }
  }
  const fences = listMermaidFences(markdown);
  for (const fence of [...fences].reverse()) {
    markdown = replaceMermaidFence(markdown, fence.index, fence.source, "");
  }
  return markdown.endsWith("\n") ? markdown : `${markdown}\n`;
}
