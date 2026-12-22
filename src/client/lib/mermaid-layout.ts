import {
  canvasJsonFromMermaidSource,
} from "../../design/mermaid-canvas";
import {
  isCanvasEditableMermaid,
  isFlowchartMermaid,
  isSequenceMermaid,
  parseMermaidFlowchart,
  type CanvasSize,
  type MermaidLayout,
  type MermaidLayoutBox,
} from "../../design/mermaid";
import { parseMermaidSequence, type SequenceLayout } from "../../design/mermaid-sequence";
import { renderMermaidSvg } from "./mermaid-render";

let seq = 0;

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

function inViewBox(
  el: SVGGraphicsElement,
  inverseRoot: DOMMatrix,
  origin: { x: number; y: number },
): MermaidLayoutBox | null {
  const local = el.getScreenCTM();
  if (!local) return null;
  const matrix = inverseRoot.multiply(local);
  const box = el.getBBox();
  const corners = [box.x, box.x + box.width].flatMap((x) =>
    [box.y, box.y + box.height].map((y) => new DOMPoint(x, y).matrixTransform(matrix)),
  );
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  if (![...xs, ...ys].every(Number.isFinite)) return null;
  const w = Math.max(...xs) - Math.min(...xs);
  const h = Math.max(...ys) - Math.min(...ys);
  if (w <= 0 && h <= 0) return null;
  return { x: Math.min(...xs) - origin.x, y: Math.min(...ys) - origin.y, w, h };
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

function prepareLayoutSvg(svg: SVGSVGElement): {
  origin: { x: number; y: number };
  width: number;
  height: number;
  inverseRoot: DOMMatrix;
} | null {
  const viewBox = svg.viewBox?.baseVal;
  const origin = { x: viewBox?.x || 0, y: viewBox?.y || 0 };
  const width = viewBox?.width || svg.clientWidth || 1;
  const height = viewBox?.height || svg.clientHeight || 1;
  if (!(width > 0 && height > 0)) return null;
  svg.style.width = `${width}px`;
  svg.style.height = `${height}px`;
  svg.style.maxWidth = "none";
  const rootMatrix = svg.getScreenCTM();
  if (!rootMatrix) return null;
  return { origin, width, height, inverseRoot: rootMatrix.inverse() };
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
    const prepared = prepareLayoutSvg(svg);
    if (!prepared) return null;
    const { origin, width, height, inverseRoot } = prepared;
    const nodes: Record<string, MermaidLayoutBox> = Object.create(null);
    for (const group of svg.querySelectorAll<SVGGraphicsElement>("g.node")) {
      const id = nodeIdFromDomId(group.id || "", renderId);
      const box = inViewBox(group, inverseRoot, origin);
      if (id && box) nodes[id] = box;
    }
    const subgraphs: Record<string, MermaidLayoutBox> = Object.create(null);
    for (const group of svg.querySelectorAll<SVGGraphicsElement>("g.cluster")) {
      const id = subgraphIdFromDomId(group.id || "", renderId);
      const rect = group.querySelector("rect");
      const box = rect && inViewBox(rect, inverseRoot, origin);
      if (id && box) subgraphs[id] = box;
    }
    if (!Object.keys(nodes).length) return null;
    return { nodes, subgraphs, width, height };
  } finally {
    host.remove();
  }
}

function clusterSequenceFragments(boxes: MermaidLayoutBox[]): MermaidLayoutBox[] {
  const clusters: MermaidLayoutBox[] = [];
  for (const box of boxes) {
    const hit = clusters.find(
      (cluster) =>
        box.x <= cluster.x + cluster.w + 12 &&
        box.x + box.w >= cluster.x - 12 &&
        box.y <= cluster.y + cluster.h + 12 &&
        box.y + box.h >= cluster.y - 12,
    );
    if (!hit) {
      clusters.push({ ...box });
      continue;
    }
    const right = Math.max(hit.x + hit.w, box.x + box.w);
    const bottom = Math.max(hit.y + hit.h, box.y + box.h);
    hit.x = Math.min(hit.x, box.x);
    hit.y = Math.min(hit.y, box.y);
    hit.w = right - hit.x;
    hit.h = bottom - hit.y;
  }
  return clusters.sort((a, b) => a.y - b.y || a.x - b.x);
}

