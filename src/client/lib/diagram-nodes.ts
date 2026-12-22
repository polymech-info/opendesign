import * as fabric from "fabric";
import {
  canvasMermaidSettingsFromJson,
  mermaidDisplayLabel,
  mermaidNodeFabricJson,
  mermaidNodeSize,
  mermaidShapeFromPalette,
  normalizeMermaidDirection,
  sanitizeMermaidId,
  type CanvasMermaidSettings,
  type MermaidDirection,
  type MermaidShape,
} from "../../design/mermaid";
import {
  sequenceParticipantFabricJson,
  type SequenceParticipantKind,
} from "../../design/mermaid-sequence";
import { bindConnectorEnds, isConnectorObject, readConnector, syncConnectorLabel, syncConnectorsBoundTo } from "./connectors";
import { canvasLooksLikeDiagram, diagramNodeId, isDiagramNode } from "./diagram-snap";
import { installDiagramConnect } from "./diagram-connect";
import { isMermaidNode } from "./element-group";
import { canvasDisplayScale, sceneBounds, type ScenePoint } from "./snap-guides";
import { syncDiagramNodeSubgraph } from "./diagram-subgraph";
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
  const sequenceObjects = canvas.getObjects().some((obj) => {
    const tagged = obj as { _seqRole?: string; _seqLifeline?: string };
    return tagged._seqRole === "participant" || tagged._seqRole === "actor" || typeof tagged._seqLifeline === "string";
  });
  if (stored?.type === "sequence" || sequenceObjects) {
    return { type: "sequence", autonumber: stored?.type === "sequence" ? stored.autonumber === true : false };
  }
  if (stored) return { type: "flowchart", direction: normalizeMermaidDirection(stored.direction) };
  if (!canvasLooksLikeDiagram(canvas)) return null;
  return { type: "flowchart", direction: "TD" };
}

export function writeLiveCanvasMermaid(
  canvas: fabric.Canvas | fabric.StaticCanvas,
  settings: CanvasMermaidSettings | null,
) {
  (canvas as CanvasWithMermaid)._mermaid = settings
    ? settings.type === "sequence"
      ? { type: "sequence", autonumber: settings.autonumber === true }
      : { type: "flowchart", direction: normalizeMermaidDirection(settings.direction) }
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
  const settings = readLiveCanvasMermaid(canvas);
  return settings?.type === "flowchart" ? settings.direction : "TD";
}

export function canvasIsSequenceMode(canvas: fabric.Canvas | fabric.StaticCanvas | null | undefined): boolean {
  return readLiveCanvasMermaid(canvas)?.type === "sequence";
}

export function readMermaidNodeLabel(obj: fabric.FabricObject | null | undefined): string {
  if (!obj) return "";
  const stored = (obj as { _mermaidLabel?: string })._mermaidLabel;
  if (typeof stored === "string" && stored.trim()) return stored;
  if (obj instanceof fabric.Group) {
    const text = obj.getObjects().find((child) => child instanceof fabric.IText || child instanceof fabric.Textbox);
    if (text && typeof (text as fabric.Textbox).text === "string") return (text as fabric.Textbox).text;
  }
  if (typeof (obj as { text?: string }).text === "string") return (obj as { text?: string }).text || "";
  return "";
}

export function applyMermaidNodeLabel(obj: fabric.FabricObject, label: string) {
  const next = label.replace(/\r\n/g, "\n");
  (obj as { _mermaidLabel?: string })._mermaidLabel = next;
  const width = Math.max(24, (obj.width || 0) * (obj.scaleX || 1));
  const height = Math.max(18, (obj.height || 0) * (obj.scaleY || 1));
  const display = mermaidDisplayLabel(next, width, height);
  if (obj instanceof fabric.Group) {
    const text = obj.getObjects().find((child) => child instanceof fabric.IText || child instanceof fabric.Textbox);
    if (text) {
      text.set({
        text: display,
        width: Math.max(24, width - 24),
      });
    }
    if (typeof obj.triggerLayout === "function") obj.triggerLayout();
  } else if (obj instanceof fabric.Textbox || obj instanceof fabric.IText) {
    obj.set({ text: display });
  }
  obj.setCoords();
}

