import { useEffect, useState } from "preact/hooks";
import { ArrowLeftRight } from "lucide-preact";
import {
  CANVAS_SIZE_MAX,
  CANVAS_SIZE_MIN,
  CANVAS_SIZES,
  canvasOrientation,
  normalizeCanvasSize,
  orientedCanvasSize,
  type CanvasOrientation,
} from "../lib/canvas-size";
import { type MeasureUnit } from "../lib/canvas-rulers";
import { DesignLengthInput } from "./design-length-input";

const inputClass =
  "w-full min-w-0 bg-surface-card border border-border-mid rounded-md text-xs text-fg-secondary px-2 py-1.5 outline-none focus:border-accent font-mono";

export function CanvasOrientationField({
  width,
  height,
  onSelect,
}: {
  width: number;
  height: number;
  onSelect: (width: number, height: number) => void;
}) {
  const current = canvasOrientation(width, height);
  const setOrientation = (next: Exclude<CanvasOrientation, "square">) => {
    if (current === next) return;
    const size = orientedCanvasSize(width, height, next);
    onSelect(size.width, size.height);
  };
  return (
    <div>
      <label class="text-[11px] text-fg-muted mb-1 block">Orientation</label>
      <div class="flex gap-1">
        {(["portrait", "landscape"] as const).map((id) => (
          <button
            key={id}
            type="button"
            disabled={current === "square"}
            class={`flex-1 py-1.5 rounded-md border text-[11px] capitalize cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              current === id
                ? "border-accent bg-accent/10 text-fg"
                : "border-border-dim bg-surface-card text-fg-muted hover:border-accent"
            }`}
            onClick={() => setOrientation(id)}
          >
            {id}
          </button>
        ))}
      </div>
    </div>
  );
}

const sizeFieldClass =
  "w-full min-w-0 bg-surface-card border border-border-mid rounded-md text-xs text-fg-secondary px-2 py-1.5 outline-none focus:border-accent font-mono tabular-nums";

/** Percent is relative to the canvas, so the canvas itself stays in pixels. */
function canvasSizeUnit(unit: MeasureUnit): Exclude<MeasureUnit, "%"> {
  return unit === "%" ? "px" : unit;
}

export function CanvasSizeFields({
  width,
  height,
  unit,
  onSelect,
}: {
  width: number;
  height: number;
  unit: MeasureUnit;
  onSelect: (width: number, height: number) => void;
}) {
  const displayUnit = canvasSizeUnit(unit);
  const apply = (nextWidth: number, nextHeight: number) => {
    const size = normalizeCanvasSize(nextWidth, nextHeight);
    if (!size || (size.width === width && size.height === height)) return;
    onSelect(size.width, size.height);
  };
  const axisTitle = (axis: "width" | "height") =>
    unit === "%"
      ? `Canvas ${axis} in pixels. Percent applies to positions on the canvas.`
      : `Canvas ${axis}. ${CANVAS_SIZE_MIN}–${CANVAS_SIZE_MAX} px.`;
  return (
    <div>
      <label class="text-[11px] text-fg-muted mb-1 block">
        Size{displayUnit === "px" ? "" : ` (${displayUnit})`}
      </label>
      <div class="flex items-center gap-1.5">
        <div class="flex-1 min-w-0">
          <DesignLengthInput
            label="W"
            value={width}
            unit={displayUnit}
            span={width}
            className={sizeFieldClass}
            title={axisTitle("width")}
            normalize={(px) => normalizeCanvasSize(px, height)?.width ?? null}
            onCommit={(px) => apply(px, height)}
          />
        </div>
        <button
          type="button"
          class="p-1.5 rounded-md text-fg-muted bg-transparent border border-transparent cursor-pointer hover:bg-surface-hover hover:text-fg shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
          title="Swap width and height"
          disabled={width === height}
          onClick={() => apply(height, width)}
        >
          <ArrowLeftRight size={13} />
        </button>
        <div class="flex-1 min-w-0">
          <DesignLengthInput
            label="H"
            value={height}
            unit={displayUnit}
            span={height}
            className={sizeFieldClass}
            title={axisTitle("height")}
            normalize={(px) => normalizeCanvasSize(width, px)?.height ?? null}
            onCommit={(px) => apply(width, px)}
          />
        </div>
      </div>
    </div>
  );
}

