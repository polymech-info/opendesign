import * as fabric from "fabric";
import { edgeEnds, type MermaidDirection } from "../../design/mermaid";
import {
  applyConnectorPatch,
  isConnectorObject,
  readConnector,
  syncConnectorLabels,
  syncConnectorsBoundTo,
} from "./connectors";
import { applyMermaidNodeLabel, readMermaidNodeLabel, writeLiveCanvasMermaid } from "./diagram-nodes";
import { diagramNodeId, isDiagramNode } from "./diagram-snap";
import { sceneBounds } from "./snap-guides";

type LayoutObject = {
  type?: string;
  left?: number;
  top?: number;
  width?: number;
  height?: number;
  _id?: string;
  _mermaidNode?: boolean;
  _mermaidSubgraph?: boolean;
  _isConnector?: boolean;
  _from?: string;
  _to?: string;
  _edgeLabelFor?: string;
  _connector?: { start?: { x: number; y: number }; end?: { x: number; y: number } };
};

function objectId(obj: fabric.FabricObject): string {
  return typeof (obj as { _id?: string })._id === "string" ? (obj as { _id?: string })._id || "" : "";
}

function liveById(canvas: fabric.Canvas): Map<string, fabric.FabricObject> {
  const map = new Map<string, fabric.FabricObject>();
  for (const obj of canvas.getObjects()) {
    const id = objectId(obj);
    if (id) map.set(id, obj);
  }
  return map;
}

function place(obj: fabric.FabricObject, left: number, top: number, width?: number, height?: number) {
  const next: Record<string, number> = { left, top };
  if (width && width > 0) next.width = width;
  if (height && height > 0) next.height = height;
  obj.set(next);
  if (obj instanceof fabric.Group && typeof obj.triggerLayout === "function") obj.triggerLayout();
  obj.setCoords();
}

export function applyMermaidLayoutToCanvas(
  canvas: fabric.Canvas,
  layoutJson: string,
  direction: MermaidDirection,
): boolean {
  let parsed: { objects?: LayoutObject[] } = {};
  try {
    parsed = JSON.parse(layoutJson || "{}") as { objects?: LayoutObject[] };
  } catch {
    return false;
  }
  const layoutObjects = Array.isArray(parsed.objects) ? parsed.objects : [];
  const live = liveById(canvas);
  const layoutNodes = layoutObjects.filter((obj) => obj._mermaidNode && obj._id);
  if (!layoutNodes.length) return false;
  for (const node of layoutNodes) {
    if (!live.get(node._id || "")) return false;
  }

  for (const item of layoutObjects) {
    if (!item._id) continue;
    const target = live.get(item._id);
    if (!target) continue;
    if (item._mermaidNode || item._mermaidSubgraph || item._edgeLabelFor) {
      place(target, Number(item.left) || 0, Number(item.top) || 0, Number(item.width) || undefined, Number(item.height) || undefined);
      if (item._mermaidNode) applyMermaidNodeLabel(target, readMermaidNodeLabel(target));
    }
  }

  const used = new Set<fabric.FabricObject>();
  for (const item of layoutObjects) {
    if (!item._isConnector) continue;
    const match = canvas.getObjects().find((obj) => {
      if (used.has(obj) || !isConnectorObject(obj)) return false;
      const tagged = obj as fabric.FabricObject & { _from?: string; _to?: string; _id?: string };
      if (item._id && tagged._id === item._id) return true;
      return tagged._from === item._from && tagged._to === item._to;
    });
    if (!match) continue;
    used.add(match);
    const fromObj = item._from ? live.get(item._from) : undefined;
    const toObj = item._to ? live.get(item._to) : undefined;
    if (fromObj && toObj) {
      const from = sceneBounds(fromObj);
      const to = sceneBounds(toObj);
      const ends = edgeEnds(
        { x: from.left, y: from.top, w: from.right - from.left, h: from.bottom - from.top },
        { x: to.left, y: to.top, w: to.right - to.left, h: to.bottom - to.top },
        direction,
      );
      applyConnectorPatch(match, { start: ends.start, end: ends.end });
    } else if (item._connector?.start && item._connector.end) {
      applyConnectorPatch(match, { start: item._connector.start, end: item._connector.end });
    } else {
      const spec = readConnector(match);
      if (spec) applyConnectorPatch(match, spec);
    }
  }

  for (const obj of canvas.getObjects()) {
    if (isDiagramNode(obj)) syncConnectorsBoundTo(canvas, diagramNodeId(obj));
  }
  writeLiveCanvasMermaid(canvas, { type: "flowchart", direction });
  syncConnectorLabels(canvas);
  canvas.requestRenderAll();
  return true;
}