type DiagramTagged = fabric.FabricObject & {
  _id?: string;
  _mermaidLabel?: string;
  _mermaidSubgraph?: boolean;
  _edgeLabel?: string;
  _edgeLabelFor?: string;
  _seqNote?: boolean;
  _seqNoteTextFor?: string;
  _seqFragment?: boolean;
  _seqFragmentKind?: string;
  _seqFragmentLabel?: string;
  _seqFragmentLabelFor?: string;
};

function diagramId(obj: fabric.FabricObject | null | undefined): string {
  const id = (obj as DiagramTagged | null | undefined)?._id;
  return typeof id === "string" ? id : "";
}

function canvasObjects(obj: fabric.FabricObject): fabric.FabricObject[] {
  return obj.canvas?.getObjects() ?? [];
}

function findDiagramObject(obj: fabric.FabricObject, id: string): DiagramTagged | undefined {
  if (!id) return undefined;
  return canvasObjects(obj).find((item) => diagramId(item) === id) as DiagramTagged | undefined;
}

function textOf(obj: fabric.FabricObject | null | undefined): string {
  if (!obj) return "";
  if (obj instanceof fabric.Textbox || obj instanceof fabric.IText) return (obj as fabric.Textbox).text || "";
  return "";
}

function fragmentDisplay(kind: string, label: string): string {
  return label.trim() ? `${kind} ${label.trim()}` : kind;
}

export function isDiagramLabelPart(obj: fabric.FabricObject | null | undefined): boolean {
  if (!obj) return false;
  const tagged = obj as DiagramTagged;
  return !!(
    isMermaidNode(obj) ||
    isConnectorObject(obj) ||
    tagged._edgeLabelFor ||
    tagged._seqNote ||
    tagged._seqNoteTextFor ||
    tagged._seqFragment ||
    tagged._seqFragmentLabelFor ||
    tagged._mermaidSubgraph
  );
}

export function readDiagramPartLabel(obj: fabric.FabricObject | null | undefined): string {
  if (!obj) return "";
  const tagged = obj as DiagramTagged;
  if (isMermaidNode(obj)) return readMermaidNodeLabel(obj);
  if (isConnectorObject(obj)) return typeof tagged._edgeLabel === "string" ? tagged._edgeLabel : "";
  if (tagged._edgeLabelFor) {
    const connector = findDiagramObject(obj, tagged._edgeLabelFor);
    if (typeof connector?._edgeLabel === "string") return connector._edgeLabel;
    return textOf(obj);
  }
  if (tagged._seqNote) {
    const noteText = canvasObjects(obj).find((item) => (item as DiagramTagged)._seqNoteTextFor === diagramId(obj));
    return textOf(noteText) || tagged._mermaidLabel || "";
  }
  if (tagged._seqNoteTextFor) return textOf(obj) || tagged._mermaidLabel || "";
  if (tagged._seqFragment) return tagged._seqFragmentLabel || tagged._mermaidLabel || "";
  if (tagged._seqFragmentLabelFor) {
    const fragment = findDiagramObject(obj, tagged._seqFragmentLabelFor);
    return fragment?._seqFragmentLabel || fragment?._mermaidLabel || tagged._mermaidLabel || "";
  }
  if (tagged._mermaidSubgraph) {
    if (typeof tagged._mermaidLabel === "string" && tagged._mermaidLabel.trim()) return tagged._mermaidLabel;
    const hostId = diagramId(obj).replace(/_label$/, "");
    const host = findDiagramObject(obj, hostId);
    return host?._mermaidLabel || textOf(obj);
  }
  return tagged._mermaidLabel || textOf(obj);
}

