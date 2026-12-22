import assert from "node:assert/strict";

import {
  canvasJsonFromMermaid,
  defaultFlowchartSource,
  mermaidFromCanvasJson,
  isFlowchartMermaid,
  parseMermaidFlowchart,
  sanitizeMermaidId,
  serializeMermaidFlowchart,
} from "../../src/design/mermaid.ts";
import {
  defaultDiagramMarkdown,
  githubMarkdown,
  insertMermaidFence,
  listMermaidFences,
  replaceMermaidFence,
} from "../../src/design/markdown-doc.ts";

const source = defaultFlowchartSource();
const graph = parseMermaidFlowchart(source);
assert.equal(graph.direction, "TD");
assert.equal(graph.nodes.length, 3);
assert.equal(graph.edges.length, 3);
assert.equal(graph.nodes.find((n) => n.id === "check")?.shape, "diamond");
assert.equal(graph.subgraphs.length, 0);

const roundTrip = parseMermaidFlowchart(serializeMermaidFlowchart(graph));
assert.equal(roundTrip.nodes.length, 3);
assert.equal(roundTrip.edges.some((e) => e.label === "yes"), true);

assert.equal(sanitizeMermaidId("feature.chat"), "feature_chat");
assert.equal(sanitizeMermaidId("end"), "end_id");

