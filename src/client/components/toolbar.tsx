import { useRef, useState } from "preact/hooks";
import {
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  Maximize,
  Download,
  FileJson,
  FileText,
  Copy,
  ClipboardCopy,
  Camera,
  Save,
  ChevronDown,
  Home,
  Group as GroupIcon,
  Ungroup as UngroupIcon,
  Library,
  PanelLeft,
  PanelRight,
  BringToFront,
  SendToBack,
  Package,
  Upload,
} from "lucide-preact";
import { designPackFilename, packToZip, parsePackBytes } from "../../design/design-pack";
import { useEditor, CANVAS_SIZES } from "../context";
import { isElementGroup } from "../lib/element-group";
import { selectedCanvasObjects } from "../lib/object-style";
import { stackTargetsFromSelection } from "../lib/layer-stack";
import { saveAppScreenshot } from "../lib/capture-app";
import { features } from "../mode";
import { ThemeToggle } from "./theme-toggle";
import { editorHref } from "../lib/editor-path";
import { useRoutePanel } from "../hooks/use-app-navigate";
import { githubMarkdown } from "../../design/markdown-doc";
import { designIsMermaidSurface } from "../lib/mermaid-surface";

function panelBtnClass(open: boolean) {
  return `p-1.5 rounded-md border-none cursor-pointer transition-all ${
    open
      ? "text-fg bg-surface-muted hover:bg-surface-hover"
      : "text-fg-muted bg-transparent hover:bg-surface-hover hover:text-fg"
  }`;
}

