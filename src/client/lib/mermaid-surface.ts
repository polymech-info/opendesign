import type * as fabric from "fabric";
import { canvasMermaidSettingsFromJson } from "../../design/mermaid";
import { listMermaidFences } from "../../design/markdown-doc";
import { canvasIsMermaidMode } from "./diagram-nodes";

export function designIsMermaidSurface(opts: {
  canvas?: fabric.Canvas | null;
  canvasJson?: string | null;
  markdown?: string | null;
}): boolean {
  if (canvasIsMermaidMode(opts.canvas)) return true;
  if (opts.canvasJson && canvasMermaidSettingsFromJson(opts.canvasJson)) return true;
  if (opts.markdown && listMermaidFences(opts.markdown).length > 0) return true;
  return false;
}