const canvas = canvasJsonFromMermaid(source, { width: 1600, height: 900 });
const parsedCanvas = JSON.parse(canvas) as { objects: Array<{ type?: string; width?: number; height?: number }> };
assert.equal(parsedCanvas.objects[0]?.type, "Group");
assert.ok((parsedCanvas.objects[0]?.width ?? 0) > 0);
assert.ok((parsedCanvas.objects[0]?.height ?? 0) > 0);
const diamond = parsedCanvas.objects.find((obj) => (obj as { _id?: string })._id === "check") as { top?: number; height?: number } | undefined;
const done = parsedCanvas.objects.find((obj) => (obj as { _id?: string })._id === "done") as { top?: number } | undefined;
assert.ok((diamond?.top ?? 0) + (diamond?.height ?? 0) < (done?.top ?? 0));
const exported = mermaidFromCanvasJson(canvas);
assert.match(exported.source, /^flowchart TD/);
assert.match(exported.source, /check\{/);
assert.equal(exported.graph.edges.length, 3);
assert.equal((JSON.parse(canvas) as { _mermaid?: { direction?: string } })._mermaid?.direction, "TD");

const lrCanvas = canvasJsonFromMermaid("flowchart LR\n    start[\"Start\"] --> done[\"Done\"]", { width: 1600, height: 900 });
const lrExported = mermaidFromCanvasJson(lrCanvas);
assert.match(lrExported.source, /^flowchart LR/);
assert.equal(lrExported.graph.direction, "LR");
const lrParsed = JSON.parse(lrCanvas) as { objects: Array<{ _id?: string; left?: number }> };
const lrStart = lrParsed.objects.find((obj) => obj._id === "start");
const lrDone = lrParsed.objects.find((obj) => obj._id === "done");
assert.ok((lrStart?.left ?? 0) < (lrDone?.left ?? 0));

const inferred = JSON.parse(lrCanvas) as { objects: unknown[]; _mermaid?: unknown };
delete inferred._mermaid;
assert.equal(mermaidFromCanvasJson(JSON.stringify(inferred)).graph.direction, "LR");

const withLibrary = JSON.parse(canvas) as { objects: Array<Record<string, unknown>> };
withLibrary.objects.push({
  type: "Group",
  left: 40,
  top: 40,
  width: 120,
  height: 64,
  _id: "lib_card",
  _mermaidNode: true,
  _isElementGroup: true,
  _elementName: "Library card",
  objects: [{ type: "Rect", width: 120, height: 64 }],
});
const libraryExport = mermaidFromCanvasJson(JSON.stringify(withLibrary));
assert.equal(libraryExport.graph.nodes.some((node) => node.label === "Library card"), true);

const md = defaultDiagramMarkdown("Checkout", source, "page-1");
assert.match(md, /^# Checkout/m);
assert.match(md, /```mermaid/);
assert.match(md, /%% opend-page: page-1/);
assert.equal(listMermaidFences(md).length, 1);
assert.equal(listMermaidFences(md)[0]?.pageId, "page-1");

const edited = replaceMermaidFence(md, 0, "flowchart LR\n    a[\"A\"] --> b[\"B\"]", "page-1");
assert.match(edited, /flowchart LR/);
assert.equal(listMermaidFences(insertMermaidFence("# Notes\n")).length, 1);

const github = githubMarkdown({
  name: "Checkout",
  markdown: md,
  pages: [{ id: "page-1", canvas_json: canvas }],
});
assert.match(github, /```mermaid/);
assert.doesNotMatch(github, /```opendesign/);
assert.doesNotMatch(github, /opend-page/);
assert.match(github, /flowchart TD/);

const audio = `flowchart TB
  subgraph Agent["Agent worker (UI or CLI)"]
    DoSpeak["do_speak()<br/>path_tool_executor.cpp"]
    TLS["thread_local<br/>AudioOutput tls_out"]
  end
  subgraph Net["Network thread (dl_thread)"]
    Curl["libcurl POST"]
  end
  DoSpeak -->|spawn| Curl
  Curl -->|"write_cb push"| Ring["AudioRingBuffer<br/>(SPSC, 512 KB)"]
  Ring -->|"pop()"| DecRT["miniaudio<br/>data_callback"]
  TLS -.->|"~AudioOutput<br/>handoff"| TQueue["teardown_queue"]
`;
assert.equal(isFlowchartMermaid(audio), true);
assert.equal(isFlowchartMermaid("sequenceDiagram\n  A->>B: hi"), false);
const audioGraph = parseMermaidFlowchart(audio);
assert.equal(audioGraph.nodes.find((n) => n.id === "DoSpeak")?.label, "do_speak()\npath_tool_executor.cpp");
assert.equal(audioGraph.nodes.find((n) => n.id === "DoSpeak")?.parentId, "Agent");
assert.equal(audioGraph.edges.find((e) => e.from === "Ring")?.label, "pop()");
assert.equal(audioGraph.subgraphs.length, 2);
const audioSerialized = serializeMermaidFlowchart(audioGraph);
assert.match(audioSerialized, /subgraph Agent\["Agent worker \(UI or CLI\)"\]/);
assert.match(audioSerialized, /do_speak\(\)<br\/>path_tool_executor\.cpp/);
assert.match(audioSerialized, /\|"pop\(\)"\|/);
assert.doesNotMatch(audioSerialized, /#quot;/);
const audioCanvas = canvasJsonFromMermaid(audio, { width: 1600, height: 900 });
const audioCanvasParsed = JSON.parse(audioCanvas) as {
  objects: Array<{ _id?: string; _mermaidSubgraph?: boolean; objects?: Array<{ text?: string }> }>;
};
assert.equal(audioCanvasParsed.objects.some((obj) => obj._mermaidSubgraph && obj._id === "Agent"), true);
assert.equal(audioCanvasParsed.objects.some((obj) => (obj as { _edgeLabelFor?: string; text?: string }).text === "pop()"), true);
const doSpeak = audioCanvasParsed.objects.find((obj) => obj._id === "DoSpeak");
assert.equal(doSpeak?.objects?.some((kid) => kid.text === "do_speak()\npath_tool_executor.cpp"), true);
const audioBack = mermaidFromCanvasJson(audioCanvas);
assert.equal(audioBack.graph.edges.find((e) => e.from === "Ring")?.label, "pop()");
assert.match(audioBack.source, /\|"pop\(\)"\|/);
assert.doesNotMatch(audioBack.source, /#quot;/);
assert.match(audioBack.source, /subgraph Agent/);

console.log("mermaid export ok");
