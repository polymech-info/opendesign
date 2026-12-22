import * as fabric from "fabric";
import { CANVAS_SCROLL_ID } from "./canvas-viewport";
import { diagramConnectHandleAt } from "./diagram-connect";
import { canvasLooksLikeDiagram } from "./diagram-snap";

type PanSession = {
  pointerId: number;
  x: number;
  y: number;
  scrollLeft: number;
  scrollTop: number;
};

function scroller(): HTMLElement | null {
  return document.getElementById(CANVAS_SCROLL_ID);
}

function wantsMarquee(evt: PointerEvent | MouseEvent): boolean {
  return evt.ctrlKey || evt.metaKey;
}

function hitsObject(canvas: fabric.Canvas, evt: PointerEvent): boolean {
  try {
    const hit = canvas.findTarget(evt);
    if (hit?.target) return true;
  } catch {
    /* Fabric findTarget signatures vary; fall through to handle hit. */
  }
  if (!canvasLooksLikeDiagram(canvas)) return false;
  try {
    const point = canvas.getScenePoint(evt);
    return diagramConnectHandleAt(canvas, { x: point.x, y: point.y });
  } catch {
    return false;
  }
}

export function installCanvasPointerMode(canvas: fabric.Canvas) {
  canvas.selection = false;
  canvas.defaultCursor = "grab";
  canvas.hoverCursor = "move";

  let pan: PanSession | null = null;
  const el = canvas.upperCanvasEl;
  if (!el) return;

  const endPan = (evt?: PointerEvent) => {
    if (!pan) return;
    if (evt && evt.pointerId !== pan.pointerId) return;
    pan = null;
    canvas.selection = false;
    canvas.defaultCursor = "grab";
    canvas.setCursor("grab");
    try {
      if (evt) el.releasePointerCapture(evt.pointerId);
    } catch {
      /* capture may already be released */
    }
  };

  el.addEventListener(
    "pointerdown",
    (evt) => {
      if (evt.button !== 0) return;
      const marquee = wantsMarquee(evt);
      canvas.selection = marquee;
      if (marquee || hitsObject(canvas, evt)) {
        canvas.defaultCursor = marquee ? "default" : "move";
        return;
      }
      const view = scroller();
      if (!view) return;
      pan = {
        pointerId: evt.pointerId,
        x: evt.clientX,
        y: evt.clientY,
        scrollLeft: view.scrollLeft,
        scrollTop: view.scrollTop,
      };
      canvas.discardActiveObject();
      canvas.requestRenderAll();
      canvas.defaultCursor = "grabbing";
      canvas.setCursor("grabbing");
      try {
        el.setPointerCapture(evt.pointerId);
      } catch {
        /* ignore */
      }
      evt.preventDefault();
    },
    true,
  );

  el.addEventListener("pointermove", (evt) => {
    if (!pan || evt.pointerId !== pan.pointerId) {
      if (!pan && evt.buttons === 0) {
        canvas.defaultCursor = wantsMarquee(evt) ? "default" : hitsObject(canvas, evt) ? "move" : "grab";
      }
      return;
    }
    const view = scroller();
    if (!view) return;
    view.scrollLeft = pan.scrollLeft - (evt.clientX - pan.x);
    view.scrollTop = pan.scrollTop - (evt.clientY - pan.y);
    canvas.setCursor("grabbing");
  });

  el.addEventListener("pointerup", endPan);
  el.addEventListener("pointercancel", endPan);
}
