import {
  canvasJsonFromMermaid,
  isFlowchartMermaid,
  type CanvasSize,
  type MermaidLayout,
  type MermaidLayoutBox,
} from "../../design/mermaid";
import { renderMermaidSvg } from "./mermaid-render";

let seq = 0;

function parseTranslate(transform: string | null): { x: number; y: number } {
  const match = transform?.match(/translate\(\s*([-\d.]+)[,\s]+([-\d.]+)\s*\)/);
  return { x: Number(match?.[1] || 0), y: Number(match?.[2] || 0) };
}

function nodeIdFromDomId(domId: string, renderId: string): string {
  const prefixes = [`${renderId}-flowchart-`, "flowchart-"];
  let rest = domId;
  for (const prefix of prefixes) {
    if (rest.startsWith(prefix)) {
      rest = rest.slice(prefix.length);
      break;
    }
  }
  return rest.replace(/-\d+$/, "");
}

function subgraphIdFromDomId(domId: string, renderId: string): string {
  return domId.startsWith(`${renderId}-`) ? domId.slice(renderId.length + 1) : domId;
}

function readBox(el: SVGGraphicsElement, origin: { x: number; y: number }): MermaidLayoutBox | null {
  try {
    const box = el.getBBox();
    if (!box.width && !box.height) return null;
    return {
      x: box.x - origin.x,
      y: box.y - origin.y,
      w: box.width,
      h: box.height,
    };
  } catch {
    return null;
  }
}

export function extractMermaidLayout(svgText: string, renderId: string): MermaidLayout | null {
  if (typeof document === "undefined") return null;
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = "position:absolute;left:-100000px;top:0;width:0;height:0;overflow:hidden;";
  host.innerHTML = svgText;
  document.body.appendChild(host);
  try {
    const svg = host.querySelector("svg");
    if (!svg) return null;
    const viewBox = (svg.getAttribute("viewBox") || "0 0 0 0").split(/\s+/).map(Number);
    const origin = { x: viewBox[0] || 0, y: viewBox[1] || 0 };
    const width = viewBox[2] || svg.clientWidth || 1;
    const height = viewBox[3] || svg.clientHeight || 1;
    const nodes: Record<string, MermaidLayoutBox> = {};
    for (const group of svg.querySelectorAll<SVGGraphicsElement>("g.node")) {
      const id = nodeIdFromDomId(group.id || "", renderId);
      if (!id) continue;
      const local = readBox(group, { x: 0, y: 0 });
      const shift = parseTranslate(group.getAttribute("transform"));
      if (!local) continue;
      nodes[id] = {
        x: shift.x + local.x - origin.x,
        y: shift.y + local.y - origin.y,
        w: local.w,
        h: local.h,
      };
    }
    const subgraphs: Record<string, MermaidLayoutBox> = {};
    for (const group of svg.querySelectorAll<SVGGraphicsElement>("g.cluster")) {
      const id = subgraphIdFromDomId(group.id || "", renderId);
      const rect = group.querySelector("rect");
      if (!id || !rect) continue;
      subgraphs[id] = {
        x: Number(rect.getAttribute("x") || 0) - origin.x,
        y: Number(rect.getAttribute("y") || 0) - origin.y,
        w: Number(rect.getAttribute("width") || 0),
        h: Number(rect.getAttribute("height") || 0),
      };
    }
    if (!Object.keys(nodes).length) return null;
    return { nodes, subgraphs, width, height };
  } finally {
    host.remove();
  }
}

export async function canvasJsonFromMermaidLayout(
  source: string,
  size: CanvasSize,
): Promise<string> {
  if (!isFlowchartMermaid(source)) {
    throw new Error("Canvas editing supports flowchart diagrams.");
  }
  try {
    const svg = await renderMermaidSvg(source);
    const renderId = svg.match(/<svg[^>]*\sid="([^"]+)"/)?.[1] || `opend-layout-${++seq}`;
    const layout = extractMermaidLayout(svg, renderId);
    return canvasJsonFromMermaid(source, size, layout ?? undefined);
  } catch (err) {
    if (err instanceof Error && /flowchart diagrams/.test(err.message)) throw err;
    return canvasJsonFromMermaid(source, size);
  }
}
