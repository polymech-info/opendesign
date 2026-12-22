import { Component, lazy, Suspense, type ComponentChildren, type MutableRef } from "preact/compat";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { Code2, PenLine } from "lucide-preact";
import { htmlTableToMarkdown } from "../lib/html-table-to-markdown";
import {
  assessRichTextEditorSupport,
  richTextUnsupportedMessage,
} from "../lib/assess-rich-text";
import { MonacoTextEditor } from "./monaco-text-editor";

const MDXEditorInternal = lazy(() => import("./mdx-editor-internal"));

type EditorTab = "editor" | "source";

class MDXEditorErrorBoundary extends Component<
  { children: ComponentChildren; onFallback: () => void },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    console.error("[MDXEditor] Parse error caught by boundary:", error);
    this.props.onFallback();
  }

  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

export function MarkdownEditor({
  value,
  onChange,
  placeholder = "Enter markdown…",
  isDarkTheme = false,
  documentKey = "",
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  isDarkTheme?: boolean;
  documentKey?: string;
}) {
  const richTextSupport = useMemo(() => assessRichTextEditorSupport(value), [value]);
  const [activeTab, setActiveTab] = useState<EditorTab>(() => (richTextSupport.supported ? "editor" : "source"));
  const [forceSourceView, setForceSourceView] = useState(false);
  const lastEmittedValue = useRef(value);
  const editorRef = useRef<unknown>(null) as MutableRef<unknown>;
  const monacoTheme = isDarkTheme ? "vs-dark" : "vs";
  const useMdxRichText = richTextSupport.supported && !forceSourceView;
  const editorHint = !useMdxRichText
    ? !richTextSupport.supported
      ? richTextUnsupportedMessage(richTextSupport.reasons)
      : "Rich-text view unavailable for this document. Editing in source mode."
    : "";
  const resolvedTab = useMdxRichText ? activeTab : "source";

  useEffect(() => {
    setForceSourceView(false);
    setActiveTab(assessRichTextEditorSupport(value).supported ? "editor" : "source");
  }, [documentKey]);

  useEffect(() => {
    if (value !== lastEmittedValue.current) {
      lastEmittedValue.current = value;
      if (editorRef.current && resolvedTab === "editor" && useMdxRichText) {
        const api = editorRef.current as { setMarkdown?: (v: string) => void };
        try {
          api.setMarkdown?.(value);
        } catch (error) {
          console.warn("Failed to update MDXEditor:", error);
          setForceSourceView(true);
        }
      }
    }
  }, [value, resolvedTab, useMdxRichText]);

  const emit = useCallback(
    (next: string) => {
      if (next === lastEmittedValue.current) return;
      lastEmittedValue.current = next;
      onChange(next);
    },
    [onChange],
  );

  const handlePasteCapture = useCallback(
    (e: ClipboardEvent) => {
      const html = e.clipboardData?.getData("text/html");
      if (!html) return;
      const md = htmlTableToMarkdown(html);
      if (!md) return;
      e.preventDefault();
      e.stopPropagation();
      const api = editorRef.current as { insertMarkdown?: (v: string) => void } | null;
      if (resolvedTab === "editor" && api?.insertMarkdown) {
        api.insertMarkdown(md);
      } else {
        emit(lastEmittedValue.current ? `${lastEmittedValue.current}\n\n${md}` : md);
      }
    },
    [emit, resolvedTab],
  );

  return (
    <div
      onPasteCapture={handlePasteCapture as never}
      class="flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      <div class="flex shrink-0 items-center gap-1 border-b border-border-dim px-2 py-1.5">
        <div class="inline-flex rounded-md border border-border-mid overflow-hidden">
          <button
            type="button"
            class={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold border-none cursor-pointer ${
              resolvedTab === "editor"
                ? "bg-accent/10 text-fg"
                : "bg-transparent text-fg-muted hover:text-fg"
            }`}
            disabled={!useMdxRichText}
            title={editorHint || "MDX rich-text editor"}
            onClick={() => setActiveTab("editor")}
          >
            <PenLine size={12} />
            Rich text
          </button>
          <button
            type="button"
            class={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold border-none cursor-pointer ${
              resolvedTab === "source"
                ? "bg-accent/10 text-fg"
                : "bg-transparent text-fg-muted hover:text-fg"
            }`}
            title="Monaco source editor"
            onClick={() => setActiveTab("source")}
          >
            <Code2 size={12} />
            Source
          </button>
        </div>
        {editorHint ? (
          <p class="m-0 ml-2 min-w-0 truncate text-[11px] text-fg-muted" title={editorHint}>
            {editorHint}
          </p>
        ) : null}
      </div>

      {resolvedTab === "editor" && useMdxRichText ? (
        <div class="mdx-editor-wrapper min-h-0 flex-1">
          <Suspense fallback={<div class="p-4 text-center text-fg-muted">Loading editor…</div>}>
            <MDXEditorErrorBoundary
              onFallback={() => {
                setForceSourceView(true);
              }}
            >
              <MDXEditorInternal
                key={documentKey}
                value={value}
                onChange={emit}
                placeholder={placeholder}
                isDarkTheme={isDarkTheme}
                editorRef={editorRef}
              />
            </MDXEditorErrorBoundary>
          </Suspense>
        </div>
      ) : (
        <div class="min-h-0 flex-1">
          <MonacoTextEditor
            language="markdown"
            value={value || ""}
            theme={monacoTheme}
            onChange={emit}
          />
        </div>
      )}
    </div>
  );
}