function CustomSizeFields({
  width,
  height,
  onSelect,
  applyLabel = "Apply",
}: {
  width?: number;
  height?: number;
  onSelect: (width: number, height: number) => void;
  applyLabel?: string;
}) {
  const [w, setW] = useState(width != null ? String(width) : "1920");
  const [h, setH] = useState(height != null ? String(height) : "1080");

  useEffect(() => {
    if (width != null) setW(String(width));
    if (height != null) setH(String(height));
  }, [width, height]);

  const parsed = normalizeCanvasSize(Number(w), Number(h));
  const unchanged = parsed != null && parsed.width === width && parsed.height === height;

  const apply = () => {
    if (!parsed || unchanged) return;
    onSelect(parsed.width, parsed.height);
  };

  const swap = () => {
    const next = normalizeCanvasSize(Number(h), Number(w));
    if (!next) return;
    setW(String(next.width));
    setH(String(next.height));
    onSelect(next.width, next.height);
  };

  return (
    <div class="flex flex-col gap-2">
      <div class="flex items-center gap-1.5">
        <label class="flex-1 min-w-0">
          <span class="block text-[10px] uppercase tracking-wide text-fg-muted mb-1">W</span>
          <input
            type="number"
            min={CANVAS_SIZE_MIN}
            max={CANVAS_SIZE_MAX}
            class={inputClass}
            value={w}
            onInput={(e) => setW((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") apply();
            }}
          />
        </label>
        <button
          type="button"
          class="mt-4 p-1.5 rounded-md text-fg-muted bg-transparent border border-transparent cursor-pointer hover:bg-surface-hover hover:text-fg"
          title="Swap width and height"
          onClick={swap}
        >
          <ArrowLeftRight size={13} />
        </button>
        <label class="flex-1 min-w-0">
          <span class="block text-[10px] uppercase tracking-wide text-fg-muted mb-1">H</span>
          <input
            type="number"
            min={CANVAS_SIZE_MIN}
            max={CANVAS_SIZE_MAX}
            class={inputClass}
            value={h}
            onInput={(e) => setH((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") apply();
            }}
          />
        </label>
      </div>
      <button
        type="button"
        class="w-full px-2 py-1.5 rounded-md text-[11px] font-semibold border-none cursor-pointer bg-surface-muted text-fg-secondary hover:bg-surface-hover disabled:opacity-40 disabled:cursor-not-allowed"
        disabled={!parsed || unchanged}
        onClick={apply}
      >
        {applyLabel}
      </button>
    </div>
  );
}

function PresetList({
  width,
  height,
  onSelect,
}: {
  width?: number;
  height?: number;
  onSelect: (width: number, height: number) => void;
}) {
  return (
    <div>
      {CANVAS_SIZES.map((s) => {
        const active = s.width === width && s.height === height;
        return (
          <button
            key={s.label}
            type="button"
            class={`w-full text-left px-3 py-1.5 text-xs cursor-pointer border-none transition-colors ${
              active ? "bg-accent/20 text-accent" : "text-fg-secondary bg-transparent hover:bg-surface-hover"
            }`}
            onClick={() => onSelect(s.width, s.height)}
          >
            <span class="font-medium">{s.label}</span>
            <span class="text-fg-muted ml-2">
              {s.width} × {s.height}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function CanvasSizeMenu({
  width,
  height,
  onSelect,
  customLabel = "Apply size",
}: {
  width?: number;
  height?: number;
  onSelect: (width: number, height: number) => void;
  customLabel?: string;
}) {
  return (
    <div class="min-w-[240px] py-1">
      {width != null && height != null && (
        <div class="px-3 pt-2 pb-1">
          <CanvasOrientationField width={width} height={height} onSelect={onSelect} />
        </div>
      )}
      <p class="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-fg-muted">
        Presets
      </p>
      <PresetList width={width} height={height} onSelect={onSelect} />
      <div class="mx-3 my-2 border-t border-border-dim" />
      <div class="px-3 pb-2">
        <p class="text-[10px] font-semibold uppercase tracking-wide text-fg-muted mb-2">Custom</p>
        <CustomSizeFields width={width} height={height} onSelect={onSelect} applyLabel={customLabel} />
      </div>
    </div>
  );
}

export function CanvasSizePanel({
  width,
  height,
  onSelect,
}: {
  width: number;
  height: number;
  onSelect: (width: number, height: number) => void;
}) {
  return (
    <div class="flex flex-col gap-3">
      <CanvasOrientationField width={width} height={height} onSelect={onSelect} />
      <CustomSizeFields width={width} height={height} onSelect={onSelect} applyLabel="Resize canvas" />
      <div>
        <p class="text-[10px] font-semibold uppercase tracking-wide text-fg-muted mb-1">Presets</p>
        <div class="max-h-48 overflow-y-auto -mx-1 rounded-md border border-border-dim">
          <PresetList width={width} height={height} onSelect={onSelect} />
        </div>
      </div>
    </div>
  );
}
