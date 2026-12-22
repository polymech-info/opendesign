const { test } = require("node:test");
const assert = require("node:assert/strict");
const m = require("./fixtures/mermaid.ts");

const parse = m.parseMermaidFlowchart;
const canvas = m.canvasJsonFromMermaid;
const read = m.mermaidFromCanvasJson;
const round = (src) => read(canvas(src));
const edges = (g) => g.edges.map((e) => [e.from, e.to]);
const rect = (id) => ({ type: "Group", _mermaidNode: true, _id: id });
const project = (objects) => read(JSON.stringify({ objects }));

test("The built-in example retains its three edges and two labels in plain JSON", () => {
  const { graph, warnings } = round(m.defaultFlowchartSource());
  assert.deepEqual(warnings, []);
  assert.deepEqual(edges(graph), [
    ["start", "check"],
    ["check", "done"],
    ["check", "start"],
  ]);
  assert.deepEqual(
    graph.edges.map((e) => e.label),
    [undefined, "yes", "no"],
  );
});

test("A chain with an explicit diamond keeps the shape on bare references", () => {
  const { graph } = round('flowchart RL\nA-->B{"Ready?"}-->C\nC-->B');
  assert.equal(graph.direction, "RL");
  assert.equal(graph.nodes.find((n) => n.id === "B").shape, "diamond");
  assert.equal(graph.edges.length, 3);
});

const cases = [
  [
    "Header on the same line",
    "flowchart LR; A-->B; B-->C;",
    [
      ["A", "B"],
      ["B", "C"],
    ],
  ],
  [
    "Two statements on one body line",
    "flowchart LR\nA-->B; B-->C;",
    [
      ["A", "B"],
      ["B", "C"],
    ],
  ],
  ["A label containing a pipe", 'flowchart TD\nA -->|"x|y"| B', [["A", "B"]]],
  [
    "Class shorthand",
    "flowchart LR\nA:::hot --> B\nclassDef hot fill:#f00",
    [["A", "B"]],
  ],
  [
    "Multiple sources and targets",
    "flowchart LR\nA & B --> C & D",
    [
      ["A", "C"],
      ["A", "D"],
      ["B", "C"],
      ["B", "D"],
    ],
  ],
  ["Hyphenated IDs", "flowchart TD\nA-a --> user-2", [["A-a", "user-2"]]],
];
for (const [label, source, expected] of cases) {
  test(label + " retains the correct endpoints", () => {
    const graph = parse(source);
    assert.deepEqual(edges(graph).sort(), expected.slice().sort());
    if (source.includes("x|y")) assert.equal(graph.edges[0].label, "x|y");
  });
}

test("A later explicit node label wins", () => {
  assert.equal(parse('flowchart TD\nA["old"]\nA["new"]').nodes[0].label, "new");
});

test("Subgraph direction does not become a node", () => {
  const g = parse(
    "flowchart TD\nsubgraph S[Section]\ndirection LR\nA --> B\nend",
  );
  assert.deepEqual(
    g.nodes.map((n) => n.id),
    ["A", "B"],
  );
});

test("Subgraph parent survives the fallback layout and JSON", () => {
  const { graph } = round(
    "flowchart TD\nsubgraph outer[Outer]\nsubgraph inner[Inner]\nA-->B\nend\nend",
  );
  assert.deepEqual(
    graph.subgraphs.map((s) => [s.id, s.parentId]),
    [
      ["outer", undefined],
      ["inner", "outer"],
    ],
  );
});

test("Markerless links do not acquire arrowheads", () => {
  const { source } = round("flowchart LR\nA -.- B\nB === C");
  assert.match(source, /A\s+-\.-\s+B/);
  assert.match(source, /B\s+===\s+C/);
});

test("Two IDs that normalize alike must remain distinct endpoints", () => {
  const { graph } = project([
    rect("x-a"),
    rect("x_a"),
    { _isConnector: true, _from: "x-a", _to: "x_a" },
  ]);
  assert.deepEqual(edges(graph), [[graph.nodes[0].id, graph.nodes[1].id]]);
  assert.notEqual(graph.nodes[0].id, graph.nodes[1].id);
});

test("A used suffix cannot be allocated twice", () => {
  const { graph } = project([rect("A"), rect("A_3"), rect("A")]);
  assert.equal(new Set(graph.nodes.map((n) => n.id)).size, 3);
});

test("A stale endpoint cannot silently disappear from the source", () => {
  const { graph, warnings } = project([
    rect("A"),
    { _id: "e", _isConnector: true, _from: "A", _to: "missing" },
  ]);
  assert.ok(
    warnings.length > 0,
    "Provide a diagnostic for the skipped connector",
  );
  assert.deepEqual(graph.edges, []);
});

test("An empty endpoint is eligible for geometric recovery", () => {
  const data = JSON.parse(canvas("flowchart LR\nA-->B"));
  data.objects.find((o) => o._isConnector)._from = "";
  const recovered = read(JSON.stringify(data));
  assert.deepEqual(edges(recovered.graph), [["A", "B"]]);
  assert.match(recovered.source, /A --> B/);
});

test("Generated edge IDs do not collide with node IDs", () => {
  const ids = JSON.parse(canvas("flowchart TD\nedge_1 --> B")).objects.map(
    (o) => o._id,
  );
  assert.equal(new Set(ids).size, ids.length);
});

test("A fallback chain fits the requested page", () => {
  const { objects } = JSON.parse(
    canvas("flowchart TD\nA-->B-->C-->D-->E-->F", { width: 1600, height: 900 }),
  );
  const bottoms = objects
    .filter((o) => o._mermaidNode)
    .map((o) => o.top + o.height);
  assert.ok(
    Math.max(...bottoms) <= 900,
    "Lowest node ends at y=" + Math.max(...bottoms),
  );
});

test("Live label text is not decoded as Mermaid syntax on export", () => {
  const { graph } = project([
    { ...rect("A"), objects: [{ type: "Textbox", text: '"quoted"' }] },
  ]);
  assert.equal(graph.nodes[0].label, '"quoted"');
});