export function applyDiagramPartLabel(obj: fabric.FabricObject, label: string) {
  const next = label.replace(/\r\n/g, "\n");
  const tagged = obj as DiagramTagged;
  if (isMermaidNode(obj)) {
    applyMermaidNodeLabel(obj, next);
    return;
  }
  if (isConnectorObject(obj)) {
    tagged._edgeLabel = next;
    tagged._mermaidLabel = next;
    syncConnectorLabel(obj);
    obj.setCoords();
    return;
  }
  if (tagged._edgeLabelFor) {
    const connector = findDiagramObject(obj, tagged._edgeLabelFor);
    if (connector) applyDiagramPartLabel(connector, next);
    return;
  }
  if (tagged._seqNote || tagged._seqNoteTextFor) {
    const noteId = tagged._seqNote ? diagramId(obj) : tagged._seqNoteTextFor || "";
    const note = tagged._seqNote ? tagged : findDiagramObject(obj, noteId);
    const noteText = canvasObjects(obj).find((item) => (item as DiagramTagged)._seqNoteTextFor === noteId) as
      | (fabric.Textbox & DiagramTagged)
      | undefined;
    if (note) {
      note._mermaidLabel = next;
    }
    if (noteText) {
      noteText._mermaidLabel = next;
      noteText.set({ text: next });
      noteText.setCoords();
    }
    return;
  }
  if (tagged._seqFragment || tagged._seqFragmentLabelFor) {
    const fragmentId = tagged._seqFragment ? diagramId(obj) : tagged._seqFragmentLabelFor || "";
    const fragment = tagged._seqFragment ? tagged : findDiagramObject(obj, fragmentId);
    const fragmentText = canvasObjects(obj).find((item) => (item as DiagramTagged)._seqFragmentLabelFor === fragmentId) as
      | (fabric.Textbox & DiagramTagged)
      | undefined;
    const kind = fragment?._seqFragmentKind || "loop";
    if (fragment) {
      fragment._seqFragmentLabel = next;
      fragment._mermaidLabel = next;
    }
    if (fragmentText) {
      fragmentText._mermaidLabel = next;
      fragmentText.set({ text: fragmentDisplay(kind, next) });
      fragmentText.setCoords();
    }
    return;
  }
  if (tagged._mermaidSubgraph) {
    const hostId = diagramId(obj).replace(/_label$/, "");
    const host = findDiagramObject(obj, hostId) ?? tagged;
    const labelObj = canvasObjects(obj).find((item) => diagramId(item) === `${hostId}_label`) as
      | (fabric.Textbox & DiagramTagged)
      | undefined;
    host._mermaidLabel = next;
    if (labelObj) {
      labelObj._mermaidLabel = next;
      labelObj.set({ text: next });
      labelObj.setCoords();
    } else if (obj instanceof fabric.Textbox || obj instanceof fabric.IText) {
      tagged._mermaidLabel = next;
      obj.set({ text: next });
    }
    return;
  }
  applyMermaidNodeLabel(obj, next);
}

export function restoreDiagramParts(root: fabric.StaticCanvas | fabric.Canvas) {
  for (const obj of root.getObjects()) {
    const tagged = obj as DiagramTagged;
    if (
      tagged._edgeLabelFor ||
      tagged._seqNoteTextFor ||
      tagged._seqFragmentLabelFor ||
      tagged._mermaidSubgraph
    ) {
      obj.set({ selectable: true, evented: true });
    }
    if (isDiagramLabelPart(obj) && !(obj as { _layerId?: string })._layerId) {
      (obj as { _layerId?: string })._layerId = crypto.randomUUID();
    }
  }
}

const lastNodePose = new WeakMap<fabric.FabricObject, { left: number; top: number }>();
const HANDLE_HIT_SCREEN_PX = 14;

function scenePointFromEvent(canvas: fabric.Canvas, evt: Event | undefined): ScenePoint | null {
  if (!evt) return null;
  try {
    const point = canvas.getScenePoint(evt as MouseEvent);
    return { x: point.x, y: point.y };
  } catch {
    return null;
  }
}

function topDiagramNodeAt(canvas: fabric.Canvas, point: ScenePoint): fabric.FabricObject | null {
  const objects = canvas.getObjects();
  for (let i = objects.length - 1; i >= 0; i -= 1) {
    const obj = objects[i];
    if (!obj || obj.visible === false || !isDiagramNode(obj)) continue;
    const box = sceneBounds(obj);
    if (point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom) return obj;
  }
  return null;
}

