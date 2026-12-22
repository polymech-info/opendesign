import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { createPortal } from "preact/compat";
import { Plus } from "lucide-preact";
import type * as fabric from "fabric";
import { useEditor } from "../context";
import { canvasIsMermaidMode, canvasIsSequenceMode } from "../lib/diagram-nodes";
import { diagramNodeId, isDiagramNode } from "../lib/diagram-snap";
import {
  DIAGRAM_CONNECT_MISS_EVENT,
  insertConnectedDiagramNode,
  sceneToClient,
  type DiagramConnectMiss,
  type DiagramInsertPick,
} from "../lib/diagram-insert";
import { MERMAID_NODE_PALETTE, SEQUENCE_CONNECT_PALETTE } from "../lib/diagram-palette";
import { sceneBounds } from "../lib/snap-guides";
import { NodeInsertMenu, type NodeInsertEntry } from "./node-insert-menu";

type HandleSide = "top" | "right" | "bottom" | "left";

type PendingInsert = {
  fromId: string;
  fromPoint?: { x: number; y: number };
  drop: { x: number; y: number };
  clientX: number;
  clientY: number;
};

const ARM_GAP = 28;
const NODE_GAP = 56;

function selectedDiagramNode(canvas: fabric.Canvas | null): fabric.FabricObject | null {
  const active = canvas?.getActiveObject();
  return active && isDiagramNode(active) ? active : null;
}

function hoveredDiagramNode(canvas: fabric.Canvas | null, hoverId: string | null): fabric.FabricObject | null {
  if (!canvas || !hoverId) return null;
  return canvas.getObjects().find((obj) => isDiagramNode(obj) && diagramNodeId(obj) === hoverId) ?? null;
}

function armPoint(box: ReturnType<typeof sceneBounds>, side: HandleSide) {
  if (side === "top") return { x: box.cx, y: box.top - ARM_GAP };
  if (side === "bottom") return { x: box.cx, y: box.bottom + ARM_GAP };
  if (side === "left") return { x: box.left - ARM_GAP, y: box.cy };
  return { x: box.right + ARM_GAP, y: box.cy };
}

function dropFromArm(box: ReturnType<typeof sceneBounds>, side: HandleSide, sequence: boolean) {
  if (sequence) return { x: box.right + NODE_GAP + 74, y: box.cy };
  if (side === "top") return { x: box.cx, y: box.top - NODE_GAP - 36 };
  if (side === "bottom") return { x: box.cx, y: box.bottom + NODE_GAP + 36 };
  if (side === "left") return { x: box.left - NODE_GAP - 84, y: box.cy };
  return { x: box.right + NODE_GAP + 84, y: box.cy };
}

