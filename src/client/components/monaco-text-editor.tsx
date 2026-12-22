import { useEffect, useRef } from "preact/hooks";
import type { editor } from "monaco-editor";
import { monaco } from "../lib/monaco-setup";

const MARKDOWN_OPTIONS: editor.IStandaloneEditorConstructionOptions = {
  wordWrap: "on",
  minimap: { enabled: false },
  scrollBeyondLastLine: false,
  lineNumbers: "on",
  fontSize: 13,
  fontFamily: "'JetBrains Mono', 'Fira Code', 'Cascadia Code', Consolas, 'Courier New', monospace",
  padding: { top: 8, bottom: 8 },
  automaticLayout: true,
  tabSize: 2,
  insertSpaces: true,
  folding: true,
  renderLineHighlight: "all",
  smoothScrolling: true,
  bracketPairColorization: { enabled: true },
  renderWhitespace: "none",
};

export function MonacoTextEditor({
  value,
  onChange,
  language = "markdown",
  theme = "vs",
  options,
}: {
  value: string;
  onChange: (value: string) => void;
  language?: string;
  theme?: string;
  options?: editor.IStandaloneEditorConstructionOptions;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const onChangeRef = useRef(onChange);
  const applyingRef = useRef(false);
  const themeRef = useRef(theme);
  onChangeRef.current = onChange;
  themeRef.current = theme;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const instance = monaco.editor.create(host, {
      value,
      language,
      theme: themeRef.current,
      ...MARKDOWN_OPTIONS,
      ...options,
    });
    editorRef.current = instance;
    instance.layout();
    const sub = instance.onDidChangeModelContent(() => {
      if (applyingRef.current) return;
      onChangeRef.current(instance.getValue());
    });
    const resize = new ResizeObserver(() => instance.layout());
    resize.observe(host);
    return () => {
      resize.disconnect();
      sub.dispose();
      instance.dispose();
      editorRef.current = null;
    };
    // Create once per language; theme and value sync are separate effects.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language]);

  useEffect(() => {
    monaco.editor.setTheme(theme);
    editorRef.current?.updateOptions({ theme });
  }, [theme]);

  useEffect(() => {
    const instance = editorRef.current;
    if (!instance) return;
    if (instance.getValue() === value) return;
    applyingRef.current = true;
    instance.setValue(value);
    applyingRef.current = false;
  }, [value]);

  return <div ref={hostRef} class="h-full w-full min-h-0" />;
}