function connectorHandleAt(canvas: fabric.Canvas, connector: fabric.FabricObject, point: ScenePoint): boolean {
  const spec = readConnector(connector);
  if (!spec) return false;
  const radius = HANDLE_HIT_SCREEN_PX / Math.max(canvasDisplayScale(canvas), 0.05);
  const handles = [spec.start, spec.end, spec.mid].filter(Boolean) as ScenePoint[];
  return handles.some((handle) => Math.hypot(handle.x - point.x, handle.y - point.y) <= radius);
}

function keepDiagramHit(obj: fabric.FabricObject | undefined): boolean {
  if (!obj) return false;
  if (isDiagramNode(obj)) return true;
  const tagged = obj as DiagramTagged;
  return !!(
    tagged._edgeLabelFor ||
    tagged._seqNote ||
    tagged._seqNoteTextFor ||
    tagged._seqFragmentLabelFor ||
    (tagged._mermaidSubgraph && (obj instanceof fabric.Textbox || obj instanceof fabric.IText))
  );
}

function installDiagramHitPriority(canvas: fabric.Canvas) {
  const tagged = canvas as fabric.Canvas & { _opendDiagramHit?: boolean };
  if (tagged._opendDiagramHit) return;
  tagged._opendDiagramHit = true;
  const nativeFind = canvas.findTarget.bind(canvas);
  canvas.findTarget = ((evt: Event) => {
    const hit = nativeFind(evt as never);
    if (!canvasLooksLikeDiagram(canvas)) return hit;
    const point = scenePointFromEvent(canvas, evt);
    if (!point) return hit;
    const active = canvas.getActiveObject();
    if (active && isConnectorObject(active) && connectorHandleAt(canvas, active, point)) {
      return hit?.target === active ? hit : { ...hit, target: active, subTargets: hit?.subTargets ?? [], currentSubTargets: hit?.currentSubTargets ?? [] };
    }
    const node = topDiagramNodeAt(canvas, point);
    if (!node) return hit;
    if (keepDiagramHit(hit?.target) && hit?.target === node) return hit;
    if (keepDiagramHit(hit?.target) && !isDiagramNode(hit?.target)) return hit;
    return {
      ...hit,
      target: node,
      subTargets: [],
      currentTarget: node,
      currentSubTargets: [],
    };
  }) as typeof canvas.findTarget;
}