export function DiagramInsertLayer() {
  const { canvas, canvasWidth, canvasHeight, setCanvasSize, selectionEpoch, layersEpoch, zoom } = useEditor();
  const mermaidMode = canvasIsMermaidMode(canvas);
  const sequenceMode = canvasIsSequenceMode(canvas);
  const [pending, setPending] = useState<PendingInsert | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [tick, setTick] = useState(0);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  const hoverClearRef = useRef<number | null>(null);
  void selectionEpoch;
  void layersEpoch;
  void zoom;
  void tick;

  useEffect(() => {
    if (!canvas || !mermaidMode) return;
    const bump = () => setTick((n) => n + 1);
    canvas.on("object:moving", bump);
    canvas.on("object:modified", bump);
    canvas.on("selection:created", bump);
    canvas.on("selection:updated", bump);
    canvas.on("selection:cleared", bump);
    const onMove = (event: { e?: Event; target?: fabric.FabricObject }) => {
      let hit: fabric.FabricObject | null = event.target && isDiagramNode(event.target) ? event.target : null;
      if (!hit && event.e) {
        try {
          const point = canvas.getScenePoint(event.e as MouseEvent);
          hit = canvas.getObjects().find((obj) => {
            if (!isDiagramNode(obj) || obj.visible === false) return false;
            const box = sceneBounds(obj);
            return point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom;
          }) ?? null;
        } catch {
          hit = null;
        }
      }
      if (hit) {
        if (hoverClearRef.current) window.clearTimeout(hoverClearRef.current);
        setHoverId(diagramNodeId(hit));
        return;
      }
      if (hoverClearRef.current) window.clearTimeout(hoverClearRef.current);
      hoverClearRef.current = window.setTimeout(() => setHoverId(null), 160);
    };
    const onOut = () => {
      if (hoverClearRef.current) window.clearTimeout(hoverClearRef.current);
      hoverClearRef.current = window.setTimeout(() => setHoverId(null), 160);
    };
    canvas.on("mouse:move", onMove);
    canvas.on("mouse:out", onOut);
    const scroller = document.getElementById("opend-canvas-scroll");
    scroller?.addEventListener("scroll", bump, { passive: true });
    window.addEventListener("resize", bump);
    return () => {
      canvas.off("object:moving", bump);
      canvas.off("object:modified", bump);
      canvas.off("selection:created", bump);
      canvas.off("selection:updated", bump);
      canvas.off("selection:cleared", bump);
      canvas.off("mouse:move", onMove);
      canvas.off("mouse:out", onOut);
      scroller?.removeEventListener("scroll", bump);
      window.removeEventListener("resize", bump);
      if (hoverClearRef.current) window.clearTimeout(hoverClearRef.current);
    };
  }, [canvas, mermaidMode]);

  useEffect(() => {
    const onMiss = (event: Event) => {
      const detail = (event as CustomEvent<DiagramConnectMiss>).detail;
      if (!detail) return;
      setPending({
        fromId: detail.fromId,
        fromPoint: detail.fromPoint,
        drop: detail.drop,
        clientX: detail.clientX,
        clientY: detail.clientY,
      });
      window.requestAnimationFrame(() => setMenuOpen(true));
    };
    window.addEventListener(DIAGRAM_CONNECT_MISS_EVENT, onMiss);
    return () => window.removeEventListener(DIAGRAM_CONNECT_MISS_EVENT, onMiss);
  }, []);

  const entries = useMemo<NodeInsertEntry[]>(() => {
    const source = sequenceMode ? SEQUENCE_CONNECT_PALETTE : MERMAID_NODE_PALETTE;
    return source.map((item) => ({
      key: "shape" in item ? item.shape : item.kind,
      label: item.label,
      group: item.group,
      haystack: `${item.label} ${item.group}`.toLowerCase(),
    }));
  }, [sequenceMode]);

  const close = () => {
    setMenuOpen(false);
    setPending(null);
  };

  const openFromArm = (node: fabric.FabricObject, side: HandleSide) => {
    if (!canvas) return;
    const box = sceneBounds(node);
    const drop = dropFromArm(box, side, sequenceMode);
    const client = sceneToClient(canvas, armPoint(box, side));
    setPending({
      fromId: diagramNodeId(node),
      drop,
      clientX: client.x,
      clientY: client.y,
    });
    setMenuOpen(true);
  };

  const pick = (key: string) => {
    const current = pendingRef.current;
    if (!canvas || !current) return;
    const pickValue: DiagramInsertPick = sequenceMode
      ? { kind: "sequence", role: key === "actor" ? "actor" : "participant" }
      : { kind: "flowchart", shape: key as "rect" | "round" | "stadium" | "diamond" | "circle" | "hexagon" | "cylinder" | "subroutine" | "asymmetric" };
    void insertConnectedDiagramNode(canvas, pickValue, current.fromId, current.drop, canvasWidth, canvasHeight, current.fromPoint)
      .then((result) => {
        if (!result) return;
        if (result.width > canvasWidth || result.height > canvasHeight) {
          setCanvasSize(result.width, result.height);
        }
      });
    close();
  };

  if (!mermaidMode || !canvas) return null;

  const selected = selectedDiagramNode(canvas);
  const hovered = hoveredDiagramNode(canvas, hoverId);
  const armNodes = [selected, hovered].filter((node, index, list): node is fabric.FabricObject => {
    if (!node) return false;
    return list.findIndex((item) => item && diagramNodeId(item) === diagramNodeId(node)) === index;
  });
  const arms: Array<{ key: string; x: number; y: number; label: string; onClick: () => void }> = [];
  if (!pending) {
    const sides: HandleSide[] = sequenceMode ? ["right"] : ["top", "right", "bottom", "left"];
    for (const node of armNodes) {
      const box = sceneBounds(node);
      for (const side of sides) {
        const point = sceneToClient(canvas, armPoint(box, side));
        arms.push({
          key: `${diagramNodeId(node)}:${side}`,
          x: point.x,
          y: point.y,
          label: sequenceMode ? "Add connected participant" : `Add connected node ${side}`,
          onClick: () => openFromArm(node, side),
        });
      }
    }
  }
  if (pending) {
    arms.push({
      key: "pending",
      x: pending.clientX,
      y: pending.clientY,
      label: "Create connected node",
      onClick: () => setMenuOpen(true),
    });
  }

  const overlay = (
    <>
      {arms.map((arm) => (
        <div
          key={arm.key}
          class={`opend-insert-arm${arm.key === "pending" ? " opend-insert-arm--active" : ""}`}
          style={{ left: arm.x, top: arm.y }}
          onPointerEnter={() => {
            if (hoverClearRef.current) window.clearTimeout(hoverClearRef.current);
          }}
          onPointerLeave={() => {
            if (hoverClearRef.current) window.clearTimeout(hoverClearRef.current);
            hoverClearRef.current = window.setTimeout(() => setHoverId(null), 160);
          }}
        >
          <span class="opend-insert-arm__line" aria-hidden="true" />
          <button
            type="button"
            class="opend-insert-arm__btn"
            aria-label={arm.label}
            title={arm.label}
            aria-haspopup="dialog"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              arm.onClick();
            }}
          >
            <Plus size={13} aria-hidden="true" />
          </button>
        </div>
      ))}
      {menuOpen && pending ? (
        <NodeInsertMenu
          entries={entries}
          anchor={{ x: pending.clientX, y: pending.clientY }}
          ariaLabel={sequenceMode ? "Create participant" : "Create node"}
          onPick={pick}
          onClose={close}
        />
      ) : null}
    </>
  );

  return typeof document === "undefined" ? null : createPortal(overlay, document.body);
}
