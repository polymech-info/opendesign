import * as fabric from "fabric";
import type { MermaidShape } from "../../design/mermaid";
import { mermaidNodeSize } from "../../design/mermaid";
import type { SequenceParticipantKind } from "../../design/mermaid-sequence";
import { applyConnectorPatch, bindConnectorEnds, createConnector, syncConnectorsBoundTo } from "./connectors";
import { borderPointToward } from "./diagram-snap";
import {
  canvasIsSequenceMode,
  createMermaidNodeObject,
  createSequenceParticipantObject,
  readLiveCanvasMermaid,
  writeLiveCanvasMermaid,
} from "./diagram-nodes";
import { diagramNodeId } from "./diagram-snap";
import { adoptDiagramNode, surroundingSubgraphForInsert } from "./diagram-subgraph";
import { sceneBounds, type ScenePoint } from "./snap-guides";

export const DIAGRAM_CONNECT_MISS_EVENT = "opend-diagram-connect-miss";

export type DiagramConnectMiss = {
  fromId: string;
  fromPoint: ScenePoint;
  drop: ScenePoint;
  clientX: number;
  clientY: number;
};

export type DiagramInsertPick =
  | { kind: "flowchart"; shape: MermaidShape }
  | { kind: "sequence"; role: SequenceParticipantKind };

function findNode(canvas: fabric.Canvas, id: string): fabric.FabricObject | null {
  return canvas.getObjects().find((obj) => diagramNodeId(obj) === id) ?? null;
}

function addLifeline(canvas: fabric.Canvas, node: fabric.FabricObject, canvasHeight: number) {
  const id = diagramNodeId(node);
  const left = (node.left || 0) + ((node.width || 148) * (node.scaleX || 1)) / 2;
  const life = new fabric.Line([0, 0, 0, Math.max(180, canvasHeight - 88)], {
    left,
    top: 88,
    stroke: "#94a3b8",
    strokeWidth: 1.5,
    strokeDashArray: [4, 4],
    selectable: false,
    evented: false,
  });
  (life as { _id?: string })._id = `${id}_life`;
  (life as { _seqLifeline?: string })._seqLifeline = id;
  canvas.add(life);
}

function connectNodes(
  canvas: fabric.Canvas,
  from: fabric.FabricObject,
  to: fabric.FabricObject,
  start: ScenePoint,
) {
  const fromBox = sceneBounds(from);
  const toBox = sceneBounds(to);
  const startBorder = borderPointToward(fromBox, start, { x: toBox.cx, y: toBox.cy });
  const endBorder = borderPointToward(toBox, { x: toBox.cx, y: toBox.cy }, startBorder);
  const connector = createConnector("arrow", canvas.getWidth(), canvas.getHeight());
  applyConnectorPatch(connector, { start: startBorder, end: endBorder });
  (connector as { _from?: string; _to?: string })._from = diagramNodeId(from);
  (connector as { _from?: string; _to?: string })._to = diagramNodeId(to);
  canvas.add(connector);
  bindConnectorEnds(canvas, connector);
  syncConnectorsBoundTo(canvas, diagramNodeId(from));
  syncConnectorsBoundTo(canvas, diagramNodeId(to));
  canvas.setActiveObject(to);
  canvas.requestRenderAll();
  return connector;
}

export async function insertConnectedDiagramNode(
  canvas: fabric.Canvas,
  pick: DiagramInsertPick,
  fromId: string,
  drop: ScenePoint,
  canvasWidth: number,
  canvasHeight: number,
  fromPoint?: ScenePoint,
): Promise<{ node: fabric.FabricObject; width: number; height: number } | null> {
  const from = findNode(canvas, fromId);
  if (!from) return null;
  const start = fromPoint ?? { x: sceneBounds(from).cx, y: sceneBounds(from).cy };

  if (pick.kind === "sequence" || canvasIsSequenceMode(canvas)) {
    const role: SequenceParticipantKind = pick.kind === "sequence" ? pick.role : "participant";
    const live = readLiveCanvasMermaid(canvas);
    writeLiveCanvasMermaid(canvas, {
      type: "sequence",
      autonumber: live?.type === "sequence" ? live.autonumber === true : false,
    });
    const node = await createSequenceParticipantObject(canvas, role, canvasWidth, canvasHeight, role === "actor" ? "Actor" : "Participant");
    if (!node) return null;
    const width = (node.width || 148) * (node.scaleX || 1);
    const left = Math.max(24, drop.x - width / 2);
    node.set({ left, top: 36 });
    node.setCoords();
    canvas.add(node);
    addLifeline(canvas, node, canvasHeight);
    connectNodes(canvas, from, node, start);
    return {
      node,
      width: Math.max(canvasWidth, Math.ceil(left + width + 24)),
      height: canvasHeight,
    };
  }

  if (!readLiveCanvasMermaid(canvas)) writeLiveCanvasMermaid(canvas, { type: "flowchart", direction: "TD" });
  const shape = pick.kind === "flowchart" ? pick.shape : "rect";
  const label = "Node";
  const size = mermaidNodeSize(shape, label);
  const left = drop.x - size.w / 2;
  const top = drop.y - size.h / 2;
  const node = await createMermaidNodeObject(canvas, shape, canvasWidth, canvasHeight, label, { left, top });
  if (!node) return null;
  canvas.add(node);
  adoptDiagramNode(canvas, node, surroundingSubgraphForInsert(canvas, from, drop));
  connectNodes(canvas, from, node, start);
  return {
    node,
    width: Math.max(canvasWidth, Math.ceil(left + size.w + 24)),
    height: Math.max(canvasHeight, Math.ceil(top + size.h + 24)),
  };
}

export function sceneToClient(canvas: fabric.Canvas, point: ScenePoint): { x: number; y: number } {
  const el = canvas.upperCanvasEl ?? canvas.lowerCanvasEl;
  const rect = el.getBoundingClientRect();
  const cssW = el.clientWidth || rect.width || 1;
  const cssH = el.clientHeight || rect.height || 1;
  return {
    x: rect.left + (point.x / cssW) * rect.width,
    y: rect.top + (point.y / cssH) * rect.height,
  };
}