export function installDiagramCanvas(canvas: fabric.Canvas) {
  installDiagramHitPriority(canvas);
  canvas.on("before:transform", ({ transform }) => {
    const node = transform?.target;
    if (node && isDiagramNode(node)) lastNodePose.set(node, { left: node.left || 0, top: node.top || 0 });
  });
  const followNode = (target: fabric.FabricObject | undefined) => {
    if (!target || !isDiagramNode(target)) return;
    const prev = lastNodePose.get(target) ?? { left: target.left || 0, top: target.top || 0 };
    const left = target.left || 0;
    const top = target.top || 0;
    syncConnectorsBoundTo(canvas, diagramNodeId(target));
    const lifeId = `${diagramNodeId(target)}_life`;
    const lifeline = canvas.getObjects().find((obj) => (obj as { _id?: string })._id === lifeId);
    if (lifeline) {
      lifeline.set({ left: (lifeline.left || 0) + (left - prev.left) });
      lifeline.setCoords();
    }
    lastNodePose.set(target, { left, top });
  };
  canvas.on("object:moving", (event) => followNode(event.target));
  canvas.on("object:scaling", (event) => followNode(event.target));
  canvas.on("object:resizing", (event) => followNode(event.target));
  canvas.on("object:modified", (event) => {
    const target = event.target;
    if (!target) return;
    if (isDiagramNode(target)) {
      followNode(target);
      syncDiagramNodeSubgraph(canvas, target);
      lastNodePose.delete(target);
    }
    if (isConnectorObject(target)) bindConnectorEnds(canvas, target);
  });
  canvas.on("mouse:dblclick", (event) => {
    const target = event.target;
    if (!target || !isDiagramLabelPart(target)) return;
    if (isMermaidNode(target) && target instanceof fabric.Group) {
      const text = target.getObjects().find((child) => child instanceof fabric.IText || child instanceof fabric.Textbox);
      if (!text) return;
      text.set({ text: readMermaidNodeLabel(target) });
      canvas.setActiveObject(text);
      (text as fabric.IText).enterEditing();
      canvas.requestRenderAll();
      return;
    }
    const tagged = target as DiagramTagged;
    let text: fabric.FabricObject | undefined;
    if (target instanceof fabric.Textbox || target instanceof fabric.IText) text = target;
    else if (isConnectorObject(target)) {
      text = canvas.getObjects().find((item) => (item as DiagramTagged)._edgeLabelFor === diagramId(target));
    } else if (tagged._seqNote) {
      text = canvas.getObjects().find((item) => (item as DiagramTagged)._seqNoteTextFor === diagramId(target));
    } else if (tagged._seqFragment) {
      text = canvas.getObjects().find((item) => (item as DiagramTagged)._seqFragmentLabelFor === diagramId(target));
    } else if (tagged._mermaidSubgraph) {
      const hostId = diagramId(target).replace(/_label$/, "");
      text = canvas.getObjects().find((item) => diagramId(item) === `${hostId}_label`);
    }
    if (!text || !(text instanceof fabric.IText || text instanceof fabric.Textbox)) return;
    text.set({ text: readDiagramPartLabel(target) });
    canvas.setActiveObject(text);
    (text as fabric.IText).enterEditing();
    canvas.requestRenderAll();
  });
  canvas.on("text:editing:exited", (event) => {
    const text = event.target;
    if (!text) return;
    const group = text.group;
    if (group && isMermaidNode(group)) {
      applyMermaidNodeLabel(group, (text as fabric.Textbox).text || "");
      canvas.setActiveObject(group);
      canvas.requestRenderAll();
      return;
    }
    if (!isDiagramLabelPart(text)) return;
    applyDiagramPartLabel(text, (text as fabric.Textbox).text || "");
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
  at?: { left: number; top: number },
): Promise<fabric.FabricObject | null> {
  const size = mermaidNodeSize(shape, label);
  const taken = collectIds(canvas);
  const id = nextUnique(sanitizeMermaidId(label), taken);
  const left = at?.left ?? canvasWidth / 2 - size.w / 2;
  const top = at?.top ?? canvasHeight / 2 - size.h / 2;
  const raw = mermaidNodeFabricJson({
    id,
    label,
    shape,
    left,
    top,
  });
  const [obj] = (await fabric.util.enlivenObjects([raw])).filter(
    (item): item is fabric.FabricObject => !!item && typeof (item as fabric.FabricObject).set === "function",
  );
  if (!obj) return null;
  if (obj instanceof fabric.Group && typeof obj.triggerLayout === "function") obj.triggerLayout();
  obj.set({
    originX: "left",
    originY: "top",
    left,
    top,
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

export async function createSequenceParticipantObject(
  canvas: fabric.Canvas,
  kind: SequenceParticipantKind,
  canvasWidth: number,
  canvasHeight: number,
  label = kind === "actor" ? "Actor" : "Participant",
): Promise<fabric.FabricObject | null> {
  const taken = collectIds(canvas);
  const id = nextUnique(sanitizeMermaidId(label), taken);
  const left = canvasWidth / 2 - 74;
  const top = 36;
  const raw = sequenceParticipantFabricJson({ id, label, kind, left, top });
  const [obj] = (await fabric.util.enlivenObjects([raw])).filter(
    (item): item is fabric.FabricObject => !!item && typeof (item as fabric.FabricObject).set === "function",
  );
  if (!obj) return null;
  if (obj instanceof fabric.Group && typeof obj.triggerLayout === "function") obj.triggerLayout();
  obj.set({ originX: "left", originY: "top", left, top, subTargetCheck: false, interactive: false });
  (obj as { _mermaidNode?: boolean })._mermaidNode = true;
  (obj as { _seqRole?: string })._seqRole = kind;
  (obj as { _id?: string })._id = id;
  obj.setCoords();
  return obj;
}
