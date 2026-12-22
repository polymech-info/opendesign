import { useEffect, useState } from "preact/hooks";
import { CanvasArea } from "./canvas-area";
import { Toolbar } from "./toolbar";
import { LeftSidebar } from "./left-sidebar";
import { RightSidebar } from "./right-sidebar";
import { PagesBar } from "./pages-bar";
import { CanvasContextMenu } from "./canvas-context-menu";
import { MarkdownPane } from "./markdown-pane";
import { acceptFileDrag } from "../lib/file-drop";
import { canvasJsonFromMermaidLayout } from "../lib/mermaid-layout";
import { useEditor } from "../context";
import { bindFencePage, defaultMarkdown, replaceMermaidFence } from "../../design/markdown-doc";
import { isFlowchartMermaid, mermaidFromCanvasJson } from "../../design/mermaid";

export function Editor() {
  const [leftPanelOpen, setLeftPanelOpen] = useState(true);
  const [rightPanelOpen, setRightPanelOpen] = useState(true);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [view, setView] = useState<"canvas" | "document">("canvas");
  const [editingFence, setEditingFence] = useState<number | null>(null);
  const {
    markdown,
    setMarkdown,
    activeDesign,
    activePageId,
    applyCanvasJson,
    getCanvasJSONForPage,
    canvasWidth,
    canvasHeight,
    scheduleSave,
  } = useEditor();

  useEffect(() => {
    const allow = (e: DragEvent) => {
      acceptFileDrag(e);
    };
    const onMenu = (e: Event) => {
      const detail = (e as CustomEvent<{ x: number; y: number }>).detail;
      if (detail) setContextMenu(detail);
    };
    window.addEventListener("dragover", allow);
    window.addEventListener("drop", allow);
    window.addEventListener("opend-context-menu", onMenu);
    return () => {
      window.removeEventListener("dragover", allow);
      window.removeEventListener("drop", allow);
      window.removeEventListener("opend-context-menu", onMenu);
    };
  }, []);

  const openDocument = () => {
    if (!markdown.trim()) setMarkdown(defaultMarkdown(activeDesign?.name || "Untitled Design"));
    setView("document");
  };

  const editFenceOnCanvas = (index: number, source: string) => {
    if (!isFlowchartMermaid(source)) return;
    void (async () => {
      const json = await canvasJsonFromMermaidLayout(source, {
        width: canvasWidth || 1600,
        height: canvasHeight || 900,
      });
      await applyCanvasJson(json);
      scheduleSave();
      if (activePageId) {
        setMarkdown(bindFencePage(markdown || defaultMarkdown(activeDesign?.name || ""), index, activePageId));
      }
      setEditingFence(index);
      setView("canvas");
    })();
  };

  const applyCanvasToDocument = () => {
    if (editingFence == null || !activePageId) {
      setView("document");
      return;
    }
    const json = getCanvasJSONForPage(activePageId);
    const { source } = mermaidFromCanvasJson(json);
    setMarkdown(replaceMermaidFence(markdown, editingFence, source, activePageId));
    setEditingFence(null);
    setView("document");
    scheduleSave();
  };

  return (
    <div id="opend-app" class="flex flex-col h-full w-full">
      <Toolbar
        leftPanelOpen={leftPanelOpen}
        rightPanelOpen={rightPanelOpen}
        onToggleLeftPanel={() => setLeftPanelOpen((open) => !open)}
        onToggleRightPanel={() => setRightPanelOpen((open) => !open)}
        view={view}
        onShowCanvas={() => setView("canvas")}
        onShowDocument={openDocument}
      />
      <div class="flex flex-1 min-h-0">
        <div class={`flex h-full min-h-0 shrink-0 ${leftPanelOpen ? "" : "hidden"}`}>
          <LeftSidebar />
        </div>
        <div class="flex-1 flex flex-col min-w-0 relative">
          <div class={`flex-1 min-h-0 ${view === "document" ? "flex" : "hidden"}`}>
            <MarkdownPane onEditCanvas={editFenceOnCanvas} />
          </div>
          <div class={`flex-1 flex flex-col min-h-0 ${view === "canvas" ? "" : "hidden"}`}>
            {editingFence != null && (
              <div class="flex items-center justify-between gap-3 px-3 py-2 border-b border-border-dim bg-surface-card">
                <span class="text-[12px] text-fg-secondary">Editing diagram {editingFence + 1} on the canvas</span>
                <button
                  type="button"
                  class="px-3 py-1 rounded-md text-[11px] font-semibold border-none bg-accent text-white hover:bg-accent-hover cursor-pointer"
                  onClick={applyCanvasToDocument}
                >
                  Apply to Markdown
                </button>
              </div>
            )}
            <CanvasArea />
            <PagesBar />
          </div>
        </div>
        <div class={`flex h-full min-h-0 shrink-0 ${rightPanelOpen && view === "canvas" ? "" : "hidden"}`}>
          <RightSidebar />
        </div>
      </div>
      {contextMenu && view === "canvas" && <CanvasContextMenu pos={contextMenu} onClose={() => setContextMenu(null)} />}
    </div>
  );
}
