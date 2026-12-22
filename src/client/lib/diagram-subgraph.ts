import * as fabric from "fabric";
import { diagramNodeId, isDiagramNode } from "./diagram-snap";
import { sceneBounds, type ScenePoint } from "./snap-guides";

type SubgraphTagged = fabric.FabricObject & {
  _id?: string;
  _mermaidSubgraph?: boolean;
  _mermaidParent?: string;
};

const SUBGRAPH_PAD = 20;
const SUBGRAPH_LABEL_H = 28;

function subgraphId(obj: fabric.FabricObject): string {
  const id = (obj as SubgraphTagged)._id;
  return typeof id === "string" ? id.trim() : "";
}

function isSubgraphRect(obj: fabric.FabricObject): boolean {
  return (obj as SubgraphTagged)._mermaidSubgraph === true && obj instanceof fabric.Rect;
}

function subgraphRects(canvas: fabric.Canvas): fabric.Rect[] {
  return canvas.getObjects().filter((obj): obj is fabric.Rect => isSubgraphRect(obj) && obj.visible !== false);
}

function containsPoint(obj: fabric.FabricObject, point: ScenePoint): boolean {
  const box = sceneBounds(obj);
  return point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom;
}

export function nodeSubgraphId(node: fabric.FabricObject): string {
  const parent = (node as SubgraphTagged)._mermaidParent;
  return typeof parent === "string" ? parent.trim() : "";
}

export function innermostSubgraphAt(canvas: fabric.Canvas, point: ScenePoint): string {
  let best: { id: string; area: number } | null = null;
  for (const rect of subgraphRects(canvas)) {
    if (!containsPoint(rect, point)) continue;
    const box = sceneBounds(rect);
    const area = Math.max(1, (box.right - box.left) * (box.bottom - box.top));
    const id = subgraphId(rect);
    if (!id) continue;
    if (!best || area < best.area) best = { id, area };
  }
  return best?.id ?? "";
}

function subgraphChildren(canvas: fabric.Canvas, id: string): fabric.FabricObject[] {
  return canvas.getObjects().filter((obj) => {
    if (obj.visible === false) return false;
    if (isDiagramNode(obj) && nodeSubgraphId(obj) === id) return true;
    return isSubgraphRect(obj) && nodeSubgraphId(obj) === id;
  });
}

function fitSubgraph(canvas: fabric.Canvas, id: string) {
  const rect = subgraphRects(canvas).find((obj) => subgraphId(obj) === id);
  if (!rect) return;
  const children = subgraphChildren(canvas, id);
  if (!children.length) return;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const child of children) {
    const box = sceneBounds(child);
    left = Math.min(left, box.left);
    top = Math.min(top, box.top);
    right = Math.max(right, box.right);
    bottom = Math.max(bottom, box.bottom);
  }
  const nextLeft = Math.min(rect.left || 0, left - SUBGRAPH_PAD);
  const nextTop = Math.min(rect.top || 0, top - SUBGRAPH_PAD - SUBGRAPH_LABEL_H);
  const nextRight = Math.max((rect.left || 0) + (rect.width || 0) * (rect.scaleX || 1), right + SUBGRAPH_PAD);
  const nextBottom = Math.max((rect.top || 0) + (rect.height || 0) * (rect.scaleY || 1), bottom + SUBGRAPH_PAD);
  rect.set({
    left: nextLeft,
    top: nextTop,
    width: Math.max(48, nextRight - nextLeft),
    height: Math.max(40, nextBottom - nextTop),
    scaleX: 1,
    scaleY: 1,
  });
  rect.setCoords();
  const label = canvas.getObjects().find((obj) => subgraphId(obj) === `${id}_label`);
  if (label) {
    label.set({ left: nextLeft + 12, top: nextTop + 8 });
    label.setCoords();
  }
}

function fitSubgraphTree(canvas: fabric.Canvas, id: string) {
  const seen = new Set<string>();
  let current = id;
  while (current && !seen.has(current)) {
    seen.add(current);
    fitSubgraph(canvas, current);
    const rect = subgraphRects(canvas).find((obj) => subgraphId(obj) === current);
    current = rect ? nodeSubgraphId(rect) : "";
  }
}

export function adoptDiagramNode(
  canvas: fabric.Canvas,
  node: fabric.FabricObject,
  fallbackParent = "",
): string {
  if (!isDiagramNode(node)) return "";
  const box = sceneBounds(node);
  const parent = innermostSubgraphAt(canvas, { x: box.cx, y: box.cy }) || fallbackParent.trim();
  (node as SubgraphTagged)._mermaidParent = parent;
  if (parent) fitSubgraphTree(canvas, parent);
  return parent;
}

export function syncDiagramNodeSubgraph(canvas: fabric.Canvas, node: fabric.FabricObject): void {
  if (!isDiagramNode(node)) return;
  const prev = nodeSubgraphId(node);
  const next = adoptDiagramNode(canvas, node);
  if (prev && prev !== next) fitSubgraphTree(canvas, prev);
}

export function surroundingSubgraphForInsert(
  canvas: fabric.Canvas,
  from: fabric.FabricObject,
  drop: ScenePoint,
): string {
  return innermostSubgraphAt(canvas, drop) || nodeSubgraphId(from) || innermostSubgraphAt(canvas, {
    x: sceneBounds(from).cx,
    y: sceneBounds(from).cy,
  });
}
