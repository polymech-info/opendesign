import assert from "node:assert/strict";

import {
  attachCanvasMermaidSettings,
  canvasJsonFromMermaid,
  canvasMermaidSettingsFromJson,
  defaultFlowchartSource,
  mermaidDisplayLabel,
  mermaidFromCanvasJson,
  isCanvasEditableMermaid,
  isFlowchartMermaid,
  isSequenceMermaid,
  parseMermaidFlowchart,
  sanitizeMermaidId,
  serializeMermaidFlowchart,
} from "../../src/design/mermaid.ts";
import {
  canvasJsonFromSequence,
  defaultSequenceSource,
  parseMermaidSequence,
  sequenceFromCanvasJson,
  serializeMermaidSequence,
} from "../../src/design/mermaid-sequence.ts";
import { mermaidFromCanvasJson as mermaidFromAnyCanvas } from "../../src/design/mermaid-canvas.ts";
import {
  defaultDiagramMarkdown,
  duplicateMermaidFence,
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
const adoptedCanvas = JSON.parse(audioCanvas) as {
  objects: Array<Record<string, unknown> & { _id?: string; left?: number; top?: number; width?: number; height?: number }>;
};
const netBox = adoptedCanvas.objects.find((obj) => obj._id === "Net");
assert.ok(netBox, "audio canvas keeps the Net subgraph");
adoptedCanvas.objects.push({
  type: "Group",
  _id: "Node_adopt",
  _mermaidNode: true,
  _shapeKind: "rect",
  _mermaidLabel: "Node",
  _mermaidParent: "",
  left: (Number(netBox?.left) || 0) + 16,
  top: (Number(netBox?.top) || 0) + 36,
  width: 80,
  height: 40,
});
const adopted = mermaidFromCanvasJson(JSON.stringify(adoptedCanvas));
assert.equal(adopted.graph.nodes.find((node) => node.id === "Node_adopt")?.parentId, "Net");
assert.match(adopted.source, /subgraph Net\["Network thread \(dl_thread\)"\][\s\S]*Node_adopt/);

const sequence = `sequenceDiagram
  autonumber
  participant W as Agent worker
  participant DL as dl_thread
  W->>DL: ring.cancel()#59; dl_thread.join()
  DL-->>W: done
  Note over W: dying thread returns in μs#59;<br/>janitor.join() also returns now
  loop Every period
    W->>W: tick
  end
`;
assert.equal(isSequenceMermaid(sequence), true);
assert.equal(isCanvasEditableMermaid(sequence), true);
const seqGraph = parseMermaidSequence(sequence);
assert.equal(seqGraph.participants.length, 2);
assert.equal(seqGraph.messages.length, 3);
assert.equal(seqGraph.messages[0]?.text, "ring.cancel(); dl_thread.join()");
assert.equal(seqGraph.notes[0]?.text.includes("janitor.join()"), true);
assert.equal(seqGraph.fragments[0]?.kind, "loop");
const seqSerialized = serializeMermaidSequence(seqGraph);
assert.match(seqSerialized, /sequenceDiagram/);
assert.match(seqSerialized, /ring\.cancel\(\)#59; dl_thread\.join\(\)/);
assert.match(seqSerialized, /loop Every period/);
const seqRound = parseMermaidSequence(seqSerialized);
assert.equal(seqRound.messages.length, 3);
assert.equal(seqRound.participants.find((p) => p.id === "W")?.label, "Agent worker");
const seqCanvas = canvasJsonFromSequence(defaultSequenceSource(), { width: 1600, height: 900 });
assert.equal((JSON.parse(seqCanvas) as { _mermaid?: { type?: string } })._mermaid?.type, "sequence");
const seqBack = sequenceFromCanvasJson(seqCanvas);
assert.match(seqBack.source, /A->>B: Request/);
assert.match(seqBack.source, /B-->>A: Response/);
assert.match(mermaidFromAnyCanvas(seqCanvas).source, /sequenceDiagram/);

const attached = attachCanvasMermaidSettings(seqCanvas, { type: "sequence", autonumber: true });
assert.equal((JSON.parse(attached) as { _mermaid?: { type?: string; autonumber?: boolean } })._mermaid?.type, "sequence");
assert.equal((JSON.parse(attached) as { _mermaid?: { autonumber?: boolean } })._mermaid?.autonumber, true);
assert.match(mermaidFromAnyCanvas(attached).source, /sequenceDiagram/);

const audioSeq = `sequenceDiagram
  autonumber
  participant W as Agent worker
  participant DL as dl_thread (curl)
  W->>DL: std::thread(dl_thread)
  par Download in parallel with decode/play
    DL->>DL: TCP connect + TLS handshake
  and Pre-buffer gate
    W->>DL: cv.wait
  end
  loop Every WASAPI period
    DL-->>W: pop(frameCount)
  end
  W->>DL: ring.cancel()#59; dl_thread.join()
`;
const audioSeqCanvas = canvasJsonFromSequence(audioSeq, { width: 1600, height: 900 });
const audioSeqNodes = (JSON.parse(audioSeqCanvas) as { objects?: Array<{ _seqRole?: string; left?: number; width?: number }> }).objects ?? [];
const audioSeqParticipants = audioSeqNodes.filter((obj) => obj._seqRole === "participant" || obj._seqRole === "actor");
const audioSeqLeft = Math.min(...audioSeqParticipants.map((obj) => obj.left ?? 0));
const audioSeqRight = Math.max(...audioSeqParticipants.map((obj) => (obj.left ?? 0) + (obj.width ?? 0)));
assert.ok(audioSeqLeft <= 80, `sequence left ${audioSeqLeft}`);
assert.ok(audioSeqRight >= 1480, `sequence right ${audioSeqRight}`);
const audioSeqAttached = attachCanvasMermaidSettings(audioSeqCanvas, { type: "sequence", autonumber: true });
const audioSeqBack = mermaidFromAnyCanvas(audioSeqAttached).source;
assert.match(audioSeqBack, /sequenceDiagram/);
assert.match(audioSeqBack, /autonumber/);
assert.match(audioSeqBack, /participant W as Agent worker/);
assert.match(audioSeqBack, /par Download in parallel with decode\/play/);
assert.match(audioSeqBack, /and Pre-buffer gate/);
assert.match(audioSeqBack, /loop Every WASAPI period/);
assert.match(audioSeqBack, /ring\.cancel\(\)#59; dl_thread\.join\(\)/);
assert.equal(canvasMermaidSettingsFromJson(audioSeqAttached)?.type, "sequence");

const edgesOf = (graph: { edges: Array<{ from: string; to: string }> }) =>
  graph.edges.map((edge) => [edge.from, edge.to]);
const sameLine = parseMermaidFlowchart("flowchart LR; A-->B; B-->C;");
assert.deepEqual(edgesOf(sameLine), [["A", "B"], ["B", "C"]]);
const twoOnLine = parseMermaidFlowchart("flowchart LR\nA-->B; B-->C;");
assert.deepEqual(edgesOf(twoOnLine), [["A", "B"], ["B", "C"]]);
const pipeLabel = parseMermaidFlowchart('flowchart TD\nA -->|"x|y"| B');
assert.deepEqual(edgesOf(pipeLabel), [["A", "B"]]);
assert.equal(pipeLabel.edges[0]?.label, "x|y");
const classShorthand = parseMermaidFlowchart("flowchart LR\nA:::hot --> B\nclassDef hot fill:#f00");
assert.deepEqual(edgesOf(classShorthand), [["A", "B"]]);
const fanOut = parseMermaidFlowchart("flowchart LR\nA & B --> C & D");
assert.deepEqual(edgesOf(fanOut).sort(), [["A", "C"], ["A", "D"], ["B", "C"], ["B", "D"]].sort());
const hyphenIds = parseMermaidFlowchart("flowchart TD\nA-a --> user-2");
assert.deepEqual(edgesOf(hyphenIds), [["A-a", "user-2"]]);
assert.equal(parseMermaidFlowchart('flowchart TD\nA["old"]\nA["new"]').nodes[0]?.label, "new");
const subgraphDir = parseMermaidFlowchart("flowchart TD\nsubgraph S[Section]\ndirection LR\nA --> B\nend");
assert.deepEqual(subgraphDir.nodes.map((node) => node.id), ["A", "B"]);
const nested = mermaidFromCanvasJson(canvasJsonFromMermaid(
  "flowchart TD\nsubgraph outer[Outer]\nsubgraph inner[Inner]\nA-->B\nend\nend",
));
assert.deepEqual(nested.graph.subgraphs.map((item) => [item.id, item.parentId]), [
  ["outer", undefined],
  ["inner", "outer"],
]);
const markerless = mermaidFromCanvasJson(canvasJsonFromMermaid("flowchart LR\nA -.- B\nB === C")).source;
assert.match(markerless, /A\s+-\.-\s+B/);
assert.match(markerless, /B\s+===\s+C/);
const collided = mermaidFromCanvasJson(JSON.stringify({
  objects: [
    { type: "Group", _mermaidNode: true, _id: "x-a" },
    { type: "Group", _mermaidNode: true, _id: "x_a" },
    { _isConnector: true, _from: "x-a", _to: "x_a" },
  ],
}));
assert.notEqual(collided.graph.nodes[0]?.id, collided.graph.nodes[1]?.id);
assert.deepEqual(edgesOf(collided.graph), [[collided.graph.nodes[0]!.id, collided.graph.nodes[1]!.id]]);
const suffixes = mermaidFromCanvasJson(JSON.stringify({
  objects: [
    { type: "Group", _mermaidNode: true, _id: "A" },
    { type: "Group", _mermaidNode: true, _id: "A_3" },
    { type: "Group", _mermaidNode: true, _id: "A" },
  ],
}));
assert.equal(new Set(suffixes.graph.nodes.map((node) => node.id)).size, 3);
const stale = mermaidFromCanvasJson(JSON.stringify({
  objects: [
    { type: "Group", _mermaidNode: true, _id: "A" },
    { _id: "e", _isConnector: true, _from: "A", _to: "missing" },
  ],
}));
assert.ok(stale.warnings.length > 0);
assert.deepEqual(stale.graph.edges, []);
const recoveredCanvas = JSON.parse(canvasJsonFromMermaid("flowchart LR\nA-->B")) as {
  objects: Array<{ _isConnector?: boolean; _from?: string }>;
};
const recoveredEdge = recoveredCanvas.objects.find((obj) => obj._isConnector);
if (recoveredEdge) recoveredEdge._from = "";
const recovered = mermaidFromCanvasJson(JSON.stringify(recoveredCanvas));
assert.deepEqual(edgesOf(recovered.graph), [["A", "B"]]);
const edgeIds = (JSON.parse(canvasJsonFromMermaid("flowchart TD\nedge_1 --> B")) as { objects: Array<{ _id?: string }> })
  .objects.map((obj) => obj._id);
assert.equal(new Set(edgeIds).size, edgeIds.length);
const fitted = JSON.parse(canvasJsonFromMermaid("flowchart TD\nA-->B-->C-->D-->E-->F", { width: 1600, height: 900 })) as {
  objects: Array<{ _mermaidNode?: boolean; top?: number; height?: number }>;
};
const fittedNodes = fitted.objects.filter((obj) => obj._mermaidNode);
const bottoms = fittedNodes.map((obj) => (obj.top ?? 0) + (obj.height ?? 0));
assert.ok(fittedNodes.every((obj) => (obj.height ?? 0) >= 64), "flowchart nodes stay readable instead of shrinking into the page");
assert.ok(Math.max(...bottoms) >= 64, `Lowest node ends at y=${Math.max(...bottoms)}`);
const quoted = mermaidFromCanvasJson(JSON.stringify({
  objects: [{ type: "Group", _mermaidNode: true, _id: "A", objects: [{ type: "Textbox", text: '"quoted"' }] }],
}));
assert.equal(quoted.graph.nodes[0]?.label, '"quoted"');
assert.throws(() => parseMermaidFlowchart("flowchart LR\nA -->"));
assert.match(mermaidDisplayLabel("impl.cv.notify_one", 56, 36), /…$/);
const truncatedCanvas = JSON.parse(canvasJsonFromMermaid('flowchart LR\nA["impl.cv.notify_one"] --> B', { width: 420, height: 240 })) as {
  objects: Array<{ _mermaidNode?: boolean; _mermaidLabel?: string; width?: number; height?: number; objects?: Array<{ text?: string }> }>;
};
const truncatedNode = truncatedCanvas.objects.find((obj) => obj._mermaidNode && obj._mermaidLabel === "impl.cv.notify_one");
assert.ok(truncatedNode, "truncated node keeps the full label");
assert.ok((truncatedNode?.width ?? 0) >= 120, "flowchart boxes keep a readable width");
assert.ok((truncatedNode?.width ?? 0) >= (truncatedNode?.height ?? 0) * 0.7, "flowchart boxes keep a readable aspect");
assert.equal(mermaidFromCanvasJson(JSON.stringify(truncatedCanvas)).graph.nodes[0]?.label, "impl.cv.notify_one");
const compactFlow = JSON.parse(canvasJsonFromMermaid('flowchart LR\nA["impl.cv.notify_one"] --> B', { width: 420, height: 240 })) as {
  objects: Array<{ _mermaidNode?: boolean; width?: number; height?: number }>;
};
const wideFlow = JSON.parse(canvasJsonFromMermaid('flowchart LR\nA["impl.cv.notify_one"] --> B', { width: 1600, height: 900 })) as {
  objects: Array<{ _mermaidNode?: boolean; width?: number; height?: number }>;
};
const compactNode = compactFlow.objects.find((obj) => obj._mermaidNode);
const wideNode = wideFlow.objects.find((obj) => obj._mermaidNode);
assert.equal(compactNode?.width, wideNode?.width, "flowchart node width stays mermaid-native across canvas sizes");
assert.equal(compactNode?.height, wideNode?.height, "flowchart node height stays mermaid-native across canvas sizes");

const duplicated = duplicateMermaidFence("# Doc\n\n```mermaid\nflowchart TD\nA-->B\n```\n", 0);
assert.equal(listMermaidFences(duplicated).length, 2);
assert.equal(listMermaidFences(duplicated)[1]?.source, "flowchart TD\nA-->B");

console.log("mermaid export ok");
