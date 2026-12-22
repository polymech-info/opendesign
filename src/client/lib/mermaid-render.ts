import { currentTheme } from "./theme";

let ready: Promise<typeof import("mermaid").default> | null = null;
let seq = 0;

function mermaidTheme(): "dark" | "default" {
  return currentTheme() === "dark" ? "dark" : "default";
}

async function mermaidApi() {
  if (!ready) {
    ready = import("mermaid").then((mod) => mod.default);
  }
  const mermaid = await ready;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: mermaidTheme(),
  });
  return mermaid;
}

export async function renderMermaidSvg(source: string): Promise<string> {
  const mermaid = await mermaidApi();
  const id = `opend-mmd-${++seq}`;
  const { svg } = await mermaid.render(id, source);
  return svg;
}
