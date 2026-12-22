import { useState, useCallback, useRef, useEffect } from "preact/hooks";
import * as fabric from "fabric";
import { loadFabricJSON } from "../lib/fabric-json";
import { attachConstructionLines, pageConstructionLines } from "../lib/construction-lines";
import { canvasToPngDataUrl, canvasToScreenshotDataUrl, copyCanvasPngToClipboard } from "../lib/export-png";
import { canvasToPdfBytes, downloadPdfBytes } from "../lib/export-pdf";
import { pdfToDataUrl } from "../../shared/pdf-from-jpeg";
import { imageBlobFromClipboard, saveClipboardImageToUploads } from "../lib/clipboard-image";
import { uploadImageFile, isSvgFile, isSvgUrl } from "../lib/file-drop";
import {
  applyImageCornerRadius,
  applyRectCornerRadius,
  FABRIC_EXTRA_PROPS,
  IMAGE_CORNER_RADIUS_DEFAULT,
  readImageCornerRadius,
} from "../lib/image-radius";
import { ensureStyleRenderer, invalidateGlassBackdrop, noteGlassBackdropSourceChange } from "../lib/style-presets";
import { isIconObject, createIconObjectFromSvg } from "../lib/tabler-icons";
import { createIconFromPick, sameIconPick, type IconPick } from "../lib/iconify-icons";
import {
  applyObjectPatch,
  applyObjectStyle,
  captureObjectStyle,
  selectedCanvasObjects,
  type CopiedObjectStyle,
} from "../lib/object-style";
import {
  abortCanvasTransform,
  configureElementGroup,
  elementDisplayName,
  enlivenLibraryElement,
  groupSelectedObjects,
  innerTargetFromEvent,
  isElementGroup,
  isInsideElementGroup,
  resolveCtrlClickedChild,
  serializeAsElement,
  setElementGroupsCtrlPick,
  ungroupElement,
} from "../lib/element-group";
import { captureObjectFrame, swapCanvasObject } from "../lib/object-frame";
import { ensureObjectIdentity, readObjectId, retargetCloneTree, type IdentifiedObject } from "../lib/object-identity";
import {
  captureCopiedObjects,
  cloneLiveObjects,
  parseCopiedObjects,
  pasteCopiedObjects,
  readRememberedCopiedObjects,
  writeCopiedObjectsToClipboard,
} from "../lib/copy-objects";
import { mirrorPose } from "../lib/mirror";
import { installSnapGuides, sceneBounds } from "../lib/snap-guides";
import {
  canvasIsMermaidMode,
  canvasLooksLikeDiagram,
  createMermaidNodeObject,
  createSequenceParticipantObject,
  installDiagramCanvas,
  paletteMermaidShape,
  readDiagramPartLabel,
  readLiveCanvasMermaid,
  tagLibraryElementAsDiagramNode,
  writeLiveCanvasMermaid,
} from "../lib/diagram-nodes";
import { adoptDiagramNode } from "../lib/diagram-subgraph";
import {
  attachCanvasMermaidSettings,
  canvasSizeForMermaidJson,
  serializeMermaidFlowchart,
  type MermaidDirection,
  type MermaidShape,
} from "../../design/mermaid";
import { mermaidFromCanvasJson } from "../../design/mermaid-canvas";
import type { SequenceArrow, SequenceFragmentKind, SequenceParticipantKind } from "../../design/mermaid-sequence";
import { canvasJsonFromMermaidLayout } from "../lib/mermaid-layout";
import { applyMermaidLayoutToCanvas } from "../lib/mermaid-relayout";
import { bakeMarkupTransform, isConnectorObject, syncConnectorsBoundTo } from "../lib/connectors";
import { diagramNodeId, isDiagramNode } from "../lib/diagram-snap";
import { installTextEditScrollLock } from "../lib/fabric-text-edit";
import { installCanvasPointerMode } from "../lib/canvas-pointer";
import {
  applyImageCropTransfer,
  captureImageCropTransfer,
  findCroppableImageAt,
  findSelectableAt,
  installImageCropGestures,
  isCroppableImage,
  pointNearActiveObject,
  resetImageFrame,
} from "../lib/image-crop";
import { createShapeObject, type ShapeKind } from "../lib/shapes";
import { api } from "../api";
import { features } from "../mode";
import type { LibraryElement } from "../types";
import {
  isBgImage,
  lockBackgroundImage,
  pageLayer,
  removePagePhoto,
  stackPageBackgroundLayers,
} from "../lib/background-image";
import {
  applyPageBackgroundColor,
  applyPageBackgroundGradient,
  parseCssLinear,
  type GradientDef,
} from "../lib/gradient";
import { patchPageBackgroundInIr, syncImageNodeInIr, syncObjectStyleInIr, syncStackOrderInIr } from "../lib/design-ir-sync";
import { restackSelection, type StackDirection } from "../lib/layer-stack";
import { alignSelectionToFirst, matchSelectionSizeToFirst, type AlignEdge, type MatchSizeAxis } from "../lib/align-objects";
import { maximizeSelection } from "../lib/maximize-object";
import {
  attachDesignDocument,
  documentFromCanvasJson,
  projectToFabricJSON,
  validateFabricProjection,
} from "../../design/project";
import { writeCliCanvasJson } from "../../design/patch-fabric-json";
import { hydrateDesignIconFills } from "../lib/design-icons";
import { hydrateDesignImages, hydratePageBackground, normalizeFabricImageSize, patchFabricImageSrc, patchPageBackgroundSrc } from "../lib/design-images";
import { syncDesignNodesToCanvas } from "../lib/design-style-sync";
import type { CanvasPatchPlan } from "../../design/apply-plan";
import { getActiveDocument, setActiveDocument } from "../../design/tools";
import type { DesignDocument } from "../../design/types";

const MAX_HISTORY = 50;
const NUDGE_STEP = 1;
const NUDGE_SHIFT_STEP = 10;

const TEXT_PRESETS = {
  heading: { text: "Add a heading", fontSize: 48, fontWeight: "700", fontFamily: "Montserrat" },
  subheading: { text: "Add a subheading", fontSize: 32, fontWeight: "500", fontFamily: "Inter" },
  body: { text: "Add body text", fontSize: 18, fontWeight: "400", fontFamily: "Inter" },
} as const;

const SHAPE_DEFAULTS = {
  fill: "#6366f1",
  stroke: "",
  strokeWidth: 0,
  opacity: 1,
};

interface CanvasHistory {
  entries: string[];
  index: number;
}

export interface LayerItem {
  id: string;
  name: string;
  kind: string;
  visible: boolean;
}

function layerName(obj: fabric.FabricObject): string {
  const diagramLabel = readDiagramPartLabel(obj).trim();
  if (diagramLabel) return diagramLabel;
  const mermaidLabel = (obj as { _mermaidLabel?: string })._mermaidLabel;
  if (typeof mermaidLabel === "string" && mermaidLabel.trim()) return mermaidLabel.trim();
  if (isElementGroup(obj)) return elementDisplayName(obj);
  const id = readObjectId(obj);
  if (id) return id;
  if (obj instanceof fabric.Textbox || obj instanceof fabric.IText) {
    const text = (obj as fabric.Textbox).text?.trim();
    return text ? text.slice(0, 28) : "Text";
  }
  if (isIconObject(obj)) {
    const name = obj._iconName?.replace(/-/g, " ");
    return name ? name.replace(/\b\w/g, (c) => c.toUpperCase()) : "Icon";
  }
  if (obj instanceof fabric.FabricImage) return "Image";
  if (obj instanceof fabric.Rect) return "Rectangle";
  if (obj instanceof fabric.Circle) return "Circle";
  if (obj instanceof fabric.Triangle) return "Triangle";
  if (obj instanceof fabric.Line) return "Line";
  return obj.type || "Layer";
}

function canvasDeltaToParentSpace(obj: fabric.FabricObject, dx: number, dy: number) {
  const parent = obj.group;
  if (!parent || (dx === 0 && dy === 0)) return { dx, dy };
  const inv = fabric.util.invertTransform(parent.calcTransformMatrix());
  return {
    dx: inv[0] * dx + inv[2] * dy,
    dy: inv[1] * dx + inv[3] * dy,
  };
}

function nudgeFabricObject(obj: fabric.FabricObject, canvasDx: number, canvasDy: number) {
  const { dx, dy } = canvasDeltaToParentSpace(obj, canvasDx, canvasDy);
  const next: { left?: number; top?: number } = {};
  if (!obj.lockMovementX && dx) next.left = (obj.left || 0) + dx;
  if (!obj.lockMovementY && dy) next.top = (obj.top || 0) + dy;
  if (next.left == null && next.top == null) return false;
  obj.set(next);
  obj.setCoords();
  const parent = obj.group;
  if (parent) {
    parent.dirty = true;
    parent.setCoords();
  }
  return true;
}

function contentObjects(canvas: fabric.Canvas): fabric.FabricObject[] {
  return canvas.getObjects().filter((o) => !isBgImage(o));
}

