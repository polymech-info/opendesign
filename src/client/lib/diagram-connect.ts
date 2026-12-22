import * as fabric from "fabric";
import { applyConnectorPatch, bindConnectorEnds, createConnector } from "./connectors";
import { DIAGRAM_CONNECT_MISS_EVENT, type DiagramConnectMiss } from "./diagram-insert";
import { canvasLooksLikeDiagram, diagramNodeId, snapConnectorToDiagramNodes } from "./diagram-snap";
import { canvasDisplayScale, sceneBounds, type ScenePoint } from "./snap-guides";

type HandleSide = "top" | "right" | "bottom" | "left";

type NodeHandle = {
  obj: fabric.FabricObject;
  id: string;
  side: HandleSide;
  point: ScenePoint;
};

type ConnectDrag = {
  from: NodeHandle;
  current: ScenePoint;
};

const HANDLE_SCREEN_PX = 8;
const HANDLE_HIT_SCREEN_PX = 12;

function scenePoint(canvas: fabric.Canvas, evt: Event | undefined): ScenePoint | null {
  if (!evt) return null;
  try {
    const point = canvas.getScenePoint(evt as MouseEvent);
    return { x: point.x, y: point.y };
  } catch {
    return null;
  }
}

function handleRadius(canvas: fabric.Canvas, screenPx: number): number {
  return screenPx / Math.max(canvasDisplayScale(canvas), 0.05);
}

function nodeHandles(obj: fabric.FabricObject): NodeHandle[] {
  const box = sceneBounds(obj);
  const id = diagramNodeId(obj);
  return [
    { obj, id, side: "top", point: { x: box.cx, y: box.top } },
    { obj, id, side: "right", point: { x: box.right, y: box.cy } },
    { obj, id, side: "bottom", point: { x: box.cx, y: box.bottom } },
    { obj, id, side: "left", point: { x: box.left, y: box.cy } },
  ];
}

function diagramNodes(canvas: fabric.Canvas): fabric.FabricObject[] {
  return canvas.getObjects().filter((obj) => (obj as { _mermaidNode?: boolean })._mermaidNode === true && obj.visible !== false);
}

export function diagramConnectHandleAt(canvas: fabric.Canvas, point: ScenePoint): boolean {
  return !!hitHandle(canvas, point);
}

function hitHandle(canvas: fabric.Canvas, point: ScenePoint): NodeHandle | null {
  const radius = handleRadius(canvas, HANDLE_HIT_SCREEN_PX);
  let best: { handle: NodeHandle; d: number } | null = null;
  for (const obj of diagramNodes(canvas)) {
    for (const handle of nodeHandles(obj)) {
      const d = Math.hypot(handle.point.x - point.x, handle.point.y - point.y);
      if (d > radius) continue;
      if (!best || d < best.d) best = { handle, d };
    }
  }
  return best?.handle ?? null;
}

function visibleHandleNodes(canvas: fabric.Canvas, hover: fabric.FabricObject | null): fabric.FabricObject[] {
  const selected = canvas.getActiveObject();
  const nodes = diagramNodes(canvas);
  return nodes.filter((obj) => obj === hover || obj === selected);
}

function canvasIsEditingText(canvas: fabric.Canvas): boolean {
  const active = canvas.getActiveObject();
  return !!(active && "isEditing" in active && (active as fabric.IText).isEditing);
}

