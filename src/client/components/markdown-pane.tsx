import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Copy, Pencil, Plus } from "lucide-preact";
import { useEditor } from "../context";
import {
  defaultMarkdown,
  duplicateMermaidFence,
  insertMermaidFence,
  listMermaidFences,
  replaceMermaidFence,
} from "../../design/markdown-doc";
import { defaultFlowchartSource, isCanvasEditableMermaid } from "../../design/mermaid";
import { canvasJsonFromMermaidSource } from "../../design/mermaid-canvas";
import { renderMermaidSvg } from "../lib/mermaid-render";
import { useAppTheme } from "../lib/theme";
import { MarkdownEditor } from "./markdown-editor";
import { MonacoTextEditor } from "./monaco-text-editor";

function MermaidWidget({
  source,
  index,
  onEditSource,
  onEditCanvas,
  onDuplicate,
  theme,
}: {
  source: string;
  index: number;
  onEditSource: () => void;
  onEditCanvas: () => void;
  onDuplicate: () => void;
  theme: "light" | "dark";
}) {
  const [svg, setSvg] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setError(null);
    void renderMermaidSvg(source)
      .then((next) => {
        if (alive) setSvg(next);
      })
      .catch((err) => {
        if (!alive) return;
        setSvg("");
        setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      alive = false;
    };
  }, [source, theme]);

  return (
    <figure class="my-4 rounded-xl border border-border-dim bg-surface-card overflow-hidden">
      <figcaption class="flex items-center justify-between gap-2 px-3 py-2 border-b border-border-dim">
        <span class="text-[11px] font-semibold text-fg-secondary">Diagram {index + 1}</span>
        <div class="flex items-center gap-1.5">
          <button
            type="button"
            class="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border border-border-mid bg-transparent text-fg-secondary hover:bg-surface-hover hover:text-fg cursor-pointer"
            onClick={onEditSource}
          >
            Source
          </button>
          <button
            type="button"
            class="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border border-border-mid bg-transparent text-fg-secondary hover:bg-surface-hover hover:text-fg cursor-pointer"
            onClick={onDuplicate}
          >
            <Copy size={12} />
            Duplicate
          </button>
          {isCanvasEditableMermaid(source) ? (
            <button
              type="button"
              class="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border-none bg-accent text-white hover:bg-accent-hover cursor-pointer"
              onClick={onEditCanvas}
            >
              <Pencil size={12} />
              Edit
            </button>
          ) : null}
        </div>
      </figcaption>
      <div class="p-3 overflow-auto min-h-[120px]">
        {error ? (
          <pre class="m-0 text-[12px] text-fg-secondary whitespace-pre-wrap">{error}</pre>
        ) : svg ? (
          <div class="opend-mermaid" dangerouslySetInnerHTML={{ __html: svg }} />
        ) : (
          <p class="m-0 text-[12px] text-fg-muted">Rendering diagram…</p>
        )}
      </div>
    </figure>
  );
}

export function MarkdownPane({
  onEditCanvas,
}: {
  onEditCanvas: (index: number, source: string) => void;
}) {
  const { markdown, setMarkdown, activeDesign } = useEditor();
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const value = markdown || defaultMarkdown(activeDesign?.name || "Untitled Design");
  const fences = useMemo(() => listMermaidFences(value), [value]);
  const theme = useAppTheme();
  const isDarkTheme = theme === "dark";
  const mermaidCursor = useRef(0);
  mermaidCursor.current = 0;

  const applyDraft = () => {
    if (editingIndex == null) return;
    setMarkdown(replaceMermaidFence(value, editingIndex, draft, fences[editingIndex]?.pageId));
    setEditingIndex(null);
  };

  const openFenceSource = useCallback((index: number, source: string) => {
    setEditingIndex(index);
    setDraft(source);
  }, []);

  const markdownComponents = useMemo(
    () => ({
      code: ({ className, children }: { className?: string; children?: unknown }) => {
        const lang = /language-(\w+)/.exec(className || "")?.[1];
        const text = String(children).replace(/\n$/, "");
        if (lang === "mermaid" || lang === "mmd") {
          const index = mermaidCursor.current++;
          const fence = fences[index];
          const source = fence?.source ?? text.replace(/^\s*%%\s*opend-page:\s*\S+\s*$/m, "").trim();
          return (
            <MermaidWidget
              source={source}
              index={index}
              theme={theme}
              onEditSource={() => openFenceSource(index, source)}
              onEditCanvas={() => onEditCanvas(index, source)}
              onDuplicate={() => setMarkdown(duplicateMermaidFence(value, index))}
            />
          );
        }
        return <code class={className}>{children}</code>;
      },
      pre: ({ children }: { children?: unknown }) => <>{children}</>,
    }),
    [fences, onEditCanvas, openFenceSource, setMarkdown, theme, value],
  );

  return (
    <div class="relative flex flex-1 min-h-0 min-w-0 bg-surface">
      <div class="w-[min(48%,36rem)] min-w-[280px] max-w-[52%] border-r border-border-dim flex flex-col min-h-0">
        <div class="flex items-center justify-between px-3 py-2 border-b border-border-dim">
          <span class="text-[11px] font-semibold uppercase tracking-wide text-fg-secondary">Markdown</span>
          <button
            type="button"
            class="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border border-border-mid bg-transparent text-fg-secondary hover:bg-surface-hover hover:text-fg cursor-pointer"
            onClick={() => setMarkdown(insertMermaidFence(value, defaultFlowchartSource()))}
          >
            <Plus size={12} />
            Diagram
          </button>
        </div>
        <MarkdownEditor
          value={value}
          onChange={setMarkdown}
          isDarkTheme={isDarkTheme}
          documentKey={activeDesign?.id || "markdown"}
        />
      </div>
      <div class="flex-1 min-w-0 overflow-auto">
        <div class="max-w-[72ch] mx-auto px-6 py-6 opend-md">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
            {value}
          </ReactMarkdown>
        </div>
      </div>
      {editingIndex != null && (
        <div class="absolute inset-0 z-40 bg-black/30 flex items-center justify-center p-6">
          <div class="w-full max-w-2xl h-[min(80vh,36rem)] rounded-xl bg-surface-card border border-border-dim shadow-lg flex flex-col">
            <div class="px-4 py-3 border-b border-border-dim text-[13px] font-semibold text-fg">
              Edit diagram source
            </div>
            <div class="flex-1 min-h-0">
              <MonacoTextEditor
                language="markdown"
                value={draft}
                theme={isDarkTheme ? "vs-dark" : "vs"}
                onChange={setDraft}
              />
            </div>
            <div class="flex justify-end gap-2 px-4 py-3 border-t border-border-dim">
              <button
                type="button"
                class="px-3 py-1.5 rounded-md text-[12px] font-semibold border border-border-mid bg-transparent text-fg-secondary cursor-pointer"
                onClick={() => setEditingIndex(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                class="px-3 py-1.5 rounded-md text-[12px] font-semibold border-none bg-accent text-white cursor-pointer"
                onClick={applyDraft}
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function canvasFromMermaidSource(source: string, width: number, height: number): string {
  return canvasJsonFromMermaidSource(source, { width, height });
}