export function useCanvasState() {
  const canvasMapRef = useRef<Map<string, fabric.Canvas>>(new Map());
  const historyMapRef = useRef<Map<string, CanvasHistory>>(new Map());
  const [activeCanvasId, setActiveCanvasId] = useState<string | null>(null);
  const activeCanvasIdRef = useRef<string | null>(null);
  const [selectedObject, setSelectedObject] = useState<fabric.FabricObject | null>(null);
  const styleClipboardRef = useRef<CopiedObjectStyle | null>(null);
  const [hasCopiedStyle, setHasCopiedStyle] = useState(false);
  const pointerPickRef = useRef<{
    ctrl: boolean;
    inner: fabric.FabricObject | null;
    prevActive: fabric.FabricObject | null;
    subTargets: fabric.FabricObject[];
  } | null>(null);
  const ctrlPickOnRef = useRef(false);
  const [selectionEpoch, setSelectionEpoch] = useState(0);
  const [layersEpoch, setLayersEpoch] = useState(0);
  const [canvasWidth, setCanvasWidth] = useState(1080);
  const [canvasHeight, setCanvasHeight] = useState(1080);
  const [zoom, setZoom] = useState(0.58);
  const [fitScale, setFitScale] = useState(0.58);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const isRestoringRef = useRef<Set<string>>(new Set());
  const nudgeDirtyRef = useRef(false);
  const patchHistoryTimersRef = useRef<Map<string, number>>(new Map());
  const layoutRequestRef = useRef(0);
  const restoreSeqRef = useRef<Map<string, number>>(new Map());
  const restoreQueueRef = useRef<Map<string, number>>(new Map());
  const loadedPagesRef = useRef<Set<string>>(new Set());

  // Helper to get the active canvas
  const getActiveCanvas = useCallback((): fabric.Canvas | null => {
    const id = activeCanvasIdRef.current;
    if (!id) return null;
    return canvasMapRef.current.get(id) ?? null;
  }, []);

  const setAllCanvasesCtrlPick = useCallback((on: boolean) => {
    if (ctrlPickOnRef.current === on) return;
    ctrlPickOnRef.current = on;
    for (const canvas of canvasMapRef.current.values()) {
      setElementGroupsCtrlPick(canvas, on);
      if (on) {
        const hovered = (canvas as fabric.Canvas & { _hoveredTarget?: fabric.FabricObject })._hoveredTarget;
        if (isElementGroup(hovered) || isInsideElementGroup(hovered)) {
          canvas.setCursor("pointer");
        }
      }
    }
  }, []);

  // Update undo/redo state for active canvas
  const updateUndoRedoState = useCallback((pageId: string) => {
    if (pageId !== activeCanvasIdRef.current) return;
    const hist = historyMapRef.current.get(pageId);
    if (!hist) {
      setCanUndo(false);
      setCanRedo(false);
      return;
    }
    setCanUndo(hist.index > 0);
    setCanRedo(hist.index < hist.entries.length - 1);
  }, []);

  const canvasHistoryJSON = useCallback((canvas: fabric.Canvas) => {
    let raw = JSON.stringify(canvas.toObject([...FABRIC_EXTRA_PROPS]));
    const mermaid = readLiveCanvasMermaid(canvas);
    if (mermaid) raw = attachCanvasMermaidSettings(raw, mermaid);
    const doc = getActiveDocument();
    return doc ? attachDesignDocument(raw, doc) : raw;
  }, []);

  const activateCanvas = useCallback((pageId: string) => {
    const prevId = activeCanvasIdRef.current;
    if (prevId === pageId) return false;
    // Mark the new page active first so the previous canvas's selection:cleared
    // does not wipe the object this click is about to select.
    activeCanvasIdRef.current = pageId;
    setActiveCanvasId(pageId);
    if (prevId) {
      const prevCanvas = canvasMapRef.current.get(prevId);
      if (prevCanvas) {
        prevCanvas.discardActiveObject();
        prevCanvas.requestRenderAll();
      }
    }
    updateUndoRedoState(pageId);
    return true;
  }, [updateUndoRedoState]);

  const saveHistory = useCallback((pageId: string) => {
    if (isRestoringRef.current.has(pageId)) return;
    if (!loadedPagesRef.current.has(pageId)) return;
    const canvas = canvasMapRef.current.get(pageId);
    if (!canvas) return;
    const pending = patchHistoryTimersRef.current.get(pageId);
    if (pending) {
      window.clearTimeout(pending);
      patchHistoryTimersRef.current.delete(pageId);
    }
    const json = canvasHistoryJSON(canvas);
    let hist = historyMapRef.current.get(pageId);
    if (!hist) {
      hist = { entries: [], index: -1 };
      historyMapRef.current.set(pageId, hist);
    }
    if (hist.index >= 0 && hist.entries[hist.index] === json) {
      updateUndoRedoState(pageId);
      return;
    }
    hist.entries = hist.entries.slice(0, hist.index + 1);
    hist.entries.push(json);
    if (hist.entries.length > MAX_HISTORY) hist.entries.shift();
    hist.index = hist.entries.length - 1;
    updateUndoRedoState(pageId);
  }, [canvasHistoryJSON, updateUndoRedoState]);

  const saveHistorySoon = useCallback((pageId: string) => {
    const prev = patchHistoryTimersRef.current.get(pageId);
    if (prev) window.clearTimeout(prev);
    const timer = window.setTimeout(() => {
      patchHistoryTimersRef.current.delete(pageId);
      saveHistory(pageId);
    }, 150);
    patchHistoryTimersRef.current.set(pageId, timer);
  }, [saveHistory]);

  const registerCanvas = useCallback((pageId: string, canvas: fabric.Canvas) => {
    canvasMapRef.current.set(pageId, canvas);

    const enableCtrlPickBeforeFindTarget = (e: PointerEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (ctrlPickOnRef.current) return;
      ctrlPickOnRef.current = true;
      setElementGroupsCtrlPick(canvas, true);
    };
    canvas.upperCanvasEl.addEventListener("pointerdown", enableCtrlPickBeforeFindTarget, true);
    const syncSelection = () => {
      if (activeCanvasIdRef.current !== pageId) activateCanvas(pageId);
      const active = canvas.getActiveObject();
      const pick = pointerPickRef.current;
      if (pick?.inner) {
        setSelectedObject(pick.inner);
      } else if (pick?.ctrl && isElementGroup(active)) {
        const inner = innerTargetFromEvent(active, pick.subTargets);
        setSelectedObject(inner ?? active);
      } else if (active instanceof fabric.ActiveSelection) {
        setSelectedObject(canvas.getActiveObjects()[0] ?? active);
      } else {
        setSelectedObject(active ?? null);
      }
      setSelectionEpoch((n) => n + 1);
    };
    canvas.upperCanvasEl.addEventListener(
      "pointerdown",
      () => {
        activateCanvas(pageId);
        queueMicrotask(syncSelection);
      },
      true
    );

    // Ctrl/Cmd+click a child inside a group without starting a group drag.
    canvas.on("mouse:down:before", (opt) => {
      const evt = opt.e as MouseEvent | undefined;
      const ctrl = !!(evt && (evt.ctrlKey || evt.metaKey));
      const subTargets = [...((opt.subTargets ?? []) as fabric.FabricObject[])];
      const prevActive = canvas.getActiveObject() ?? null;
      const onControl = !!(
        prevActive &&
        evt &&
        prevActive.findControl(canvas.getViewportPoint(evt as never))
      );
      const inner =
        ctrl && evt && !onControl
          ? resolveCtrlClickedChild(canvas, opt.target, subTargets, evt)
          : null;
      pointerPickRef.current = { ctrl, inner, prevActive, subTargets };
    });
    canvas.on("mouse:down", (opt) => {
      const evt = opt.e as MouseEvent | undefined;
      if (evt?.button === 2) {
        abortCanvasTransform(canvas);
        return;
      }
      const pick = pointerPickRef.current;
      if (!pick?.inner) return;
      if (pick.prevActive !== pick.inner) {
        abortCanvasTransform(canvas);
        if (canvas.getActiveObject() !== pick.inner) {
          canvas.setActiveObject(pick.inner);
        }
        canvas.setCursor("pointer");
        canvas.requestRenderAll();
      }
    });
    canvas.on("mouse:move", (opt) => {
      const evt = opt.e as MouseEvent | undefined;
      if (!evt || !(evt.ctrlKey || evt.metaKey)) return;
      if (isElementGroup(opt.target) || isInsideElementGroup(opt.target)) {
        canvas.setCursor("pointer");
      }
    });
    canvas.on("selection:created", syncSelection);
    canvas.on("selection:updated", syncSelection);
    canvas.on("selection:cleared", () => {
      if (activeCanvasIdRef.current === pageId) {
        pointerPickRef.current = null;
        setSelectedObject(null);
        setSelectionEpoch((n) => n + 1);
      }
    });
    installSnapGuides(canvas);
    installDiagramCanvas(canvas);
    installCanvasPointerMode(canvas);
    installTextEditScrollLock(canvas);
    installImageCropGestures(canvas, () => saveHistory(pageId));

    // History + layer events
    canvas.on("object:added", (e) => {
      const target = e.target;
      if (target) ensureObjectIdentity(target, canvas);
      if (target) ensureStyleRenderer(target);
      noteGlassBackdropSourceChange(target);
      saveHistory(pageId);
      if (!isRestoringRef.current.has(pageId)) setLayersEpoch((n) => n + 1);
    });
    canvas.on("object:scaling", (e) => {
      const target = e.target;
      if (target instanceof fabric.FabricImage) {
        const radius = (target as { _cornerRadius?: number })._cornerRadius;
        if (typeof radius === "number") applyImageCornerRadius(target, radius);
      } else if (target instanceof fabric.Rect) {
        const radius = (target as { _cornerRadius?: number })._cornerRadius;
        if (typeof radius === "number") applyRectCornerRadius(target, radius);
        else applyRectCornerRadius(target, (target.rx || 0) * Math.abs(target.scaleX || 1));
      }
      noteGlassBackdropSourceChange(target);
    });
    canvas.on("object:modified", (e) => {
      const target = e.target;
      if (target instanceof fabric.FabricImage) {
        const radius = (target as { _cornerRadius?: number })._cornerRadius;
        if (typeof radius === "number") applyImageCornerRadius(target, radius);
      } else if (target instanceof fabric.Rect) {
        const radius = (target as { _cornerRadius?: number })._cornerRadius;
        if (typeof radius === "number") applyRectCornerRadius(target, radius);
      }
      if (target && isConnectorObject(target)) bakeMarkupTransform(target);
      if (target && isDiagramNode(target)) syncConnectorsBoundTo(canvas, diagramNodeId(target));
      noteGlassBackdropSourceChange(target);
      saveHistory(pageId);
      setSelectionEpoch((n) => n + 1);
    });
    canvas.on("object:removed", (e) => {
      noteGlassBackdropSourceChange(e.target);
      saveHistory(pageId);
      if (!isRestoringRef.current.has(pageId)) setLayersEpoch((n) => n + 1);
    });

    if (ctrlPickOnRef.current) setElementGroupsCtrlPick(canvas, true);

    loadedPagesRef.current.delete(pageId);
  }, [activateCanvas, canvasHistoryJSON, saveHistory, updateUndoRedoState]);

  const markCanvasLoaded = useCallback((pageId: string) => {
    const canvas = canvasMapRef.current.get(pageId);
    if (!canvas) return;
    loadedPagesRef.current.add(pageId);
    historyMapRef.current.set(pageId, { entries: [canvasHistoryJSON(canvas)], index: 0 });
    updateUndoRedoState(pageId);
  }, [canvasHistoryJSON, updateUndoRedoState]);

  const unregisterCanvas = useCallback((pageId: string) => {
    canvasMapRef.current.delete(pageId);
    historyMapRef.current.delete(pageId);
    loadedPagesRef.current.delete(pageId);
  }, []);

  const setActiveCanvas = useCallback((pageId: string) => {
    const switched = activateCanvas(pageId);
    if (!switched) return;
    const nextCanvas = canvasMapRef.current.get(pageId);
    const active = nextCanvas?.getActiveObject();
    if (active instanceof fabric.ActiveSelection) {
      setSelectedObject(nextCanvas.getActiveObjects()[0] ?? active);
    } else {
      setSelectedObject(active ?? null);
    }
    setSelectionEpoch((n) => n + 1);
  }, [activateCanvas]);

  const openContextMenuAt = useCallback(
    (at: { pageId?: string; left?: number; top?: number; clientX: number; clientY: number }) => {
      if (at.pageId) setActiveCanvas(at.pageId);
      const pageId = at.pageId || activeCanvasIdRef.current;
      const canvas = pageId ? canvasMapRef.current.get(pageId) ?? null : getActiveCanvas();
      if (canvas && at.left != null && at.top != null) {
        abortCanvasTransform(canvas);
        const hit = findSelectableAt(canvas, at.left, at.top);
        const active = canvas.getActiveObject();
        if (hit) {
          const selected = canvas.getActiveObjects();
          if (!selected.includes(hit) && active !== hit) {
            canvas.setActiveObject(hit);
            setSelectedObject(hit);
            setSelectionEpoch((n) => n + 1);
          }
        } else if (!pointNearActiveObject(canvas, at.left, at.top)) {
          canvas.discardActiveObject();
          setSelectedObject(null);
          setSelectionEpoch((n) => n + 1);
        }
        canvas.requestRenderAll();
      }
      window.dispatchEvent(
        new CustomEvent("opend-context-menu", { detail: { x: at.clientX, y: at.clientY } })
      );
    },
    [setActiveCanvas, getActiveCanvas]
  );

  // ── Text ────────────────────────────────────────────────────────────

  const addText = useCallback(
    (preset: "heading" | "subheading" | "body") => {
      const canvas = getActiveCanvas();
      if (!canvas) return;
      const cfg = TEXT_PRESETS[preset];
      const text = new fabric.Textbox(cfg.text, {
        left: canvasWidth / 2 - 200,
        top: canvasHeight / 2 - 30,
        width: 400,
        fontSize: cfg.fontSize,
        fontWeight: cfg.fontWeight,
        fontFamily: cfg.fontFamily,
        fill: "#ffffff",
        textAlign: "center",
        editable: true,
      });
      canvas.add(text);
      canvas.setActiveObject(text);
      canvas.requestRenderAll();
    },
    [getActiveCanvas, canvasWidth, canvasHeight]
  );

  // ── Shapes ──────────────────────────────────────────────────────────

  const addShape = useCallback(
    (type: ShapeKind) => {
      const canvas = getActiveCanvas();
      if (!canvas) return;
      const live = readLiveCanvasMermaid(canvas);
      if (live?.type === "sequence") return;
      const mermaidShape = canvasLooksLikeDiagram(canvas) ? paletteMermaidShape(type) : null;
      if (mermaidShape) {
        if (!readLiveCanvasMermaid(canvas)) writeLiveCanvasMermaid(canvas, { type: "flowchart", direction: "TD" });
        void createMermaidNodeObject(canvas, mermaidShape, canvasWidth, canvasHeight).then((node) => {
          if (!node) return;
          canvas.add(node);
          adoptDiagramNode(canvas, node);
          canvas.setActiveObject(node);
          canvas.requestRenderAll();
        });
        return;
      }
      const obj = createShapeObject(type, canvasWidth, canvasHeight);
      if (!obj) return;
      if (!type.startsWith("connector") && type !== "line" && !type.startsWith("balloon")) {
        (obj as { _shapeKind?: string })._shapeKind = type;
      }
      canvas.add(obj);
      canvas.setActiveObject(obj);
      canvas.requestRenderAll();
    },
    [getActiveCanvas, canvasWidth, canvasHeight]
  );

  const addSequenceItem = useCallback(
    (kind: SequenceParticipantKind | "note" | "message" | "return" | SequenceFragmentKind) => {
      const canvas = getActiveCanvas();
      if (!canvas) return;
      const live = readLiveCanvasMermaid(canvas);
      writeLiveCanvasMermaid(canvas, {
        type: "sequence",
        autonumber: live?.type === "sequence" ? live.autonumber === true : false,
      });
      if (kind === "participant" || kind === "actor") {
        void createSequenceParticipantObject(canvas, kind, canvasWidth, canvasHeight).then((node) => {
          if (!node) return;
          const existing = canvas.getObjects().filter((obj) => (obj as { _seqRole?: string })._seqRole);
          const rightmost = existing.reduce((max, obj) => Math.max(max, (obj.left || 0) + (obj.width || 148) * (obj.scaleX || 1)), 40);
          const left = existing.length ? rightmost + 36 : 40;
          node.set({ left, top: 36 });
          node.setCoords();
          canvas.add(node);
          const id = (node as { _id?: string })._id || "P";
          const life = new fabric.Line([0, 0, 0, Math.max(180, canvasHeight - 88)], {
            left: left + ((node.width || 148) * (node.scaleX || 1)) / 2,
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
          canvas.setActiveObject(node);
          canvas.requestRenderAll();
        });
        return;
      }
      const participants = canvas.getObjects().filter((obj) => (obj as { _seqRole?: string })._seqRole);
      const from = participants[0];
      const to = participants[1] ?? participants[0];
      if (kind === "note") {
        const note = new fabric.Rect({
          left: (from?.left || 40) ,
          top: 140 + canvas.getObjects().filter((obj) => (obj as { _seqNote?: boolean })._seqNote).length * 56,
          width: 160,
          height: 48,
          fill: "#fef9c3",
          stroke: "#ca8a04",
          strokeWidth: 1.5,
        });
        (note as { _seqNote?: boolean })._seqNote = true;
        (note as { _seqNotePlace?: string })._seqNotePlace = "over";
        (note as { _seqNoteActors?: string })._seqNoteActors = (from as { _id?: string } | undefined)?._id || "A";
        (note as { _id?: string })._id = `note_${Date.now()}`;
        const noteText = new fabric.Textbox("Note", {
          left: (note.left || 40) + 8,
          top: (note.top || 140) + 8,
          width: 144,
          fontSize: 12,
          fontFamily: "Inter",
          fill: "#713f12",
        });
        (noteText as { _seqNoteTextFor?: string })._seqNoteTextFor = (note as { _id?: string })._id;
        canvas.add(note);
        canvas.add(noteText);
        canvas.setActiveObject(note);
        canvas.requestRenderAll();
        return;
      }
      if (kind === "loop" || kind === "alt" || kind === "opt" || kind === "par" || kind === "critical" || kind === "break") {
        const frag = new fabric.Rect({
          left: 24,
          top: 112,
          width: Math.max(240, canvasWidth - 48),
          height: 120,
          fill: "rgba(241,245,249,0.55)",
          stroke: "#94a3b8",
          strokeWidth: 1.5,
          strokeDashArray: [6, 4],
        });
        (frag as { _seqFragment?: boolean })._seqFragment = true;
        (frag as { _seqFragmentKind?: string })._seqFragmentKind = kind;
        (frag as { _seqFragmentLabel?: string })._seqFragmentLabel = kind;
        (frag as { _id?: string })._id = `frag_${Date.now()}`;
        canvas.add(frag);
        canvas.setActiveObject(frag);
        canvas.requestRenderAll();
        return;
      }
      if (!from || !to) return;
      const y = 140 + canvas.getObjects().filter((obj) => (obj as { _isConnector?: boolean })._isConnector).length * 48;
      const arrow: SequenceArrow = kind === "return" ? "-->>" : "->>";
      const start = { x: (from.left || 0) + ((from.width || 148) * (from.scaleX || 1)) / 2, y };
      const end = { x: (to.left || 0) + ((to.width || 148) * (to.scaleX || 1)) / 2, y };
      const path = new fabric.Path(`M ${start.x} ${start.y} L ${end.x} ${end.y}`, {
        stroke: "#334155",
        strokeWidth: 2,
        fill: "",
      });
      (path as { _isConnector?: boolean })._isConnector = true;
      (path as { _from?: string })._from = (from as { _id?: string })._id;
      (path as { _to?: string })._to = (to as { _id?: string })._id;
      (path as { _seqArrow?: string })._seqArrow = arrow;
      (path as { _edgeLabel?: string })._edgeLabel = kind === "return" ? "Response" : "Message";
      (path as { _connector?: unknown })._connector = {
        kind: "arrow",
        start,
        end,
        startHead: "none",
        endHead: "arrow",
        dash: kind === "return" ? "dashed" : "solid",
      };
      canvas.add(path);
      canvas.setActiveObject(path);
      canvas.requestRenderAll();
    },
    [getActiveCanvas, canvasWidth, canvasHeight],
  );

  const addMermaidNode = useCallback(
    (shape: MermaidShape) => {
      const canvas = getActiveCanvas();
      if (!canvas) return;
      if (readLiveCanvasMermaid(canvas)?.type === "sequence") return;
      if (!readLiveCanvasMermaid(canvas)) writeLiveCanvasMermaid(canvas, { type: "flowchart", direction: "TD" });
      void createMermaidNodeObject(canvas, shape, canvasWidth, canvasHeight).then((node) => {
        if (!node) return;
        canvas.add(node);
        adoptDiagramNode(canvas, node);
        canvas.setActiveObject(node);
        canvas.requestRenderAll();
      });
    },
    [getActiveCanvas, canvasWidth, canvasHeight],
  );

  const placeIconObject = useCallback(
    (obj: fabric.FabricObject, left: number, top: number, target = 120) => {
      const canvas = getActiveCanvas();
      if (!canvas) return;
      const w = Math.max(1, obj.width || 24);
      const h = Math.max(1, obj.height || 24);
      const scale = target / Math.max(w, h);
      obj.set({
        originX: "center",
        originY: "center",
        left,
        top,
        scaleX: scale,
        scaleY: scale,
        uniformScaling: true,
        lockScalingFlip: true,
      });
      canvas.add(obj);
      canvas.setActiveObject(obj);
      canvas.requestRenderAll();
    },
    [getActiveCanvas]
  );

  const addIcon = useCallback(
    async (pick: IconPick, at?: { left?: number; top?: number }) => {
      const canvas = getActiveCanvas();
      if (!canvas) return;
      const obj = await createIconFromPick(pick, SHAPE_DEFAULTS.fill);
      if (!obj) return;
      placeIconObject(obj, at?.left ?? canvasWidth / 2, at?.top ?? canvasHeight / 2);
    },
    [getActiveCanvas, canvasWidth, canvasHeight, placeIconObject]
  );

  const replaceSelectedIcon = useCallback(
    async (pick: IconPick) => {
      const canvas = getActiveCanvas();
      const pageId = activeCanvasIdRef.current;
      if (!canvas || !pageId || !isIconObject(selectedObject)) return;
      if (sameIconPick(pick, selectedObject._iconName)) return;
      const style = captureObjectStyle(selectedObject);
      const next = await createIconFromPick(pick, style.fill || SHAPE_DEFAULTS.fill);
      if (!next) return;
      applyObjectStyle(next, style);
      swapCanvasObject(canvas, selectedObject, next);
      next.set({ uniformScaling: true, lockScalingFlip: true });
      ensureStyleRenderer(next);
      canvas.setActiveObject(next);
      canvas.requestRenderAll();
      saveHistory(pageId);
      setSelectedObject(next);
      setSelectionEpoch((n) => n + 1);
    },
    [getActiveCanvas, selectedObject, saveHistory]
  );

  // ── Images ──────────────────────────────────────────────────────────

  const addImage = useCallback(
    async (url: string, opts?: { fit?: number; left?: number; top?: number }) => {
      const canvas = getActiveCanvas();
      if (!canvas) return;
      const left = opts?.left ?? canvasWidth / 2;
      const top = opts?.top ?? canvasHeight / 2;
      if (isSvgUrl(url)) {
        try {
          const svg = await (await fetch(url)).text();
          const name = decodeURIComponent(url.split("/").pop() || "icon").replace(/\.svg$/i, "");
          const obj = await createIconObjectFromSvg(svg, name, SHAPE_DEFAULTS.fill, url);
          if (obj) placeIconObject(obj, left, top);
        } catch (e) {
          console.error("Failed to load SVG icon:", e);
        }
        return;
      }
      try {
        const img = await fabric.FabricImage.fromURL(url, { crossOrigin: "anonymous" });
        const { width: nw, height: nh } = await normalizeFabricImageSize(img);
        const maxFit = opts?.fit ?? 0.6;
        const scale = Math.min((canvasWidth * maxFit) / nw, (canvasHeight * maxFit) / nh, 1);
        const displayW = nw * scale;
        const displayH = nh * scale;
        img.set({
          originX: "left",
          originY: "top",
          left: left - displayW / 2,
          top: top - displayH / 2,
          scaleX: scale,
          scaleY: scale,
          uniformScaling: true,
          lockScalingFlip: true,
        });
        applyImageCornerRadius(img, IMAGE_CORNER_RADIUS_DEFAULT);
        img.setCoords();
        canvas.add(img);
        ensureObjectIdentity(img, canvas);
        syncImageNodeInIr(img);
        canvas.setActiveObject(img);
        canvas.requestRenderAll();
        const pageId = activeCanvasIdRef.current;
        if (pageId) saveHistory(pageId);
      } catch (e) {
        console.error("Failed to load image:", e);
      }
    },
    [getActiveCanvas, canvasWidth, canvasHeight, placeIconObject, saveHistory]
  );

  const commitReplacedImage = useCallback(
    async (canvas: fabric.Canvas, pageId: string, target: fabric.FabricImage, url: string) => {
      const img = await fabric.FabricImage.fromURL(url, { crossOrigin: "anonymous" });
      await normalizeFabricImageSize(img);
      const style = captureObjectStyle(target);
      const radius = readImageCornerRadius(target);
      applyObjectStyle(img, style);
      const id = readObjectId(target);
      const frame = captureObjectFrame(target);
      const transfer = isCroppableImage(target) ? captureImageCropTransfer(target) : null;
      swapCanvasObject(canvas, target, img);
      if (id) (img as { _id?: string })._id = id;
      applyImageCornerRadius(img, radius);
      if (transfer) applyImageCropTransfer(img, transfer, frame);
      ensureStyleRenderer(img);
      syncImageNodeInIr(img);
      canvas.setActiveObject(img);
      canvas.requestRenderAll();
      saveHistory(pageId);
      setSelectedObject(img);
      setSelectionEpoch((n) => n + 1);
    },
    [saveHistory]
  );

  const addDroppedImages = useCallback(
    async (files: File[], at?: { pageId?: string; left?: number; top?: number }) => {
      if (at?.pageId) setActiveCanvas(at.pageId);
      const pageId = at?.pageId || activeCanvasIdRef.current;
      const canvas = pageId ? canvasMapRef.current.get(pageId) ?? null : getActiveCanvas();
      let replaced = false;
      let i = 0;
      for (const file of files) {
        const left = at?.left != null ? at.left + i * 28 : undefined;
        const top = at?.top != null ? at.top + i * 28 : undefined;
        if (isSvgFile(file)) {
          const svg = await file.text();
          const url = await uploadImageFile(file, "images");
          const obj = await createIconObjectFromSvg(
            svg,
            file.name.replace(/\.svg$/i, ""),
            SHAPE_DEFAULTS.fill,
            url || undefined
          );
          if (obj) {
            placeIconObject(obj, left ?? canvasWidth / 2, top ?? canvasHeight / 2);
            i += 1;
          }
          continue;
        }
        const url = await uploadImageFile(file, "images");
        if (!url) continue;
        const target =
          !replaced && canvas && pageId && left != null && top != null
            ? findCroppableImageAt(canvas, left, top)
            : null;
        if (target) {
          try {
            await commitReplacedImage(canvas, pageId, target, url);
            replaced = true;
          } catch (e) {
            console.error("Failed to replace image:", e);
          }
          continue;
        }
        await addImage(url, { fit: 0.6, left, top });
        i += 1;
      }
    },
    [addImage, setActiveCanvas, placeIconObject, canvasWidth, canvasHeight, getActiveCanvas, commitReplacedImage]
  );

  const readImageDropTarget = useCallback((pageId: string, left: number, top: number) => {
    const canvas = canvasMapRef.current.get(pageId);
    if (!canvas) return null;
    const img = findCroppableImageAt(canvas, left, top);
    if (!img) return null;
    const box = img.getBoundingRect();
    return { pageId, left: box.left, top: box.top, width: box.width, height: box.height };
  }, []);

  const replaceSelectedImage = useCallback(
    async (url: string) => {
      const canvas = getActiveCanvas();
      const pageId = activeCanvasIdRef.current;
      if (!canvas || !pageId) return;
      if (!(selectedObject instanceof fabric.FabricImage) || isBgImage(selectedObject)) return;
      try {
        await commitReplacedImage(canvas, pageId, selectedObject, url);
      } catch (e) {
        console.error("Failed to replace image:", e);
      }
    },
    [getActiveCanvas, selectedObject, commitReplacedImage]
  );

  const addImageFromClipboard = useCallback(
    async (event?: ClipboardEvent, replace = false) => {
      const blob = await imageBlobFromClipboard(event);
      if (!blob) return false;
      const url = await saveClipboardImageToUploads(blob);
      if (!url) return false;
      if (replace) await replaceSelectedImage(url);
      else await addImage(url, { fit: 0.92 });
      return true;
    },
    [addImage, replaceSelectedImage]
  );

  // ── Background ──────────────────────────────────────────────────────

  const setBackground = useCallback(
    (
      type: "color" | "gradient" | "image",
      value: string | GradientDef,
      opts?: { history?: boolean }
    ) => {
      const canvas = getActiveCanvas();
      const pageId = activeCanvasIdRef.current;
      if (!canvas || !pageId) return;
      const commit = opts?.history !== false;

      const finish = () => {
        invalidateGlassBackdrop(canvas);
        canvas.requestRenderAll();
        if (commit) saveHistory(pageId);
        if (selectedObject && isBgImage(selectedObject)) {
          canvas.discardActiveObject();
          setSelectedObject(null);
          setSelectionEpoch((n) => n + 1);
        }
      };

      if (type === "color") {
        if (typeof value !== "string") return;
        removePagePhoto(canvas);
        patchPageBackgroundInIr({ clear: true });
        applyPageBackgroundColor(canvas, value, canvasWidth, canvasHeight);
        finish();
        return;
      }

      if (type === "gradient") {
        removePagePhoto(canvas);
        patchPageBackgroundInIr({ clear: true });
        const def = typeof value === "string" ? parseCssLinear(value) : value;
        applyPageBackgroundGradient(canvas, def, canvasWidth, canvasHeight);
        finish();
        return;
      }

      if (typeof value !== "string") return;
      fabric.FabricImage.fromURL(value, { crossOrigin: "anonymous" }).then((img) => {
        const scaleX = canvasWidth / (img.width || 1);
        const scaleY = canvasHeight / (img.height || 1);
        img.set({
          left: 0,
          top: 0,
          originX: "left",
          originY: "top",
          scaleX,
          scaleY,
          _id: "canvas.photo",
        });
        removePagePhoto(canvas);
        patchPageBackgroundInIr({ src: value });
        lockBackgroundImage(img);
        canvas.add(img);
        stackPageBackgroundLayers(canvas);
        canvas.discardActiveObject();
        finish();
        setSelectedObject(null);
        setSelectionEpoch((n) => n + 1);
      });
    },
    [getActiveCanvas, canvasWidth, canvasHeight, saveHistory, selectedObject]
  );

  const lockSelectedAsBackground = useCallback(() => {
    const canvas = getActiveCanvas();
    const pageId = activeCanvasIdRef.current;
    const obj = selectedObject;
    if (!canvas || !pageId || !(obj instanceof fabric.FabricImage) || isBgImage(obj)) return;
    removePagePhoto(canvas);
    obj.set({
      originX: "left",
      originY: "top",
      left: 0,
      top: 0,
      scaleX: canvasWidth / (obj.width || 1),
      scaleY: canvasHeight / (obj.height || 1),
      angle: 0,
      flipX: false,
      flipY: false,
      _id: "canvas.photo",
    });
    const src =
      (typeof obj.getSrc === "function" ? obj.getSrc() : "") ||
      ((obj.getElement() as { src?: string } | null)?.src ?? "");
    if (src) patchPageBackgroundInIr({ src });
    lockBackgroundImage(obj);
    stackPageBackgroundLayers(canvas);
    canvas.discardActiveObject();
    invalidateGlassBackdrop(canvas);
    canvas.requestRenderAll();
    saveHistory(pageId);
    setSelectedObject(null);
    setSelectionEpoch((n) => n + 1);
  }, [getActiveCanvas, selectedObject, canvasWidth, canvasHeight, saveHistory]);

  // ── Object manipulation ─────────────────────────────────────────────

  const updateSelectedObject = useCallback(
    (props: Record<string, unknown>) => {
      const canvas = getActiveCanvas();
      const pageId = activeCanvasIdRef.current;
      const targets = isInsideElementGroup(selectedObject)
        ? selectedObject
          ? [selectedObject]
          : []
        : selectedCanvasObjects(canvas, selectedObject);
      if (!canvas || !pageId || targets.length === 0) return;
      for (const obj of targets) {
        applyObjectPatch(obj, props);
        syncObjectStyleInIr(obj);
      }
      const hidden = "visible" in props && props.visible === false;
      if (hidden && targets.every((obj) => obj.visible === false)) {
        canvas.discardActiveObject();
        setSelectedObject(null);
      } else {
        setSelectedObject(targets[0]);
      }
      canvas.requestRenderAll();
      saveHistorySoon(pageId);
      setSelectionEpoch((n) => n + 1);
      if ("_elementName" in props || "_id" in props || "_mermaidLabel" in props || "visible" in props) setLayersEpoch((n) => n + 1);
    },
    [getActiveCanvas, selectedObject, saveHistorySoon]
  );

  const setSelectionOrigin = useCallback(
    (next: { x?: number; y?: number }, target?: fabric.FabricObject | null) => {
      const canvas = getActiveCanvas();
      const pageId = activeCanvasIdRef.current;
      const obj = target && target.canvas === canvas ? target : canvas?.getActiveObject();
      if (!canvas || !pageId || !obj || isBgImage(obj)) return;
      const box = sceneBounds(obj);
      const dx = next.x == null ? 0 : next.x - box.left;
      const dy = next.y == null ? 0 : next.y - box.top;
      if (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05) return;
      if (!nudgeFabricObject(obj, dx, dy)) return;
      noteGlassBackdropSourceChange(obj);
      canvas.requestRenderAll();
      saveHistory(pageId);
      setSelectionEpoch((n) => n + 1);
    },
    [getActiveCanvas, saveHistory]
  );

  const nudgeSelected = useCallback(
    (canvasDx: number, canvasDy: number) => {
      const canvas = getActiveCanvas();
      if (!canvas || (canvasDx === 0 && canvasDy === 0)) return;
      const active = canvas.getActiveObject();
      if (!active || isBgImage(active)) return;
      const moved = nudgeFabricObject(active, canvasDx, canvasDy);
      if (!moved) return;
      if (isDiagramNode(active)) syncConnectorsBoundTo(canvas, diagramNodeId(active));
      noteGlassBackdropSourceChange(active);
      canvas.requestRenderAll();
      nudgeDirtyRef.current = true;
    },
    [getActiveCanvas]
  );

  const commitNudgeHistory = useCallback(() => {
    if (!nudgeDirtyRef.current) return;
    nudgeDirtyRef.current = false;
    const pageId = activeCanvasIdRef.current;
    if (pageId) saveHistory(pageId);
  }, [saveHistory]);

  const duplicateSelected = useCallback(async () => {
    const canvas = getActiveCanvas();
    const pageId = activeCanvasIdRef.current;
    const targets = selectedCanvasObjects(canvas, selectedObject);
    if (!canvas || !pageId || targets.length === 0) return;
    const clones = await cloneLiveObjects(canvas, targets);
    if (clones.length === 0) return;
    if (clones.length === 1) {
      canvas.setActiveObject(clones[0]);
      setSelectedObject(clones[0]);
    } else {
      const sel = new fabric.ActiveSelection(clones, { canvas });
      canvas.setActiveObject(sel);
      setSelectedObject(clones[0]);
    }
    setSelectionEpoch((n) => n + 1);
    setLayersEpoch((n) => n + 1);
  }, [getActiveCanvas, selectedObject]);

  const applyRectangularPattern = useCallback(
    async (sources: fabric.FabricObject[], offsets: { dx: number; dy: number }[]) => {
      const canvas = getActiveCanvas();
      const pageId = activeCanvasIdRef.current;
      const live = sources.filter((obj) => obj.canvas === canvas && !isBgImage(obj));
      if (!canvas || !pageId || live.length === 0 || offsets.length === 0) return;
      isRestoringRef.current.add(pageId);
      const clones: fabric.FabricObject[] = [];
      try {
        for (const offset of offsets) {
          clones.push(...(await cloneLiveObjects(canvas, live, offset)));
        }
      } finally {
        isRestoringRef.current.delete(pageId);
      }
      if (clones.length === 0) return;
      if (clones.length === 1) {
        canvas.setActiveObject(clones[0]);
        setSelectedObject(clones[0]);
      } else {
        canvas.setActiveObject(new fabric.ActiveSelection(clones, { canvas }));
        setSelectedObject(clones[0]);
      }
      saveHistory(pageId);
      setLayersEpoch((n) => n + 1);
      setSelectionEpoch((n) => n + 1);
    },
    [getActiveCanvas, saveHistory]
  );

  const applyMirror = useCallback(
    async (sources: fabric.FabricObject[], axis: "x" | "y", at: number, preserveOrientation = false) => {
      const canvas = getActiveCanvas();
      const pageId = activeCanvasIdRef.current;
      const live = sources.filter((obj) => obj.canvas === canvas && !isBgImage(obj));
      if (!canvas || !pageId || live.length === 0 || !Number.isFinite(at)) return;
      const posed = live.map((obj) => {
        const center = obj.getCenterPoint();
        return {
          obj,
          pose: {
            x: center.x,
            y: center.y,
            angle: obj.getTotalAngle(),
            scaleX: obj.scaleX ?? 1,
            scaleY: obj.scaleY ?? 1,
            skewX: obj.skewX || 0,
            skewY: obj.skewY || 0,
          },
        };
      });
      isRestoringRef.current.add(pageId);
      const clones: fabric.FabricObject[] = [];
      try {
        if (canvas.getActiveObject() instanceof fabric.ActiveSelection) canvas.discardActiveObject();
        for (const item of posed) {
          const created = await cloneLiveObjects(canvas, [item.obj], { dx: 0, dy: 0 });
          const clone = created[0];
          if (!clone) continue;
          const next = mirrorPose(item.pose, axis, at, preserveOrientation);
          clone.set({
            angle: next.angle,
            scaleX: next.scaleX,
            scaleY: next.scaleY,
            skewX: next.skewX,
            skewY: next.skewY,
          });
          clone.setPositionByOrigin(new fabric.Point(next.x, next.y), "center", "center");
          clone.setCoords();
          clones.push(clone);
        }
      } finally {
        isRestoringRef.current.delete(pageId);
      }
      if (clones.length === 0) return;
      if (clones.length === 1) {
        canvas.setActiveObject(clones[0]);
        setSelectedObject(clones[0]);
      } else {
        canvas.setActiveObject(new fabric.ActiveSelection(clones, { canvas }));
        setSelectedObject(clones[0]);
      }
      canvas.requestRenderAll();
      saveHistory(pageId);
      setLayersEpoch((n) => n + 1);
      setSelectionEpoch((n) => n + 1);
    },
    [getActiveCanvas, saveHistory]
  );

  const copySelectedObjects = useCallback(() => {
    const canvas = getActiveCanvas();
    const targets = selectedCanvasObjects(canvas, selectedObject);
    if (!canvas || targets.length === 0) return false;
    const payload = captureCopiedObjects(canvas, targets);
    if (!payload) return false;
    void writeCopiedObjectsToClipboard(payload);
    return true;
  }, [getActiveCanvas, selectedObject]);

  const pasteCopiedCanvasObjects = useCallback(async (raw?: string | null) => {
    const canvas = getActiveCanvas();
    if (!canvas) return false;
    const payload = parseCopiedObjects(raw) ?? readRememberedCopiedObjects();
    if (!payload) return false;
    const clones = await pasteCopiedObjects(canvas, payload);
    if (clones.length === 0) return false;
    if (clones.length === 1) {
      canvas.setActiveObject(clones[0]);
      setSelectedObject(clones[0]);
    } else {
      const sel = new fabric.ActiveSelection(clones, { canvas });
      canvas.setActiveObject(sel);
      setSelectedObject(clones[0]);
    }
    setSelectionEpoch((n) => n + 1);
    setLayersEpoch((n) => n + 1);
    return true;
  }, [getActiveCanvas]);

  const copySelectedStyle = useCallback(() => {
    const canvas = getActiveCanvas();
    const source = isInsideElementGroup(selectedObject)
      ? selectedObject
      : selectedCanvasObjects(canvas, selectedObject)[0];
    if (!source) return;
    styleClipboardRef.current = captureObjectStyle(source);
    setHasCopiedStyle(true);
  }, [getActiveCanvas, selectedObject]);

  const applyCopiedObjectStyle = useCallback(
    (style: CopiedObjectStyle) => {
      const canvas = getActiveCanvas();
      const pageId = activeCanvasIdRef.current;
      const targets = isInsideElementGroup(selectedObject)
        ? selectedObject
          ? [selectedObject]
          : []
        : selectedCanvasObjects(canvas, selectedObject);
      if (!canvas || !pageId || targets.length === 0) return;
      for (const obj of targets) {
        applyObjectStyle(obj, style);
        syncObjectStyleInIr(obj);
        obj.setCoords();
      }
      canvas.requestRenderAll();
      saveHistory(pageId);
      setSelectedObject(targets[0]);
      setSelectionEpoch((n) => n + 1);
    },
    [getActiveCanvas, selectedObject, saveHistory]
  );

  const pasteSelectedStyle = useCallback(() => {
    const style = styleClipboardRef.current;
    if (!style) return;
    applyCopiedObjectStyle(style);
  }, [applyCopiedObjectStyle]);

  const groupSelected = useCallback(() => {
    const canvas = getActiveCanvas();
    if (!canvas) return;
    const group = groupSelectedObjects(canvas);
    if (!group) return;
    setSelectedObject(group);
    setSelectionEpoch((n) => n + 1);
  }, [getActiveCanvas]);

  const ungroupSelected = useCallback(() => {
    const canvas = getActiveCanvas();
    if (!canvas) return;
    const active = canvas.getActiveObject();
    if (!isElementGroup(active)) return;
    const items = ungroupElement(canvas, active);
    setSelectedObject(items[0] ?? null);
    setSelectionEpoch((n) => n + 1);
  }, [getActiveCanvas]);

  const saveSelectionAsElement = useCallback(async () => {
    const canvas = getActiveCanvas();
    if (!canvas) return;
    let obj = canvas.getActiveObject();
    if (!obj) return;
    if (obj instanceof fabric.ActiveSelection || selectedCanvasObjects(canvas).length >= 2) {
      obj = groupSelectedObjects(canvas) ?? obj;
    }
    if (!obj || obj instanceof fabric.ActiveSelection) return;
    if (isElementGroup(obj)) configureElementGroup(obj);
    const payload = serializeAsElement(obj);
    const name = elementDisplayName(obj, "Element");
    try {
      const row = await api<LibraryElement>("POST", "/api/elements", {
        name,
        canvas_json: JSON.stringify({ objects: [payload.object] }),
        width: payload.width,
        height: payload.height,
      });
      if (row?.id) (obj as IdentifiedObject)._elementSource = String(row.id);
      window.dispatchEvent(new Event("opend-elements-changed"));
      setSelectedObject(obj);
      setSelectionEpoch((n) => n + 1);
    } catch (e) {
      console.error("Failed to save element:", e);
    }
  }, [getActiveCanvas]);

  const addLibraryElement = useCallback(
    async (canvasJson: string, name?: string, sourceId?: string) => {
      const canvas = getActiveCanvas();
      if (!canvas) return;
      const obj = await enlivenLibraryElement(canvasJson);
      if (!obj) return;
      obj.set({
        originX: "center",
        originY: "center",
        left: canvasWidth / 2,
        top: canvasHeight / 2,
      });
      if (sourceId) (obj as IdentifiedObject)._elementSource = sourceId;
      if (isElementGroup(obj)) {
        configureElementGroup(obj, obj._elementName || name);
      } else if (name) {
        (obj as { _elementName?: string })._elementName = name;
      }
      if (canvasLooksLikeDiagram(canvas)) {
        if (!readLiveCanvasMermaid(canvas)) writeLiveCanvasMermaid(canvas, { type: "flowchart", direction: "TD" });
        tagLibraryElementAsDiagramNode(obj);
      }
      retargetCloneTree(obj, canvas);
      const restoreDeep = (node: fabric.FabricObject) => {
        ensureStyleRenderer(node);
        if (node instanceof fabric.Group) node.getObjects().forEach(restoreDeep);
      };
      restoreDeep(obj);
      canvas.add(obj);
      canvas.setActiveObject(obj);
      canvas.requestRenderAll();
      setSelectedObject(obj);
      setSelectionEpoch((n) => n + 1);
    },
    [getActiveCanvas, canvasWidth, canvasHeight]
  );

  const deleteSelected = useCallback(() => {
    const canvas = getActiveCanvas();
    if (!canvas) return;
    if (selectedObject && isInsideElementGroup(selectedObject)) {
      const group = selectedObject.group as fabric.Group;
      group.remove(selectedObject);
      if (group.size() < 2) {
        ungroupElement(canvas, group);
      } else {
        group.dirty = true;
        canvas.setActiveObject(group);
        canvas.requestRenderAll();
      }
      setSelectedObject(canvas.getActiveObject() ?? null);
      setSelectionEpoch((n) => n + 1);
      return;
    }
    const active = canvas.getActiveObjects();
    if (active.length === 0) return;
    const pageId = activeCanvasIdRef.current;
    if (pageId) isRestoringRef.current.add(pageId);
    active.forEach((obj) => canvas.remove(obj));
    canvas.discardActiveObject();
    canvas.requestRenderAll();
    if (pageId) {
      isRestoringRef.current.delete(pageId);
      saveHistory(pageId);
    }
  }, [getActiveCanvas, selectedObject, saveHistory]);

  // ── Undo / Redo ─────────────────────────────────────────────────────

  const restoreFromHistory = useCallback(
    (index: number) => {
      const pageId = activeCanvasIdRef.current;
      const canvas = getActiveCanvas();
      if (!canvas || !pageId) return;
      const hist = historyMapRef.current.get(pageId);
      if (!hist || index < 0 || index >= hist.entries.length) return;
      if (isRestoringRef.current.has(pageId)) {
        restoreQueueRef.current.set(pageId, index);
        return;
      }
      const seq = (restoreSeqRef.current.get(pageId) ?? 0) + 1;
      restoreSeqRef.current.set(pageId, seq);
      isRestoringRef.current.add(pageId);
      const json = hist.entries[index];
      void loadFabricJSON(canvas, json, { throwOnError: true })
        .then(() => {
          if (restoreSeqRef.current.get(pageId) !== seq) return;
          hist.index = index;
          canvas.requestRenderAll();
          setActiveDocument(documentFromCanvasJson(json));
          updateUndoRedoState(pageId);
          setLayersEpoch((n) => n + 1);
        })
        .catch((err) => {
          console.warn("[history] restore failed", err);
        })
        .finally(() => {
          if (restoreSeqRef.current.get(pageId) !== seq) return;
          isRestoringRef.current.delete(pageId);
          const queued = restoreQueueRef.current.get(pageId);
          if (queued == null) return;
          restoreQueueRef.current.delete(pageId);
          restoreFromHistory(queued);
        });
    },
    [getActiveCanvas, updateUndoRedoState]
  );

  const undo = useCallback(() => {
    const pageId = activeCanvasIdRef.current;
    if (!pageId) return;
    saveHistory(pageId);
    const hist = historyMapRef.current.get(pageId);
    if (!hist || hist.index <= 0) return;
    restoreFromHistory(hist.index - 1);
  }, [restoreFromHistory, saveHistory]);

  const redo = useCallback(() => {
    const pageId = activeCanvasIdRef.current;
    if (!pageId) return;
    const hist = historyMapRef.current.get(pageId);
    if (!hist) return;
    restoreFromHistory(hist.index + 1);
  }, [restoreFromHistory]);

  // ── Canvas size ─────────────────────────────────────────────────────

  const setCanvasSize = useCallback(
    (width: number, height: number) => {
      setCanvasWidth(width);
      setCanvasHeight(height);
      // Resize all canvases
      const dpr = window.devicePixelRatio || 1;
      for (const canvas of canvasMapRef.current.values()) {
        canvas.setDimensions({ width: width * dpr, height: height * dpr }, { cssOnly: false });
        canvas.setDimensions({ width, height }, { cssOnly: true });
        canvas.setViewportTransform([dpr, 0, 0, dpr, 0, 0]);
        invalidateGlassBackdrop(canvas);
        canvas.requestRenderAll();
      }
    },
    []
  );

  // ── Zoom ────────────────────────────────────────────────────────────

  const fitMermaidSurface = useCallback(
    async (width: number, height: number) => {
      const canvas = getActiveCanvas();
      const pageId = activeCanvasIdRef.current;
      if (!canvas || !pageId || width < 40 || height < 40) return;
      if (!canvasIsMermaidMode(canvas) && !canvasLooksLikeDiagram(canvas)) return;
      const request = layoutRequestRef.current;
      const json = canvasHistoryJSON(canvas);
      const { source } = mermaidFromCanvasJson(json);
      if (!source.trim()) return;
      let layoutJson = "";
      try {
        layoutJson = await canvasJsonFromMermaidLayout(source, { width, height });
      } catch (err) {
        console.warn("[mermaid] surface layout failed", err);
        return;
      }
      if (canvasMapRef.current.get(pageId) !== canvas) return;
      if (request !== layoutRequestRef.current) return;
      const liveSource = mermaidFromCanvasJson(canvasHistoryJSON(canvas)).source;
      if (liveSource.trim() !== source.trim()) return;
      const needed = canvasSizeForMermaidJson(layoutJson, { width, height });
      setCanvasSize(needed.width, needed.height);
      isRestoringRef.current.add(pageId);
      try {
        await loadFabricJSON(canvas, layoutJson);
        canvas.getObjects().forEach((o) => {
          if (!(o as { _layerId?: string })._layerId) {
            (o as { _layerId?: string })._layerId = crypto.randomUUID();
          }
        });
        canvas.requestRenderAll();
        setActiveDocument(documentFromCanvasJson(canvasHistoryJSON(canvas)));
      } finally {
        isRestoringRef.current.delete(pageId);
      }
    },
    [getActiveCanvas, canvasHistoryJSON, setCanvasSize],
  );

  const zoomToFit = useCallback(() => {
    const canvas = getActiveCanvas();
    if (canvas && (canvasIsMermaidMode(canvas) || canvasLooksLikeDiagram(canvas))) {
      const scroller = document.getElementById("opend-canvas-scroll");
      const width = Math.max(320, Math.floor((scroller?.clientWidth || canvasWidth) - 24));
      const height = Math.max(240, Math.floor((scroller?.clientHeight || canvasHeight) - 24));
      void fitMermaidSurface(width, height);
      setZoom(1);
      return;
    }
    setZoom(fitScale);
  }, [fitScale, getActiveCanvas, canvasWidth, canvasHeight, fitMermaidSurface]);

  const zoomIn = useCallback(() => {
    setZoom((z) => Math.min(z * 1.2, 3));
  }, []);

  const zoomOut = useCallback(() => {
    setZoom((z) => Math.max(z / 1.2, 0.05));
  }, []);

  // ── Export ──────────────────────────────────────────────────────────

  const captureCanvasScreenshot = useCallback((): string | null => {
    const canvas = getActiveCanvas();
    if (!canvas) return null;
    const activeObj = canvas.getActiveObject();
    canvas.discardActiveObject();
    const dataURL = canvasToScreenshotDataUrl(canvas);
    if (activeObj) {
      canvas.setActiveObject(activeObj);
      canvas.requestRenderAll();
    }
    return dataURL;
  }, [getActiveCanvas]);

  const exportPNG = useCallback(
    async (opts?: { toProject?: boolean; name?: string }) => {
      const canvas = getActiveCanvas();
      if (!canvas) return null;
      const activeObj = canvas.getActiveObject();
      canvas.discardActiveObject();
      const dataURL = canvasToPngDataUrl(canvas, 2);
      if (activeObj) {
        canvas.setActiveObject(activeObj);
        canvas.requestRenderAll();
      }
      if (opts?.toProject && features.projectExport) {
        return api<{ path: string; filename: string; relative: string }>("POST", "/api/export/png", {
          name: opts.name || "design",
          image: dataURL,
        });
      }
      const slug = (opts?.name || "design")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "design";
      const link = document.createElement("a");
      link.download = `${slug}.png`;
      link.href = dataURL;
      link.click();
      return null;
    },
    [getActiveCanvas]
  );

  const exportPDF = useCallback(
    async (opts?: { toProject?: boolean; name?: string }) => {
      const canvas = getActiveCanvas();
      if (!canvas) return null;
      const activeObj = canvas.getActiveObject();
      canvas.discardActiveObject();
      let bytes: Uint8Array;
      try {
        bytes = canvasToPdfBytes(canvas, canvasWidth, canvasHeight, 2);
      } finally {
        if (activeObj) {
          canvas.setActiveObject(activeObj);
          canvas.requestRenderAll();
        }
      }
      const slug = (opts?.name || "design")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "design";
      if (opts?.toProject && features.projectExport) {
        return api<{ path: string; filename: string; relative: string }>("POST", "/api/export/pdf", {
          name: opts.name || "design",
          pdf: pdfToDataUrl(bytes),
        });
      }
      downloadPdfBytes(bytes, `${slug}.pdf`);
      return null;
    },
    [getActiveCanvas, canvasWidth, canvasHeight]
  );

  const copyDesignToClipboard = useCallback(async (): Promise<boolean> => {
    const canvas = getActiveCanvas();
    if (!canvas) return false;
    const activeObj = canvas.getActiveObject();
    canvas.discardActiveObject();
    try {
      await copyCanvasPngToClipboard(canvas);
      return true;
    } catch {
      return false;
    } finally {
      if (activeObj) {
        canvas.setActiveObject(activeObj);
        canvas.requestRenderAll();
      }
    }
  }, [getActiveCanvas]);

  // ── Serialization ───────────────────────────────────────────────────

  const getCanvasJSON = useCallback(() => {
    const canvas = getActiveCanvas();
    if (!canvas) return "{}";
    return canvasHistoryJSON(canvas);
  }, [getActiveCanvas, canvasHistoryJSON]);

  const getCanvasJSONForPage = useCallback(
    (pageId: string) => {
      const canvas = canvasMapRef.current.get(pageId);
      if (!canvas) return "{}";
      const json = canvasHistoryJSON(canvas);
      const lines = pageConstructionLines(pageId);
      return lines == null ? json : attachConstructionLines(json, lines);
    },
    [canvasHistoryJSON],
  );

  const patchDesignOnCanvas = useCallback(
    async (doc: DesignDocument, plan: CanvasPatchPlan): Promise<boolean> => {
      const canvas = getActiveCanvas();
      const pageId = activeCanvasIdRef.current;
      if (!canvas || !pageId || plan.mode !== "patch") return false;
      setActiveDocument(doc);
      let changed = false;
      for (const row of plan.images ?? []) {
        const next = await patchFabricImageSrc(canvas, row.id, row.url);
        if (next) changed = true;
      }
      if (plan.pageBackground !== undefined) {
        if (plan.pageBackground === null) {
          removePagePhoto(canvas);
          changed = true;
        } else {
          const ok = await patchPageBackgroundSrc(canvas, plan.pageBackground, canvasWidth, canvasHeight);
          if (!ok) return false;
          changed = true;
        }
      }
      if (plan.styleNodeIds?.length) {
        const ok = await syncDesignNodesToCanvas(canvas, doc, plan.styleNodeIds);
        if (!ok) return false;
        changed = true;
      }
      if (changed) {
        invalidateGlassBackdrop(canvas);
        canvas.requestRenderAll();
        saveHistory(pageId);
      }
      return true;
    },
    [getActiveCanvas, saveHistory, canvasWidth, canvasHeight],
  );

  const applyDesignDocument = useCallback(
    async (doc: DesignDocument) => {
      const canvas = getActiveCanvas();
      const pageId = activeCanvasIdRef.current;
      if (!canvas || !pageId) {
        console.warn("[design] applyDesignDocument skipped — no active canvas", { pageId });
        return;
      }
      setActiveDocument(doc);
      const fabricJson = projectToFabricJSON(doc);
      const projection = validateFabricProjection(doc, fabricJson);
      if (!projection.ok) {
        console.warn("[design] applyDesignDocument projection mismatch", projection);
      } else if (projection.offCanvas.length) {
        console.info("[design] applyDesignDocument — instances off canvas", projection);
      } else {
        console.log("[design] applyDesignDocument", {
          instances: projection.instances.length,
          objects: JSON.parse(fabricJson).objects?.length,
        });
      }
      isRestoringRef.current.add(pageId);
      try {
        await loadFabricJSON(canvas, fabricJson);
        await hydratePageBackground(canvas, canvasWidth, canvasHeight);
        canvas.getObjects().forEach((o) => {
          if (o.shadow) {
            o.objectCaching = false;
            o.dirty = true;
          }
        });
        await hydrateDesignIconFills(canvas, doc);
        await hydrateDesignImages(canvas, doc);
        canvas.discardActiveObject();
        canvas.requestRenderAll();
        setSelectedObject(null);
        setSelectionEpoch((n) => n + 1);
        setLayersEpoch((n) => n + 1);
      } finally {
        isRestoringRef.current.delete(pageId);
      }
      saveHistory(pageId);
    },
    [getActiveCanvas, saveHistory, canvasWidth, canvasHeight],
  );

  /** Keep editor groups: patch the live Fabric JSON from IR (create / delete / use_widget). */
  const applyPatchedDocument = useCallback(
    async (doc: DesignDocument): Promise<boolean> => {
      const canvas = getActiveCanvas();
      const pageId = activeCanvasIdRef.current;
      if (!canvas || !pageId) {
        console.warn("[design] applyPatchedDocument skipped — no active canvas", { pageId });
        return false;
      }
      setActiveDocument(doc);
      const fabricJson = writeCliCanvasJson(canvasHistoryJSON(canvas), doc, { source: "agent" });
      isRestoringRef.current.add(pageId);
      try {
        await loadFabricJSON(canvas, fabricJson);
        await hydratePageBackground(canvas, canvasWidth, canvasHeight);
        canvas.getObjects().forEach((o) => {
          if (o.shadow) {
            o.objectCaching = false;
            o.dirty = true;
          }
        });
        await hydrateDesignIconFills(canvas, doc);
        await hydrateDesignImages(canvas, doc);
        canvas.discardActiveObject();
        canvas.requestRenderAll();
        setSelectedObject(null);
        setSelectionEpoch((n) => n + 1);
        setLayersEpoch((n) => n + 1);
      } finally {
        isRestoringRef.current.delete(pageId);
      }
      saveHistory(pageId);
      return true;
    },
    [getActiveCanvas, canvasHistoryJSON, saveHistory, canvasWidth, canvasHeight],
  );

  const applyCanvasJson = useCallback(
    async (canvasJson: string) => {
      const canvas = getActiveCanvas();
      const pageId = activeCanvasIdRef.current;
      if (!canvas || !pageId) return;
      layoutRequestRef.current += 1;
      isRestoringRef.current.add(pageId);
      try {
        await loadFabricJSON(canvas, canvasJson);
        canvas.getObjects().forEach((o) => {
          if (!(o as { _layerId?: string })._layerId) {
            (o as { _layerId?: string })._layerId = crypto.randomUUID();
          }
        });
        canvas.requestRenderAll();
        setActiveDocument(documentFromCanvasJson(canvasJson));
        historyMapRef.current.set(pageId, {
          entries: [canvasHistoryJSON(canvas)],
          index: 0,
        });
        updateUndoRedoState(pageId);
        setLayersEpoch((n) => n + 1);
        loadedPagesRef.current.add(pageId);
      } finally {
        isRestoringRef.current.delete(pageId);
      }
      saveHistory(pageId);
    },
    [getActiveCanvas, canvasHistoryJSON, saveHistory, updateUndoRedoState],
  );

  const setMermaidDirection = useCallback(
    async (direction: MermaidDirection) => {
      const canvas = getActiveCanvas();
      const pageId = activeCanvasIdRef.current;
      if (!canvas || !pageId) return;
      if (readLiveCanvasMermaid(canvas)?.type === "sequence") return;
      const request = ++layoutRequestRef.current;
      const json = canvasHistoryJSON(canvas);
      const { graph } = mermaidFromCanvasJson(json);
      if (!graph || typeof graph !== "object" || !("direction" in graph)) return;
      (graph as { direction: MermaidDirection }).direction = direction;
      const source = serializeMermaidFlowchart(graph as Parameters<typeof serializeMermaidFlowchart>[0]);
      let layoutJson = "";
      try {
        layoutJson = await canvasJsonFromMermaidLayout(source, { width: canvasWidth, height: canvasHeight });
      } catch (err) {
        console.warn("[mermaid] direction layout failed", err);
        return;
      }
      if (request !== layoutRequestRef.current) return;
      if (canvasMapRef.current.get(pageId) !== canvas) return;
      isRestoringRef.current.add(pageId);
      try {
        const applied = applyMermaidLayoutToCanvas(canvas, layoutJson, direction);
        if (!applied) {
          console.warn("[mermaid] direction layout could not map the current page");
          return;
        }
      } finally {
        isRestoringRef.current.delete(pageId);
      }
      if (activeCanvasIdRef.current === pageId) {
        setActiveDocument(documentFromCanvasJson(canvasHistoryJSON(canvas)));
      }
      saveHistory(pageId);
      setLayersEpoch((n) => n + 1);
    },
    [getActiveCanvas, canvasHistoryJSON, saveHistory, canvasWidth, canvasHeight],
  );

  const loadTemplate = useCallback(
    (template: Template) => {
      setCanvasWidth(template.width);
      setCanvasHeight(template.height);
      // Template loading — resize all canvases to new dimensions
      const dpr = window.devicePixelRatio || 1;
      for (const canvas of canvasMapRef.current.values()) {
        canvas.setDimensions(
          { width: template.width * dpr, height: template.height * dpr },
          { cssOnly: false }
        );
        canvas.setDimensions({ width: template.width, height: template.height }, { cssOnly: true });
        canvas.setViewportTransform([dpr, 0, 0, dpr, 0, 0]);
      }
      // Load template JSON onto active canvas
      const canvas = getActiveCanvas();
      const pageId = activeCanvasIdRef.current;
      if (canvas && pageId) {
        isRestoringRef.current.add(pageId);
        void loadFabricJSON(canvas, template.canvas_json)
          .then(() => {
            canvas.getObjects().forEach((o) => {
              if (o.shadow) {
                o.objectCaching = false;
                o.dirty = true;
              }
              if (!(o as { _layerId?: string })._layerId) {
                (o as { _layerId?: string })._layerId = crypto.randomUUID();
              }
            });
            canvas.requestRenderAll();
            setActiveDocument(documentFromCanvasJson(template.canvas_json));
            historyMapRef.current.set(pageId, {
              entries: [canvasHistoryJSON(canvas)],
              index: 0,
            });
            updateUndoRedoState(pageId);
            setLayersEpoch((n) => n + 1);
          })
          .finally(() => {
            isRestoringRef.current.delete(pageId);
          });
      }
    },
    [getActiveCanvas, canvasHistoryJSON, updateUndoRedoState]
  );

  const restackSelected = useCallback(
    (direction: StackDirection) => {
      const canvas = getActiveCanvas();
      const pageId = activeCanvasIdRef.current;
      if (!canvas || !pageId) return;
      const next = restackSelection(canvas, selectedObject, direction);
      if (!next) return;
      syncStackOrderInIr(canvas.getObjects().filter((obj) => !isBgImage(obj)));
      saveHistory(pageId);
      setLayersEpoch((n) => n + 1);
      setSelectionEpoch((n) => n + 1);
    },
    [getActiveCanvas, selectedObject, saveHistory]
  );

  const bringSelectionToFront = useCallback(() => restackSelected("front"), [restackSelected]);
  const sendSelectionToBack = useCallback(() => restackSelected("back"), [restackSelected]);

  const alignSelected = useCallback(
    (edge: AlignEdge) => {
      const canvas = getActiveCanvas();
      const pageId = activeCanvasIdRef.current;
      if (!canvas || !pageId) return;
      const moved = alignSelectionToFirst(canvas, selectedObject, edge);
      if (!moved) return;
      const active = canvas.getActiveObject();
      if (active) noteGlassBackdropSourceChange(active);
      saveHistory(pageId);
      setSelectionEpoch((n) => n + 1);
    },
    [getActiveCanvas, selectedObject, saveHistory]
  );

  const matchSelectedSize = useCallback(
    (axis: MatchSizeAxis) => {
      const canvas = getActiveCanvas();
      const pageId = activeCanvasIdRef.current;
      if (!canvas || !pageId) return;
      const changed = matchSelectionSizeToFirst(canvas, selectedObject, axis);
      if (!changed) return;
      for (const obj of selectedCanvasObjects(canvas, selectedObject)) {
        if (obj instanceof fabric.FabricImage && !isBgImage(obj)) syncImageNodeInIr(obj);
      }
      const active = canvas.getActiveObject();
      if (active) noteGlassBackdropSourceChange(active);
      saveHistory(pageId);
      setSelectionEpoch((n) => n + 1);
    },
    [getActiveCanvas, selectedObject, saveHistory]
  );

  const resetSelectedImage = useCallback(() => {
    const canvas = getActiveCanvas();
    const pageId = activeCanvasIdRef.current;
    if (!canvas || !pageId) return;
    const targets = selectedCanvasObjects(canvas, selectedObject).filter(isCroppableImage);
    if (targets.length === 0) return;
    for (const img of targets) {
      resetImageFrame(img, canvasWidth, canvasHeight);
      syncImageNodeInIr(img);
    }
    const active = canvas.getActiveObject();
    if (active) {
      active.setCoords();
      noteGlassBackdropSourceChange(active);
    }
    canvas.requestRenderAll();
    saveHistory(pageId);
    setSelectionEpoch((n) => n + 1);
  }, [getActiveCanvas, selectedObject, canvasWidth, canvasHeight, saveHistory]);

  const maximizeSelected = useCallback(() => {
    const canvas = getActiveCanvas();
    const pageId = activeCanvasIdRef.current;
    if (!canvas || !pageId) return;
    const ok = maximizeSelection(canvas, selectedObject, canvasWidth, canvasHeight);
    if (!ok) return;
    const targets = selectedCanvasObjects(canvas, selectedObject);
    for (const obj of targets) {
      if (obj instanceof fabric.FabricImage && !isBgImage(obj)) syncImageNodeInIr(obj);
    }
    const active = canvas.getActiveObject();
    if (active) {
      active.setCoords();
      noteGlassBackdropSourceChange(active);
    }
    canvas.requestRenderAll();
    saveHistory(pageId);
    setSelectedObject(canvas.getActiveObject() ?? selectedObject);
    setSelectionEpoch((n) => n + 1);
  }, [getActiveCanvas, selectedObject, canvasWidth, canvasHeight, saveHistory]);

  // ── Keyboard shortcuts ──────────────────────────────────────────────

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey;
      if (meta) setAllCanvasesCtrlPick(true);
      if (isTextEditing()) return;
      const key = e.key.toLowerCase();
      if (meta && key === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (meta && key === "z" && e.shiftKey) {
        e.preventDefault();
        redo();
      } else if ((e.key === "Delete" || e.key === "Backspace") && !isTextEditing()) {
        e.preventDefault();
        deleteSelected();
      } else if (meta && e.key.toLowerCase() === "g" && !isTextEditing()) {
        e.preventDefault();
        if (e.shiftKey) ungroupSelected();
        else groupSelected();
      } else if (meta && e.key.toLowerCase() === "x" && !isTextEditing()) {
        if (copySelectedObjects()) {
          e.preventDefault();
          deleteSelected();
        }
      } else if (meta && e.key.toLowerCase() === "c" && !e.shiftKey && !isTextEditing()) {
        if (copySelectedObjects()) e.preventDefault();
      } else if (meta && e.key.toLowerCase() === "d" && !isTextEditing()) {
        e.preventDefault();
        void duplicateSelected();
      } else if (meta && (e.key === "]" || e.key === "[") && !isTextEditing()) {
        e.preventDefault();
        if (e.key === "]") bringSelectionToFront();
        else sendSelectionToBack();
      } else if (
        !meta &&
        (e.key === "ArrowLeft" ||
          e.key === "ArrowRight" ||
          e.key === "ArrowUp" ||
          e.key === "ArrowDown") &&
        !isTextEditing()
      ) {
        e.preventDefault();
        const step = e.shiftKey ? NUDGE_SHIFT_STEP : NUDGE_STEP;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        nudgeSelected(dx, dy);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (!e.ctrlKey && !e.metaKey) setAllCanvasesCtrlPick(false);
      if (
        e.key === "ArrowLeft" ||
        e.key === "ArrowRight" ||
        e.key === "ArrowUp" ||
        e.key === "ArrowDown"
      ) {
        commitNudgeHistory();
      }
    };
    const onBlur = () => {
      setAllCanvasesCtrlPick(false);
      commitNudgeHistory();
    };
    const onPaste = (e: ClipboardEvent) => {
      if (isTextEditing()) return;
      const text = e.clipboardData?.getData("text/plain") ?? "";
      const objectPayload = parseCopiedObjects(text) ?? (e.clipboardData ? null : readRememberedCopiedObjects());
      const hasImage = Array.from(e.clipboardData?.items ?? []).some((item) =>
        item.type.startsWith("image/")
      );
      if (objectPayload && !hasImage) {
        e.preventDefault();
        void pasteCopiedCanvasObjects(text);
        return;
      }
      if (hasImage) {
        e.preventDefault();
        void addImageFromClipboard(e);
        return;
      }
      if (!text && readRememberedCopiedObjects()) {
        e.preventDefault();
        void pasteCopiedCanvasObjects();
      }
    };
    window.addEventListener("keydown", handler);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", handler);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("paste", onPaste);
    };
  }, [undo, redo, deleteSelected, addImageFromClipboard, groupSelected, ungroupSelected, setAllCanvasesCtrlPick, nudgeSelected, commitNudgeHistory, copySelectedObjects, pasteCopiedCanvasObjects, duplicateSelected, bringSelectionToFront, sendSelectionToBack]);

  function isTextEditing(): boolean {
    const el = document.activeElement;
    if (
      el instanceof HTMLInputElement ||
      el instanceof HTMLTextAreaElement ||
      el instanceof HTMLSelectElement ||
      (el instanceof HTMLElement && (el.isContentEditable || el.closest(".prop-slider")))
    ) {
      return true;
    }
    const canvas = getActiveCanvas();
    if (!canvas) return false;
    const obj = canvas.getActiveObject();
    return obj instanceof fabric.IText && obj.isEditing === true;
  }

  const getLayers = useCallback((): LayerItem[] => {
    const canvas = getActiveCanvas();
    if (!canvas) return [];
    return contentObjects(canvas)
      .map((obj) => ({
        id: (obj as { _layerId?: string })._layerId || String(contentObjects(canvas).indexOf(obj)),
        name: layerName(obj),
        kind: obj.type || "object",
        visible: obj.visible !== false,
      }))
      .reverse();
  }, [getActiveCanvas, layersEpoch, activeCanvasId]);

  const toggleLayerVisible = useCallback(
    (id: string) => {
      const canvas = getActiveCanvas();
      const pageId = activeCanvasIdRef.current;
      if (!canvas || !pageId) return;
      const objects = contentObjects(canvas);
      const obj =
        objects.find((o) => (o as { _layerId?: string })._layerId === id) ??
        objects[Number(id)];
      if (!obj) return;
      applyObjectPatch(obj, { visible: obj.visible === false });
      const active = canvas.getActiveObject();
      const selected = canvas.getActiveObjects();
      const allHidden =
        (active instanceof fabric.ActiveSelection
          ? selected.every((item) => item.visible === false)
          : active?.visible === false) ?? false;
      if (allHidden) {
        canvas.discardActiveObject();
        setSelectedObject(null);
      }
      canvas.requestRenderAll();
      saveHistory(pageId);
      setLayersEpoch((n) => n + 1);
      setSelectionEpoch((n) => n + 1);
    },
    [getActiveCanvas, saveHistory]
  );

  const selectLayer = useCallback(
    (id: string) => {
      const canvas = getActiveCanvas();
      if (!canvas) return;
      const objects = contentObjects(canvas);
      const obj =
        objects.find((o) => (o as { _layerId?: string })._layerId === id) ??
        objects[Number(id)];
      if (!obj) return;
      canvas.setActiveObject(obj);
      canvas.requestRenderAll();
      setSelectedObject(obj);
      setSelectionEpoch((n) => n + 1);
    },
    [getActiveCanvas]
  );

  const reorderLayers = useCallback(
    (fromDisplayIndex: number, toDisplayIndex: number) => {
      const canvas = getActiveCanvas();
      const pageId = activeCanvasIdRef.current;
      if (!canvas || !pageId) return;
      const display = [...contentObjects(canvas)].reverse();
      if (
        fromDisplayIndex < 0 ||
        toDisplayIndex < 0 ||
        fromDisplayIndex >= display.length ||
        toDisplayIndex >= display.length ||
        fromDisplayIndex === toDisplayIndex
      ) {
        return;
      }
      const [moved] = display.splice(fromDisplayIndex, 1);
      display.splice(toDisplayIndex, 0, moved);
      const bg = canvas.getObjects().find(isBgImage);
      let index = 0;
      if (bg) {
        canvas.moveObjectTo(bg, 0);
        index = 1;
      }
      for (const obj of display.slice().reverse()) {
        canvas.moveObjectTo(obj, index++);
      }
      canvas.requestRenderAll();
      saveHistory(pageId);
      setLayersEpoch((n) => n + 1);
    },
    [getActiveCanvas, saveHistory]
  );

  return {
    // Canvas map management
    registerCanvas,
    markCanvasLoaded,
    unregisterCanvas,
    setActiveCanvas,
    openContextMenuAt,
    activeCanvasId,
    canvasMap: canvasMapRef,
    // For backward compat (right-sidebar uses canvas directly)
    get canvas() {
      return getActiveCanvas();
    },
    selectedObject,
    selectionEpoch,
    canvasWidth,
    canvasHeight,
    zoom,
    setZoomRaw: setZoom,
    fitScale,
    setFitScale,
    addText,
    addShape,
    addMermaidNode,
    addSequenceItem,
    setMermaidDirection,
    fitMermaidSurface,
    addIcon,
    replaceSelectedIcon,
    addImage,
    addDroppedImages,
    readImageDropTarget,
    addImageFromClipboard,
    replaceSelectedImage,
    setBackground,
    lockSelectedAsBackground,
    updateSelectedObject,
    setSelectionOrigin,
    copySelectedObjects,
    pasteCopiedCanvasObjects,
    duplicateSelected,
    applyRectangularPattern,
    applyMirror,
    copySelectedStyle,
    pasteSelectedStyle,
    applyCopiedObjectStyle,
    hasCopiedStyle,
    groupSelected,
    ungroupSelected,
    saveSelectionAsElement,
    addLibraryElement,
    deleteSelected,
    undo,
    redo,
    canUndo,
    canRedo,
    setCanvasSize,
    zoomToFit,
    zoomIn,
    zoomOut,
    captureCanvasScreenshot,
    exportPNG,
    exportPDF,
    copyDesignToClipboard,
    getCanvasJSON,
    getCanvasJSONForPage,
    applyDesignDocument,
    applyPatchedDocument,
    patchDesignOnCanvas,
    loadTemplate,
    applyCanvasJson,
    layersEpoch,
    getLayers,
    selectLayer,
    toggleLayerVisible,
    reorderLayers,
    bringSelectionToFront,
    sendSelectionToBack,
    alignSelected,
    matchSelectedSize,
    maximizeSelected,
    resetSelectedImage,
  };
}
