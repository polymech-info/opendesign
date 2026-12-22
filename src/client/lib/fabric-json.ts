import * as fabric from "fabric";
import { restoreImageCornerRadii, FABRIC_EXTRA_PROPS } from "./image-radius";
import { isBgImage, restoreLockedBackgrounds } from "./background-image";
import { restoreStylePresets } from "./style-presets";
import { restoreObjectGradients } from "./gradient";
import { restoreMarkupObjects } from "./connectors";
import { restoreElementGroups } from "./element-group";
import { promoteDiagramLibraryNodes } from "./diagram-snap";
import { applyMermaidNodeLabel, readMermaidNodeLabel, restoreDiagramParts, restoreLiveCanvasMermaid } from "./diagram-nodes";

function restoreMermaidNodes(root: fabric.StaticCanvas | fabric.Canvas) {
  for (const obj of root.getObjects()) {
    if (!(obj as { _mermaidNode?: boolean })._mermaidNode) continue;
    const left = obj.left;
    const top = obj.top;
    if (obj instanceof fabric.Group && typeof obj.triggerLayout === "function") obj.triggerLayout();
    const library = !!(obj as { _elementName?: string; _elementSource?: string })._elementName
      || !!(obj as { _elementSource?: string })._elementSource;
    if (!library) {
      (obj as { _isElementGroup?: boolean })._isElementGroup = false;
    }
    obj.set({
      originX: obj.originX === "center" ? "center" : "left",
      originY: obj.originY === "center" ? "center" : "top",
      left,
      top,
      subTargetCheck: library,
      interactive: false,
    });
    applyMermaidNodeLabel(obj, readMermaidNodeLabel(obj));
    obj.setCoords();
  }
}

function promoteLoadedDiagramNodes(canvas: fabric.StaticCanvas | fabric.Canvas) {
  promoteDiagramLibraryNodes(canvas);
}
import { restoreObjectIdentities } from "./object-identity";
import { hydratePageBackground } from "./design-images";
import { hydrateDesignIconFills } from "./design-icons";
import { applyDesignStylesToCanvas } from "./design-style-sync";
import { documentFromCanvasJson } from "../../design/project";
import { canvasSceneSize, parseFabricJSON } from "../../shared/canvas-json";

export {
  listCanvasAssets,
  parseFabricJSON,
  rewriteLocalAssetUrl,
  sanitizeCanvasJSONString,
  type CanvasAsset,
} from "../../shared/canvas-json";

// Fabric 7 defaults origin to center; keep left/top so existing designs and
// `left`/`top` placement in this editor stay put.
Object.assign(fabric.FabricObject.ownDefaults, { originX: "left", originY: "top" });

fabric.FabricObject.customProperties = [
  ...new Set([...(fabric.FabricObject.customProperties ?? []), ...FABRIC_EXTRA_PROPS]),
];

/** Fabric 6 registers both `Rect` and legacy `rect`. Older seeds still use
 * `image` instead of `src` on Image objects — map that so loadFromJSON can fetch.
 * Dead remote URLs are stripped so Fabric never throws `Error loading <url>`. */

export type LoadFabricOptions = {
  onWarn?: (message: string) => void;
  throwOnError?: boolean;
};

function imageElementSize(obj: fabric.FabricImage): { width: number; height: number; src: string } {
  const el = obj.getElement() as { naturalWidth?: number; naturalHeight?: number; width?: number; height?: number; src?: string } | null;
  const width = Number(el?.naturalWidth || el?.width || 0);
  const height = Number(el?.naturalHeight || el?.height || 0);
  const src =
    (typeof obj.getSrc === "function" ? obj.getSrc() : "") ||
    (typeof el?.src === "string" ? el.src : "");
  return { width, height, src };
}

export function inspectLoadedImages(canvas: fabric.StaticCanvas | fabric.Canvas): string[] {
  const issues: string[] = [];
  for (const obj of canvas.getObjects()) {
    if (obj instanceof fabric.FabricImage) {
      const { width, src } = imageElementSize(obj);
      if (!width) {
        const kind = isBgImage(obj) ? "background image" : "image";
        issues.push(`${kind} decoded empty (0×0)${src ? `: ${src}` : ""}`);
      }
      continue;
    }
    const fill = obj.fill as { source?: CanvasImageSource } | string | undefined;
    if (fill && typeof fill === "object" && fill.source && typeof fill.source === "object" && "naturalWidth" in fill.source) {
      const w = Number((fill.source as HTMLImageElement).naturalWidth || 0);
      if (!w) issues.push(`pattern fill decoded empty on ${String(obj.type)}`);
    }
  }
  return issues;
}

export async function loadFabricJSON(
  canvas: fabric.StaticCanvas | fabric.Canvas,
  raw: string,
  opts?: LoadFabricOptions
): Promise<void> {
  const wasRendering = canvas.renderOnAddRemove;
  canvas.renderOnAddRemove = false;
  try {
    const parsed = parseFabricJSON(raw);
    const scene = canvasSceneSize(parsed);
    await canvas.loadFromJSON(parsed);
    restoreImageCornerRadii(canvas);
    restoreStylePresets(canvas);
    restoreObjectGradients(canvas);
    restoreMarkupObjects(canvas);
    restoreElementGroups(canvas);
    restoreMermaidNodes(canvas);
    restoreDiagramParts(canvas);
    canvas.getObjects().forEach((obj) => {
      if (!(obj as { _layerId?: string })._layerId) {
        (obj as { _layerId?: string })._layerId = crypto.randomUUID();
      }
    });
    if ("getObjects" in canvas) promoteLoadedDiagramNodes(canvas);
    restoreLiveCanvasMermaid(canvas, JSON.stringify(parsed));
    restoreObjectIdentities(canvas);
    restoreLockedBackgrounds(canvas);
    const doc = documentFromCanvasJson(JSON.stringify(parsed));
    if (doc) {
      applyDesignStylesToCanvas(canvas, doc);
      await hydrateDesignIconFills(canvas, doc);
    }
    // Every load path (page switch, undo, template, thumbnail, headless export,
    // and design-tool reload) must restore the page photo to scene dimensions.
    await hydratePageBackground(canvas, scene?.width, scene?.height);
    for (const issue of inspectLoadedImages(canvas)) {
      opts?.onWarn?.(issue);
      console.warn(issue);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    opts?.onWarn?.(`canvas JSON skipped a failed image/object: ${message}`);
    console.warn("Canvas JSON skipped a failed image/object", err);
    if (opts?.throwOnError) throw err;
  } finally {
    canvas.renderOnAddRemove = wasRendering;
  }
}
