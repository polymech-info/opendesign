import {
  canvasJsonFromMermaid as canvasJsonFromFlowchart,
  canvasMermaidSettingsFromJson,
  isSequenceMermaid,
  mermaidFromCanvasJson as mermaidFromFlowchartCanvas,
} from "./mermaid";
import {
  canvasJsonFromSequence,
  sequenceFromCanvasJson,
  type SequenceLayout,
} from "./mermaid-sequence";
import type { CanvasSize, MermaidLayout } from "./mermaid";

export function canvasJsonFromMermaidSource(
  source: string,
  size: CanvasSize = { width: 1600, height: 900 },
  layout?: MermaidLayout | SequenceLayout,
): string {
  if (isSequenceMermaid(source)) {
    return canvasJsonFromSequence(source, size, layout as SequenceLayout | undefined);
  }
  return canvasJsonFromFlowchart(source, size, layout as MermaidLayout | undefined);
}

function canvasHasSequenceObjects(canvasJson: string): boolean {
  try {
    const parsed = JSON.parse(canvasJson || "{}") as { objects?: Array<Record<string, unknown>> };
    return (parsed.objects ?? []).some(
      (obj) => obj._seqRole === "participant" || obj._seqRole === "actor" || typeof obj._seqLifeline === "string",
    );
  } catch {
    return false;
  }
}

export function mermaidFromCanvasJson(canvasJson: string): { source: string; warnings: string[]; graph?: unknown } {
  const settings = canvasMermaidSettingsFromJson(canvasJson);
  if (settings?.type === "sequence" || canvasHasSequenceObjects(canvasJson)) {
    const next = sequenceFromCanvasJson(canvasJson);
    return { source: next.source, warnings: [], graph: next.graph };
  }
  return mermaidFromFlowchartCanvas(canvasJson);
}