export function Toolbar({
  leftPanelOpen,
  rightPanelOpen,
  onToggleLeftPanel,
  onToggleRightPanel,
  view,
  onShowCanvas,
  onShowDocument,
}: {
  leftPanelOpen: boolean;
  rightPanelOpen: boolean;
  onToggleLeftPanel: () => void;
  onToggleRightPanel: () => void;
  view: "canvas" | "document";
  onShowCanvas: () => void;
  onShowDocument: () => void;
}) {
  const {
    canvasWidth,
    canvasHeight,
    setCanvasSize,
    undo,
    redo,
    canUndo,
    canRedo,
    zoom,
    fitScale,
    zoomToFit,
    zoomIn,
    zoomOut,
    exportPNG,
    exportPDF,
    copyDesignToClipboard,
    flashNotice,
    getCanvasJSONForPage,
    pages,
    saveDesign,
    duplicateDesign,
    exportDesignPack,
    importDesignPack,
    saving,
    diskNotice,
    activeVersionRev,
    activeDesign,
    markdown,
    renameDesign,
    navigate,
    canvas,
    activePageId,
    selectedObject,
    selectionEpoch,
    groupSelected,
    ungroupSelected,
    saveSelectionAsElement,
    bringSelectionToFront,
    sendSelectionToBack,
  } = useEditor();
  const panel = useRoutePanel();
  void selectionEpoch;

  const selectedCount = selectedCanvasObjects(canvas, selectedObject).length;
  const activeIsGroup = isElementGroup(canvas?.getActiveObject() ?? null);
  const canGroup = selectedCount >= 2;
  const canUngroup = activeIsGroup;
  const canSaveElement = selectedCount >= 1 || activeIsGroup || !!selectedObject;
  const canRestack = !!stackTargetsFromSelection(canvas, selectedObject);

  const [showSizeDropdown, setShowSizeDropdown] = useState(false);
  const [showExportDropdown, setShowExportDropdown] = useState(false);
  const [exportMenuPos, setExportMenuPos] = useState<{ top: number; right: number } | null>(null);
  const exportBtnRef = useRef<HTMLButtonElement>(null);
  const [editingName, setEditingName] = useState(false);
  const [nameValue, setNameValue] = useState("");
  const [capturingApp, setCapturingApp] = useState(false);
  const [packing, setPacking] = useState(false);
  const packFileRef = useRef<HTMLInputElement>(null);

  const currentSize = CANVAS_SIZES.find(
    (s) => s.width === canvasWidth && s.height === canvasHeight
  );
  const sizeLabel = currentSize ? currentSize.label : `${canvasWidth} x ${canvasHeight}`;
  const mermaidMode = designIsMermaidSurface({
    canvas,
    canvasJson: pages.find((page) => page.id === activePageId)?.canvas_json ?? pages[0]?.canvas_json,
    markdown,
  });
  const zoomPct = Math.round((zoom / (fitScale || 1)) * 100);
  const viewW = Math.max(1, Math.round(canvasWidth * zoom));
  const viewH = Math.max(1, Math.round(canvasHeight * zoom));

  const startRename = () => {
    if (!activeDesign) return;
    setNameValue(activeDesign.name);
    setEditingName(true);
  };

  const finishRename = () => {
    if (activeDesign && nameValue.trim()) {
      renameDesign(activeDesign.id, nameValue.trim());
    }
    setEditingName(false);
  };

  const exportJSON = () => {
    const parse = (raw: string) => {
      try {
        return JSON.parse(raw);
      } catch {
        return {};
      }
    };
    const payload = {
      name: activeDesign?.name ?? "untitled",
      width: canvasWidth,
      height: canvasHeight,
      pages: pages.map((p) => {
        const live = getCanvasJSONForPage(p.id);
        const raw = live && live !== "{}" ? live : p.canvas_json || "{}";
        return {
          id: p.id,
          title: p.title,
          sort_order: p.sort_order,
          canvas_json: parse(raw),
        };
      }),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    const slug = (activeDesign?.name ?? "design")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "design";
    link.download = `${slug}.json`;
    link.href = URL.createObjectURL(blob);
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const exportMarkdown = () => {
    const body = githubMarkdown({
      name: activeDesign?.name ?? "Untitled Design",
      markdown,
      pages: pages.map((p) => {
        const live = getCanvasJSONForPage(p.id);
        return { id: p.id, canvas_json: live && live !== "{}" ? live : p.canvas_json };
      }),
    });
    const blob = new Blob([body], { type: "text/markdown" });
    const link = document.createElement("a");
    const slug = (activeDesign?.name ?? "design")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "design";
    link.download = `${slug}.md`;
    link.href = URL.createObjectURL(blob);
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const exportPack = async () => {
    if (!activeDesign || packing) return;
    setPacking(true);
    try {
      await saveDesign({ snapshot: false });
      const pack = await exportDesignPack([activeDesign.id]);
      const blob = new Blob([packToZip(pack)], { type: "application/zip" });
      const href = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.download = designPackFilename(pack.designs.map((design) => design.name));
      link.href = href;
      link.click();
      URL.revokeObjectURL(href);
      const missing = pack.missing.length ? ` Missing: ${pack.missing.join(", ")}` : "";
      flashNotice(
        `Pack: ${pack.designs.length} design, ${pack.assets.length} image${pack.assets.length === 1 ? "" : "s"}.${missing}`
      );
    } catch (err) {
      flashNotice(err instanceof Error ? err.message : "Pack export failed");
    } finally {
      setPacking(false);
    }
  };

  const importPackFiles = async (list: FileList | null) => {
    if (!list?.length || packing) return;
    setPacking(true);
    try {
      let imported = 0;
      let written = 0;
      const missing: string[] = [];
      let firstId: string | undefined;
      for (const file of list) {
        const result = await importDesignPack(parsePackBytes(new Uint8Array(await file.arrayBuffer())));
        imported += result.designs.length;
        written += result.written;
        missing.push(...result.missing);
        firstId ??= result.designs[0]?.id;
      }
      const miss = missing.length ? ` Missing: ${missing.join(", ")}` : "";
      flashNotice(
        `Imported ${imported} design${imported === 1 ? "" : "s"}, ${written} image${written === 1 ? "" : "s"}.${miss}`
      );
      if (firstId) navigate(editorHref(firstId, panel ?? "templates"));
    } catch (err) {
      flashNotice(err instanceof Error ? err.message : "Pack import failed");
    } finally {
      setPacking(false);
      if (packFileRef.current) packFileRef.current.value = "";
    }
  };

  return (
    <div class="flex items-center justify-between gap-3 px-3 py-1.5 bg-surface-card border-b border-border-dim shrink-0 overflow-x-auto">
      {/* Left: Home + Design name + Canvas size */}
      <div class="flex items-center gap-3 shrink-0">
        <button
          class="p-1.5 rounded-md text-fg-muted bg-transparent border-none cursor-pointer transition-all hover:bg-surface-hover hover:text-fg"
          onClick={() => navigate("/")}
          title="Back to designs"
        >
          <Home size={16} />
        </button>
        <button
          class={panelBtnClass(leftPanelOpen)}
          onClick={onToggleLeftPanel}
          title={leftPanelOpen ? "Hide left panel" : "Show left panel"}
        >
          <PanelLeft size={16} />
        </button>
        {activeDesign && (
          editingName ? (
            <input
              class="bg-surface-muted border border-accent rounded px-2 py-0.5 text-xs text-fg outline-none w-40"
              value={nameValue}
              onInput={(e) => setNameValue((e.target as HTMLInputElement).value)}
              onBlur={finishRename}
              onKeyDown={(e) => {
                if (e.key === "Enter") finishRename();
                if (e.key === "Escape") setEditingName(false);
              }}
              autoFocus
            />
          ) : (
            <span
              class="text-xs font-semibold text-fg-secondary cursor-pointer hover:text-fg transition-colors whitespace-nowrap max-w-[12rem] truncate"
              onDblClick={startRename}
              title={activeDesign.name}
            >
              {activeDesign.name}
            </span>
          )
        )}
        <div class="inline-flex shrink-0 rounded-md border border-border-mid">
          <button
            type="button"
            class={`px-2.5 py-1 text-[11px] font-semibold border-none cursor-pointer whitespace-nowrap rounded-l-md ${
              view === "canvas" ? "bg-accent text-white" : "bg-transparent text-fg-secondary hover:bg-surface-hover"
            }`}
            onClick={onShowCanvas}
          >
            Canvas
          </button>
          <button
            type="button"
            class={`px-2.5 py-1 text-[11px] font-semibold border-none cursor-pointer whitespace-nowrap rounded-r-md ${
              view === "document" ? "bg-accent text-white" : "bg-transparent text-fg-secondary hover:bg-surface-hover"
            }`}
            onClick={onShowDocument}
          >
            Document
          </button>
        </div>
        {activeVersionRev != null ? (
          <span class="text-[11px] font-medium text-accent bg-accent/10 rounded-md px-2 py-0.5">
            Version #{activeVersionRev}
          </span>
        ) : diskNotice ? (
          <span class="text-[11px] font-medium text-accent bg-accent/10 rounded-md px-2 py-0.5">
            {diskNotice}
          </span>
        ) : null}

        {!mermaidMode && (
        <div class="relative shrink-0">
          <button
            class="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium text-fg-muted bg-surface-muted border border-border-mid cursor-pointer hover:text-fg hover:border-border-mid transition-all whitespace-nowrap"
            onClick={() => setShowSizeDropdown(!showSizeDropdown)}
          >
            {sizeLabel}
            <ChevronDown size={12} />
          </button>
          {showSizeDropdown && (
            <>
              <div class="fixed inset-0 z-10" onClick={() => setShowSizeDropdown(false)} />
              <div class="absolute top-full left-0 mt-1 bg-surface-card border border-border-mid rounded-lg shadow-xl z-20 min-w-[200px] py-1">
                {CANVAS_SIZES.map((s) => (
                  <button
                    key={s.label}
                    class={`w-full text-left px-3 py-1.5 text-xs cursor-pointer border-none transition-colors ${
                      s.width === canvasWidth && s.height === canvasHeight
                        ? "bg-accent/20 text-accent"
                        : "text-fg-secondary bg-transparent hover:bg-surface-hover"
                    }`}
                    onClick={() => {
                      setCanvasSize(s.width, s.height);
                      setShowSizeDropdown(false);
                    }}
                  >
                    <span class="font-medium">{s.label}</span>
                    <span class="text-fg-muted ml-2">
                      {s.width} x {s.height}
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
        )}
      </div>

      {/* Center: Undo / Redo / Group */}
      <div class="flex items-center gap-1 shrink-0">
        <button
          class="p-1.5 rounded-md text-fg-muted bg-transparent border-none cursor-pointer transition-all hover:bg-surface-hover hover:text-fg disabled:opacity-30 disabled:cursor-not-allowed"
          onClick={undo}
          disabled={!canUndo}
          title="Undo (Cmd+Z)"
        >
          <Undo2 size={16} />
        </button>
        <button
          class="p-1.5 rounded-md text-fg-muted bg-transparent border-none cursor-pointer transition-all hover:bg-surface-hover hover:text-fg disabled:opacity-30 disabled:cursor-not-allowed"
          onClick={redo}
          disabled={!canRedo}
          title="Redo (Cmd+Shift+Z)"
        >
          <Redo2 size={16} />
        </button>
        <div class="w-px h-5 bg-border-mid mx-1" />
        <button
          class="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border border-border-mid cursor-pointer transition-all bg-transparent text-fg-secondary hover:bg-surface-hover hover:text-fg disabled:opacity-30 disabled:cursor-not-allowed"
          onClick={sendSelectionToBack}
          disabled={!canRestack}
          title="Send selected to back (Ctrl+[)"
        >
          <SendToBack size={13} />
          Back
        </button>
        <button
          class="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border border-border-mid cursor-pointer transition-all bg-transparent text-fg-secondary hover:bg-surface-hover hover:text-fg disabled:opacity-30 disabled:cursor-not-allowed"
          onClick={bringSelectionToFront}
          disabled={!canRestack}
          title="Bring selected to front (Ctrl+])"
        >
          <BringToFront size={13} />
          Front
        </button>
        <div class="w-px h-5 bg-border-mid mx-1" />
        <button
          class="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border border-border-mid cursor-pointer transition-all bg-transparent text-fg-secondary hover:bg-surface-hover hover:text-fg disabled:opacity-30 disabled:cursor-not-allowed"
          onClick={groupSelected}
          disabled={!canGroup}
          title="Group selected (Ctrl+G)"
        >
          <GroupIcon size={13} />
          Group
        </button>
        <button
          class="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border border-border-mid cursor-pointer transition-all bg-transparent text-fg-secondary hover:bg-surface-hover hover:text-fg disabled:opacity-30 disabled:cursor-not-allowed"
          onClick={ungroupSelected}
          disabled={!canUngroup}
          title="Ungroup (Ctrl+Shift+G)"
        >
          <UngroupIcon size={13} />
          Ungroup
        </button>
        <button
          class="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border border-border-mid cursor-pointer transition-all bg-transparent text-fg-secondary hover:bg-surface-hover hover:text-fg disabled:opacity-30 disabled:cursor-not-allowed"
          onClick={() => void saveSelectionAsElement()}
          disabled={!canSaveElement}
          title="Save to Elements library"
        >
          <Library size={13} />
          As Element
        </button>
      </div>

      {/* Right: Zoom + Export + Save */}
      <div class="flex items-center gap-1.5 shrink-0">
        {view === "canvas" && (
          <>
            <button
              class="p-1.5 rounded-md text-fg-muted bg-transparent border-none cursor-pointer transition-all hover:bg-surface-hover hover:text-fg"
              onClick={zoomOut}
              title="Zoom out"
            >
              <ZoomOut size={15} />
            </button>
            <span
              class="text-[11px] text-fg-muted font-mono text-center whitespace-nowrap min-w-10 px-0.5"
              title={mermaidMode ? `Diagram at ${zoomPct}%` : `Artboard ${canvasWidth} × ${canvasHeight} at ${zoomPct}%`}
            >
              {mermaidMode ? `${zoomPct}%` : `${zoomPct}% (${viewW} × ${viewH})`}
            </span>
            <button
              class="p-1.5 rounded-md text-fg-muted bg-transparent border-none cursor-pointer transition-all hover:bg-surface-hover hover:text-fg"
              onClick={zoomIn}
              title="Zoom in"
            >
              <ZoomIn size={15} />
            </button>
            <button
              class="p-1.5 rounded-md text-fg-muted bg-transparent border-none cursor-pointer transition-all hover:bg-surface-hover hover:text-fg"
              onClick={zoomToFit}
              title="Fit to screen"
            >
              <Maximize size={15} />
            </button>

            <div class="w-px h-5 bg-border-mid mx-1" />
          </>
        )}

        <button
          class="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-[11px] font-semibold border border-border-mid cursor-pointer transition-all bg-transparent text-fg-secondary hover:bg-surface-hover hover:text-fg disabled:opacity-50 disabled:cursor-not-allowed"
          onClick={async () => {
            if (!activeDesign) return;
            const id = await duplicateDesign(activeDesign.id);
            if (id) navigate(editorHref(id, panel ?? "templates"));
          }}
          disabled={saving || !activeDesign}
          title="Duplicate this design"
        >
          <Copy size={13} />
          Duplicate
        </button>
        <div class="relative">
          <button
            ref={exportBtnRef}
            class="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold border border-border-mid cursor-pointer transition-all bg-transparent text-fg-secondary hover:bg-surface-hover hover:text-fg"
            onClick={() => {
              const rect = exportBtnRef.current?.getBoundingClientRect();
              if (rect) {
                setExportMenuPos({
                  top: rect.bottom + 4,
                  right: Math.max(8, window.innerWidth - rect.right),
                });
              }
              setShowExportDropdown(!showExportDropdown);
            }}
            title="Export, copy, pack, and import"
          >
            <Download size={13} />
            Export
            <ChevronDown size={12} />
          </button>
          {showExportDropdown && exportMenuPos && (
            <>
              <div class="fixed inset-0 z-10" onClick={() => setShowExportDropdown(false)} />
              <div
                class="fixed bg-surface-card border border-border-mid rounded-lg shadow-xl z-20 w-[220px] py-1"
                style={{ top: `${exportMenuPos.top}px`, right: `${exportMenuPos.right}px` }}
              >
                <button
                  class="w-full text-left px-3 py-1.5 text-xs cursor-pointer border-none bg-transparent text-fg-secondary hover:bg-surface-hover disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-2"
                  disabled={!activeDesign}
                  title="Copy design to clipboard"
                  onClick={async () => {
                    setShowExportDropdown(false);
                    const ok = await copyDesignToClipboard();
                    flashNotice(ok ? "Copied to clipboard" : "Could not copy to clipboard");
                  }}
                >
                  <ClipboardCopy size={13} />
                  Copy
                </button>
                <button
                  class="w-full text-left px-3 py-1.5 text-xs cursor-pointer border-none bg-transparent text-fg-secondary hover:bg-surface-hover inline-flex items-center gap-2"
                  title={features.projectExport ? "Export as PNG. Shift-click saves to .OpenDesign/designs/title_n.png" : "Export as PNG"}
                  onClick={(e) => {
                    setShowExportDropdown(false);
                    const name = activeDesign?.name;
                    if (features.projectExport && e.shiftKey) {
                      e.preventDefault();
                      void exportPNG({ toProject: true, name }).then((written) => {
                        if (written?.relative) flashNotice(written.relative);
                      });
                      return;
                    }
                    void exportPNG({ name });
                  }}
                >
                  <Download size={13} />
                  PNG
                </button>
                <button
                  class="w-full text-left px-3 py-1.5 text-xs cursor-pointer border-none bg-transparent text-fg-secondary hover:bg-surface-hover inline-flex items-center gap-2"
                  title={features.projectExport ? "Export as PDF. Shift-click saves to .OpenDesign/designs/title_n.pdf" : "Export as PDF"}
                  onClick={(e) => {
                    setShowExportDropdown(false);
                    const name = activeDesign?.name;
                    if (features.projectExport && e.shiftKey) {
                      e.preventDefault();
                      void exportPDF({ toProject: true, name }).then((written) => {
                        if (written?.relative) flashNotice(written.relative);
                      });
                      return;
                    }
                    void exportPDF({ name });
                  }}
                >
                  <FileText size={13} />
                  PDF
                </button>
                <button
                  class="w-full text-left px-3 py-1.5 text-xs cursor-pointer border-none bg-transparent text-fg-secondary hover:bg-surface-hover inline-flex items-center gap-2"
                  title="Download GitHub Markdown with Mermaid diagrams"
                  onClick={() => {
                    setShowExportDropdown(false);
                    exportMarkdown();
                  }}
                >
                  <FileText size={13} />
                  Markdown
                </button>
                <button
                  class="w-full text-left px-3 py-1.5 text-xs cursor-pointer border-none bg-transparent text-fg-secondary hover:bg-surface-hover inline-flex items-center gap-2"
                  title="Export canvas JSON only (no images)"
                  onClick={() => {
                    setShowExportDropdown(false);
                    exportJSON();
                  }}
                >
                  <FileJson size={13} />
                  JSON
                </button>
                <div class="my-1 border-t border-border-dim" />
                <button
                  class="w-full text-left px-3 py-1.5 text-xs cursor-pointer border-none bg-transparent text-fg-secondary hover:bg-surface-hover disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-2"
                  disabled={packing || !activeDesign}
                  title="Export this design and its images as a zip"
                  onClick={() => {
                    setShowExportDropdown(false);
                    void exportPack();
                  }}
                >
                  <Package size={13} />
                  {packing ? "Pack..." : "Pack"}
                </button>
                <button
                  class="w-full text-left px-3 py-1.5 text-xs cursor-pointer border-none bg-transparent text-fg-secondary hover:bg-surface-hover disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-2"
                  disabled={packing}
                  title="Import a design pack (designs + images)"
                  onClick={() => {
                    setShowExportDropdown(false);
                    packFileRef.current?.click();
                  }}
                >
                  <Upload size={13} />
                  Import
                </button>
                {features.appShot && (
                  <button
                    class="w-full text-left px-3 py-1.5 text-xs cursor-pointer border-none bg-transparent text-fg-secondary hover:bg-surface-hover disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-2"
                    disabled={capturingApp}
                    title="Capture the visible Chrome tab via tanit chat → docs/assets/screenshot_n.png"
                    onClick={() => {
                      setShowExportDropdown(false);
                      setCapturingApp(true);
                      void saveAppScreenshot()
                        .then((written) => flashNotice(written.relative))
                        .catch((e) => flashNotice(e instanceof Error ? e.message : "Could not save screenshot"))
                        .finally(() => setCapturingApp(false));
                    }}
                  >
                    <Camera size={13} />
                    {capturingApp ? "Capturing..." : "Shot"}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
        <input
          ref={packFileRef}
          type="file"
          accept=".zip,.odpack.zip,.json,.odpack.json,application/zip,application/json"
          multiple
          class="hidden"
          onChange={(e) => void importPackFiles((e.target as HTMLInputElement).files)}
        />
        <button
          class="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-md text-[11px] font-semibold border-none cursor-pointer transition-all bg-accent text-white hover:bg-accent-hover disabled:opacity-50"
          onClick={() => void saveDesign()}
          disabled={saving || !activeDesign}
          title="Save (Ctrl+S)"
        >
          {saving ? <span class="spinner !border-white/30 !border-t-white" /> : <Save size={13} />}
          {saving ? "Saving..." : "Save"}
        </button>
        <ThemeToggle />
        <button
          class={panelBtnClass(rightPanelOpen)}
          onClick={onToggleRightPanel}
          title={rightPanelOpen ? "Hide right panel" : "Show right panel"}
        >
          <PanelRight size={16} />
        </button>
      </div>
    </div>
  );
}
