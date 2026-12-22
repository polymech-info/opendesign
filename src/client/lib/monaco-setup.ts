// Bundle Monaco locally — no CDN. Same approach as viewer-next MonacoTextEditor.
import * as monaco from "monaco-editor";

if (typeof window !== "undefined") {
  (self as unknown as { MonacoEnvironment?: unknown }).MonacoEnvironment = {
    getWorker(_workerId: string, label: string): Worker {
      switch (label) {
        case "json":
          return new Worker(new URL("monaco-editor/language/json/json.worker.js", import.meta.url));
        case "css":
        case "scss":
        case "less":
          return new Worker(new URL("monaco-editor/language/css/css.worker.js", import.meta.url));
        case "html":
        case "handlebars":
        case "razor":
          return new Worker(new URL("monaco-editor/language/html/html.worker.js", import.meta.url));
        case "typescript":
        case "javascript":
          return new Worker(new URL("monaco-editor/language/typescript/ts.worker.js", import.meta.url));
        default:
          return new Worker(new URL("monaco-editor/editor/editor.worker.js", import.meta.url));
      }
    },
  };
}

export { monaco };
