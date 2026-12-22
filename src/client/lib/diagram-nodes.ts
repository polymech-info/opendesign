import * as fabric from "fabric";
import {
  canvasMermaidSettingsFromJson,
  mermaidNodeFabricJson,
  mermaidNodeSize,
  mermaidShapeFromPalette,
  normalizeMermaidDirection,
  sanitizeMermaidId,
  type CanvasMermaidSettings,
  type MermaidDirection,
  type MermaidShape,
} from "../../design/mermaid";
import { bindConnectorEnds, isConnectorObject, moveBoundConnectors } from "./connectors";
import { canvasLooksLikeDiagram, diagramNodeId, isDiagramNode } from "./diagram-snap";
import { installDiagramConnect } from "./diagram-connect";
import { isMermaidNode } from "./element-group";
import { collectIds, nextUnique } from "./object-identity";
import type { ShapeKind } from "./shapes";

export {
  canvasLooksLikeDiagram,
  promoteDiagramLibraryNodes,
  tagLibraryElementAsDiagramNode,
} from "./diagram-snap";

type CanvasWithMermaid = (fabric.Canvas | fabric.StaticCanvas) & { _mermaid?: CanvasMermaidSettings };

export function readLiveCanvasMermaid(
  canvas: fabric.Canvas | fabric.StaticCanvas | null | undefined,
): CanvasMermaidSettings | null {
  if (!canvas) return null;
  const stored = (canvas as CanvasWithMermaid)._mermaid;
  if (stored) return { type: "flowchart", direction: normalizeMermaidDirection(stored.direction) };
  if (!canvasLooksLikeDiagram(canvas)) return null;
  return { type: "flowchart", direction: "TD" };
}

export function writeLiveCanvasMermaid(
  canvas: fabric.Canvas | fabric.StaticCanvas,
  settings: CanvasMermaidSettings | null,
) {
  (canvas as CanvasWithMermaid)._mermaid = settings
    ? { type: "flowchart", direction: normalizeMermaidDirection(settings.direction) }
    : undefined;
}

export function restoreLiveCanvasMermaid(canvas: fabric.Canvas | fabric.StaticCanvas, canvasJson: string) {
  const settings = canvasMermaidSettingsFromJson(canvasJson);
  writeLiveCanvasMermaid(canvas, settings);
}

export function canvasIsMermaidMode(canvas: fabric.Canvas | fabric.StaticCanvas | null | undefined): boolean {
  return !!readLiveCanvasMermaid(canvas);
}

export function liveMermaidDirection(canvas: fabric.Canvas | fabric.StaticCanvas | null | undefined): MermaidDirection {
  return readLiveCanvasMermaid(canvas)?.direction ?? "TD";
}

const lastNodePose = new WeakMap<fabric.FabricObject, { left: number; top: number }>();

export function installDiagramCanvas(canvas: fabric.Canvas) {
  canvas.on("object:moving", (event) => {
    const target = event.target;
    if (!target || !isDiagramNode(target)) return;
    const prev = lastNodePose.get(target) ?? { left: target.left || 0, top: target.top || 0 };
    const left = target.left || 0;
    const top = target.top || 0;
    moveBoundConnectors(canvas, diagramNodeId(target), left - prev.left, top - prev.top);
    lastNodePose.set(target, { left, top });
  });
  canvas.on("object:modified", (event) => {
    const target = event.target;
    if (!target) return;
    if (isDiagramNode(target)) lastNodePose.delete(target);
    if (isConnectorObject(target)) bindConnectorEnds(canvas, target);
  });
  canvas.on("mouse:dblclick", (event) => {
    const target = event.target;
    if (!target || !isMermaidNode(target) || !(target instanceof fabric.Group)) return;
    const text = target.getObjects().find((child) => child instanceof fabric.IText || child instanceof fabric.Textbox);
    if (!text) return;
    canvas.setActiveObject(text);
    (text as fabric.IText).enterEditing();
    canvas.requestRenderAll();
  });
  installDiagramConnect(canvas);
}

export async function createMermaidNodeObject(
  canvas: fabric.Canvas,
  shape: MermaidShape,
  canvasWidth: number,
  canvasHeight: number,
  label = "Node",
): Promise<fabric.FabricObject | null> {
  const size = mermaidNodeSize(shape);
  const taken = collectIds(canvas);
  const id = nextUnique(sanitizeMermaidId(label), taken);
  const raw = mermaidNodeFabricJson({
    id,
    label,
    shape,
    left: canvasWidth / 2 - size.w / 2,
    top: canvasHeight / 2 - size.h / 2,
  });
  const [obj] = (await fabric.util.enlivenObjects([raw])).filter(
    (item): item is fabric.FabricObject => !!item && typeof (item as fabric.FabricObject).set === "function",
  );
  if (!obj) return null;
  if (obj instanceof fabric.Group && typeof obj.triggerLayout === "function") obj.triggerLayout();
  obj.set({
    originX: "left",
    originY: "top",
    left: canvasWidth / 2 - size.w / 2,
    top: canvasHeight / 2 - size.h / 2,
    subTargetCheck: false,
    interactive: false,
  });
  (obj as { _mermaidNode?: boolean })._mermaidNode = true;
  (obj as { _shapeKind?: string })._shapeKind = shape;
  (obj as { _id?: string })._id = id;
  obj.setCoords();
  return obj;
}

export function paletteMermaidShape(kind: ShapeKind): MermaidShape | null {
  return mermaidShapeFromPalette(kind);
}