export function extractSequenceLayout(svgText: string): SequenceLayout | null {
  if (typeof document === "undefined") return null;
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = "position:absolute;left:-100000px;top:0;width:0;height:0;overflow:hidden;";
  host.innerHTML = svgText;
  document.body.appendChild(host);
  try {
    const svg = host.querySelector("svg");
    if (!svg) return null;
    const prepared = prepareLayoutSvg(svg);
    if (!prepared) return null;
    const { origin, width, height, inverseRoot } = prepared;
    const actors = [...svg.querySelectorAll<SVGGraphicsElement>("rect.actor, rect.actor-top")];
    const participants: Record<string, MermaidLayoutBox> = {};
    const participantBoxes = actors
      .map((el) => inViewBox(el, inverseRoot, origin) ?? readBox(el, origin))
      .filter((box): box is MermaidLayoutBox => !!box)
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .filter((box, index, all) => index === 0 || box.y <= all[0].y + 8);
    participantBoxes.forEach((box, index) => {
      participants[`P${index + 1}`] = box;
    });
    const messages = [...svg.querySelectorAll<SVGGraphicsElement>("line.messageLine0, line.messageLine1, .messageLine0, .messageLine1")]
      .map((el) => inViewBox(el, inverseRoot, origin) ?? readBox(el, origin))
      .filter((box): box is MermaidLayoutBox => !!box)
      .sort((a, b) => a.y - b.y);
    const notes = [...svg.querySelectorAll<SVGGraphicsElement>("rect.note")]
      .map((el) => inViewBox(el, inverseRoot, origin) ?? readBox(el, origin))
      .filter((box): box is MermaidLayoutBox => !!box)
      .sort((a, b) => a.y - b.y);
    const loopBoxes = [...svg.querySelectorAll<SVGGraphicsElement>("line.loopLine, .loopLine")]
      .map((el) => inViewBox(el, inverseRoot, origin) ?? readBox(el, origin))
      .filter((box): box is MermaidLayoutBox => !!box);
    const fragments = clusterSequenceFragments(
      loopBoxes.length
        ? loopBoxes
        : [...svg.querySelectorAll<SVGGraphicsElement>("rect.labelBox")]
            .map((el) => inViewBox(el, inverseRoot, origin) ?? readBox(el, origin))
            .filter((box): box is MermaidLayoutBox => !!box),
    );
    if (!participantBoxes.length) return null;
    return { participants, participantBoxes, messages, notes, fragments, width, height };
  } finally {
    host.remove();
  }
}

export async function canvasJsonFromMermaidLayout(
  source: string,
  size: CanvasSize,
): Promise<string> {
  if (!isCanvasEditableMermaid(source)) {
    throw new Error("Canvas editing supports flowchart and sequence diagrams.");
  }
  if (isSequenceMermaid(source)) parseMermaidSequence(source);
  else parseMermaidFlowchart(source);
  try {
    const svg = await renderMermaidSvg(source);
    const renderId = svg.match(/<svg[^>]*\sid="([^"]+)"/)?.[1] || `opend-layout-${++seq}`;
    if (isSequenceMermaid(source)) {
      return canvasJsonFromMermaidSource(source, size, extractSequenceLayout(svg) ?? undefined);
    }
    const layout = isFlowchartMermaid(source) ? extractMermaidLayout(svg, renderId) : null;
    return canvasJsonFromMermaidSource(source, size, layout ?? undefined);
  } catch (err) {
    if (err instanceof Error && /flowchart and sequence|Mermaid flowchart|Flowchart link|Could not parse|Unexpected flowchart/.test(err.message)) {
      throw err;
    }
    return canvasJsonFromMermaidSource(source, size);
  }
}
