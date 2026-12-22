import * as fabric from "fabric";
import { sanitizeMermaidId } from "../../design/mermaid";
import { readObjectId } from "./object-identity";
import { canvasDisplayScale, sceneBounds, type Bounds, type ScenePoint } from "./snap-guides";

type DiagramObject = fabric.FabricObject & {
  _mermaidNode?: boolean;
  _shapeKind?: string;
  _elementName?: string;
  _isElementGroup?: boolean;
  _isConnector?: boolean;
  _isBalloon?: boolean;
  _from?: string;
  _to?: string;
};

const NODE_PAD_SCREEN_PX = 18;

function isMarkup(obj: fabric.FabricObject): boolean {
  const tagged = obj as DiagramObject;
  return tagged._isConnector === true || tagged._isBalloon === true;
}

export function canvasLooksLikeDiagram(canvas: fabric.Canvas | fabric.StaticCanvas | null | undefined): boolean {
  if (!canvas) return false;
  if ((canvas as { _mermaid?: unknown })._mermaid) return true;
  return canvas.getObjects().some((obj) => (obj as DiagramObject)._mermaidNode === true);
}

export function isDiagramNode(obj: fabric.FabricObject | null | undefined): obj is DiagramObject {
  if (!obj || isMarkup(obj)) return false;
  const tagged = obj as DiagramObject;
  return tagged._mermaidNode === true || typeof tagged._shapeKind === "string" || tagged._isElementGroup === true;
}

export function tagLibraryElementAsDiagramNode(obj: fabric.FabricObject) {
  const tagged = obj as DiagramObject;
  tagged._mermaidNode = true;
  if (!tagged._shapeKind) tagged._shapeKind = "rect";
}

export function promoteDiagramLibraryNodes(canvas: fabric.Canvas | fabric.StaticCanvas) {
  if (!canvasLooksLikeDiagram(canvas)) return;
  for (const obj of canvas.getObjects()) {
    const tagged = obj as DiagramObject;
    if (tagged._mermaidNode || isMarkup(obj)) continue;
    if (tagged._isElementGroup || tagged._elementName) tagLibraryElementAsDiagramNode(obj);
  }
}

export function diagramNodeId(obj: fabric.FabricObject): string {
  return sanitizeMermaidId(readObjectId(obj) || (obj as DiagramObject)._elementName || "node");
}

function diagramNodeBoxes(
  canvas: fabric.Canvas,
  skip?: fabric.FabricObject | null,
): Array<{ id: string; box: Bounds; obj: fabric.FabricObject }> {
  const diagram = canvasLooksLikeDiagram(canvas);
  const out: Array<{ id: string; box: Bounds; obj: fabric.FabricObject }> = [];
  for (const obj of canvas.getObjects()) {
    if (skip && obj === skip) continue;
    if (!obj.visible || isMarkup(obj)) continue;
    if (diagram) {
      if (!(obj as DiagramObject)._mermaidNode && !isDiagramNode(obj)) continue;
    } else if (!isDiagramNode(obj)) {
      continue;
    }
    out.push({ id: diagramNodeId(obj), box: sceneBounds(obj), obj });
  }
  return out;
}

function contains(box: Bounds, point: ScenePoint, pad: number): boolean {
  return point.x >= box.left - pad && point.x <= box.right + pad && point.y >= box.top - pad && point.y <= box.bottom + pad;
}

function distanceToBox(box: Bounds, point: ScenePoint): number {
  const x = Math.min(box.right, Math.max(box.left, point.x));
  const y = Math.min(box.bottom, Math.max(box.top, point.y));
  return Math.hypot(point.x - x, point.y - y);
}

function boxEntryPoint(from: ScenePoint, to: ScenePoint, box: Bounds): ScenePoint | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  let t0 = 0;
  let t1 = 1;
  const clip = (p: number, q: number) => {
    if (Math.abs(p) < 1e-9) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  if (!clip(-dx, from.x - box.left)) return null;
  if (!clip(dx, box.right - from.x)) return null;
  if (!clip(-dy, from.y - box.top)) return null;
  if (!clip(dy, box.bottom - from.y)) return null;
  if (t0 <= 0 || t0 > t1) return null;
  return { x: from.x + dx * t0, y: from.y + dy * t0 };
}

export function nearestBorderPoint(box: Bounds, point: ScenePoint): ScenePoint {
  const clamped = {
    x: Math.min(box.right, Math.max(box.left, point.x)),
    y: Math.min(box.bottom, Math.max(box.top, point.y)),
  };
  const inside = point.x > box.left && point.x < box.right && point.y > box.top && point.y < box.bottom;
  if (!inside) {
    const dxLeft = Math.abs(point.x - box.left);
    const dxRight = Math.abs(point.x - box.right);
    const dyTop = Math.abs(point.y - box.top);
    const dyBottom = Math.abs(point.y - box.bottom);
    const nearest = Math.min(dxLeft, dxRight, dyTop, dyBottom);
    if (nearest === dxLeft) return { x: box.left, y: clamped.y };
    if (nearest === dxRight) return { x: box.right, y: clamped.y };
    if (nearest === dyTop) return { x: clamped.x, y: box.top };
    return { x: clamped.x, y: box.bottom };
  }
  const dxLeft = point.x - box.left;
  const dxRight = box.right - point.x;
  const dyTop = point.y - box.top;
  const dyBottom = box.bottom - point.y;
  const nearest = Math.min(dxLeft, dxRight, dyTop, dyBottom);
  if (nearest === dxLeft) return { x: box.left, y: point.y };
  if (nearest === dxRight) return { x: box.right, y: point.y };
  if (nearest === dyTop) return { x: point.x, y: box.top };
  return { x: point.x, y: box.bottom };
}

export function borderPointToward(box: Bounds, point: ScenePoint, from?: ScenePoint | null): ScenePoint {
  if (from) {
    const entry = boxEntryPoint(from, point, box) ?? boxEntryPoint(from, { x: box.cx, y: box.cy }, box);
    if (entry) return entry;
  }
  return nearestBorderPoint(box, point);
}

function pickDiagramNode(
  canvas: fabric.Canvas,
  point: ScenePoint,
  skip: fabric.FabricObject,
  from?: ScenePoint | null,
): { point: ScenePoint; nodeId: string } | null {
  const pad = NODE_PAD_SCREEN_PX / Math.max(canvasDisplayScale(canvas), 0.05);
  let best: { point: ScenePoint; nodeId: string; d: number; inside: boolean } | null = null;
  for (const node of diagramNodeBoxes(canvas, skip)) {
    if (!contains(node.box, point, pad)) continue;
    const inside = contains(node.box, point, 0);
    const border = borderPointToward(node.box, point, from);
    const d = distanceToBox(node.box, point);
    if (inside) {
      best = { point: border, nodeId: node.id, d, inside: true };
      continue;
    }
    if (best?.inside) continue;
    if (!best || d < best.d) best = { point: border, nodeId: node.id, d, inside: false };
  }
  return best ? { point: best.point, nodeId: best.nodeId } : null;
}

export function snapConnectorToDiagramNodes(
  canvas: fabric.Canvas,
  point: ScenePoint,
  skip: fabric.FabricObject,
  from?: ScenePoint | null,
): { point: ScenePoint; nodeId: string } | null {
  return pickDiagramNode(canvas, point, skip, from);
}

export function connectorNodeHit(
  canvas: fabric.Canvas,
  connector: fabric.FabricObject,
  point: ScenePoint,
): string {
  return pickDiagramNode(canvas, point, connector)?.nodeId || "";
}