function drawHandles(canvas: fabric.Canvas, hover: fabric.FabricObject | null, drag: ConnectDrag | null) {
  const ctx = canvas.contextTop;
  if (!ctx || !canvasLooksLikeDiagram(canvas)) return;
  if (canvasIsEditingText(canvas) && !drag) return;
  const vt = canvas.viewportTransform;
  if (!vt) return;
  const retina = typeof canvas.getRetinaScaling === "function" ? canvas.getRetinaScaling() : 1;
  const radius = HANDLE_SCREEN_PX * retina;
  const nodes = drag ? diagramNodes(canvas) : visibleHandleNodes(canvas, hover);
  if (!nodes.length && !drag) return;
  ctx.save();
  for (const obj of nodes) {
    for (const handle of nodeHandles(obj)) {
      const view = fabric.util.transformPoint(new fabric.Point(handle.point.x, handle.point.y), vt);
      ctx.beginPath();
      ctx.arc(view.x, view.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = drag && handle.id === drag.from.id && handle.side === drag.from.side ? "#4f46e5" : "#ffffff";
      ctx.strokeStyle = "#4f46e5";
      ctx.lineWidth = 2 * retina;
      ctx.fill();
      ctx.stroke();
    }
  }
  if (drag) {
    const start = fabric.util.transformPoint(new fabric.Point(drag.from.point.x, drag.from.point.y), vt);
    const end = fabric.util.transformPoint(new fabric.Point(drag.current.x, drag.current.y), vt);
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 2 * retina;
    ctx.stroke();
  }
  ctx.restore();
  // Fabric 7 clears the overlay on the next render only when this flag is set.
  canvas.contextTopDirty = true;
}

export function installDiagramConnect(canvas: fabric.Canvas) {
  let hover: fabric.FabricObject | null = null;
  let drag: ConnectDrag | null = null;
  let locked: { obj: fabric.FabricObject; x: boolean; y: boolean } | null = null;

  const unlock = () => {
    if (!locked) return;
    locked.obj.set({ lockMovementX: locked.x, lockMovementY: locked.y });
    locked = null;
    canvas.selection = false;
    canvas.skipTargetFind = false;
  };

  canvas.on("mouse:move", (event) => {
    if (!canvasLooksLikeDiagram(canvas)) return;
    const point = scenePoint(canvas, event.e);
    if (!point) return;
    if (drag) {
      const snapped = snapConnectorToDiagramNodes(canvas, point, drag.from.obj, drag.from.point);
      drag.current = snapped && snapped.nodeId !== drag.from.id ? snapped.point : point;
      canvas.requestRenderAll();
      return;
    }
    const handle = hitHandle(canvas, point);
    const nextHover = handle?.obj ?? (event.target && (event.target as { _mermaidNode?: boolean })._mermaidNode ? event.target : null);
    if (handle) canvas.setCursor("crosshair");
    if (nextHover !== hover) {
      hover = nextHover;
      canvas.requestRenderAll();
    }
  });

  canvas.on("mouse:out", () => {
    if (!hover || drag) return;
    hover = null;
    canvas.requestRenderAll();
  });

  canvas.on("mouse:down", (event) => {
    if (!canvasLooksLikeDiagram(canvas)) return;
    if (event.e && "button" in event.e && (event.e as MouseEvent).button !== 0) return;
    const point = scenePoint(canvas, event.e);
    if (!point) return;
    const handle = hitHandle(canvas, point);
    if (!handle) return;
    drag = { from: handle, current: handle.point };
    hover = handle.obj;
    locked = {
      obj: handle.obj,
      x: !!handle.obj.lockMovementX,
      y: !!handle.obj.lockMovementY,
    };
    handle.obj.set({ lockMovementX: true, lockMovementY: true });
    canvas.selection = false;
    canvas.skipTargetFind = true;
    canvas.discardActiveObject();
    canvas.setActiveObject(handle.obj);
    canvas.requestRenderAll();
  });

  canvas.on("mouse:up", (event) => {
    if (!drag) return;
    const point = scenePoint(canvas, event.e) ?? drag.current;
    const snapped = snapConnectorToDiagramNodes(canvas, point, drag.from.obj, drag.from.point);
    const from = drag.from;
    drag = null;
    unlock();
    if (!snapped || snapped.nodeId === from.id) {
      const dist = Math.hypot(point.x - from.point.x, point.y - from.point.y);
      const mouse = event.e as MouseEvent | undefined;
      if (dist >= 16 && mouse && typeof mouse.clientX === "number") {
        const detail: DiagramConnectMiss = {
          fromId: from.id,
          fromPoint: from.point,
          drop: point,
          clientX: mouse.clientX,
          clientY: mouse.clientY,
        };
        window.dispatchEvent(new CustomEvent(DIAGRAM_CONNECT_MISS_EVENT, { detail }));
      }
      canvas.requestRenderAll();
      return;
    }
    const connector = createConnector("arrow", canvas.getWidth(), canvas.getHeight());
    applyConnectorPatch(connector, { start: from.point, end: snapped.point });
    (connector as { _from?: string; _to?: string })._from = from.id;
    (connector as { _from?: string; _to?: string })._to = snapped.nodeId;
    canvas.add(connector);
    bindConnectorEnds(canvas, connector);
    canvas.setActiveObject(connector);
    canvas.requestRenderAll();
  });

  canvas.on("object:moving", () => {
    if (!canvasLooksLikeDiagram(canvas)) return;
    canvas.contextTopDirty = true;
  });

  canvas.on("after:render", () => {
    drawHandles(canvas, hover, drag);
  });

  canvas.on("selection:cleared", () => {
    if (!drag) canvas.requestRenderAll();
  });
}
