/** Flowchart Mermaid parse, serialize, and Fabric canvas projection. */

export type MermaidDirection = "TD" | "TB" | "LR" | "BT" | "RL";

export type MermaidShape =
  | "rect"
  | "round"
  | "stadium"
  | "diamond"
  | "circle"
  | "hexagon"
  | "cylinder"
  | "subroutine"
  | "asymmetric";

export type MermaidEdgeKind = "arrow" | "line" | "dotted" | "thick";

export type MermaidNode = {
  id: string;
  label: string;
  shape: MermaidShape;
  parentId?: string;
};

export type MermaidEdge = {
  from: string;
  to: string;
  label?: string;
  kind: MermaidEdgeKind;
  arrow?: boolean;
};

export type MermaidSubgraph = {
  id: string;
  label: string;
  parentId?: string;
};

export type MermaidGraph = {
  type: "flowchart";
  direction: MermaidDirection;
  nodes: MermaidNode[];
  edges: MermaidEdge[];
  subgraphs: MermaidSubgraph[];
};

export type MermaidLayoutBox = { x: number; y: number; w: number; h: number };

export type MermaidLayout = {
  nodes: Record<string, MermaidLayoutBox>;
  subgraphs: Record<string, MermaidLayoutBox>;
  width: number;
  height: number;
};

export type CanvasSize = { width: number; height: number };

export type CanvasMermaidSettings =
  | { type: "flowchart"; direction: MermaidDirection }
  | { type: "sequence"; autonumber?: boolean };

export const MERMAID_DIRECTIONS: MermaidDirection[] = ["TD", "LR", "BT", "RL"];

const RESERVED_IDS = new Set(["end", "subgraph", "class", "click", "style", "linkstyle", "classdef"]);

const SHAPE_WRAP: Record<MermaidShape, [string, string]> = {
  rect: ["[\"", "\"]"],
  round: ["(\"", "\")"],
  stadium: ["([\"", "\"])"],
  diamond: ["{\"", "\"}"],
  circle: ["((\"", "\"))"],
  hexagon: ["{{\"", "\"}}"],
  cylinder: ["[(\"", "\")]"],
  subroutine: ["[[\"", "\"]]"],
  asymmetric: [">\"", "\"]"],
};

function edgeHasArrow(edge: MermaidEdge): boolean {
  if (edge.kind === "line") return false;
  return edge.arrow !== false;
}

function edgeToken(edge: MermaidEdge): string {
  const arrow = edgeHasArrow(edge);
  if (edge.kind === "dotted") return arrow ? "-.->" : "-.-";
  if (edge.kind === "thick") return arrow ? "==>" : "===";
  return arrow ? "-->" : "---";
}

export function isMermaidId(raw: string): boolean {
  return /^[A-Za-z][A-Za-z0-9_-]*$/.test(raw) && !RESERVED_IDS.has(raw.toLowerCase());
}

type FabricObj = Record<string, unknown>;

export function sanitizeMermaidId(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, "_")
    .replace(/^[_-]+|[_-]+$/g, "");
  const withLead = /^[A-Za-z]/.test(cleaned) ? cleaned : `n_${cleaned || "node"}`;
  return RESERVED_IDS.has(withLead.toLowerCase()) ? `${withLead}_id` : withLead;
}

export function allocateMermaidId(raw: string, used: Set<string>): string {
  const base = isMermaidId(raw) ? raw : sanitizeMermaidId(raw);
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  let n = 2;
  let next = `${base}_${n}`;
  while (used.has(next)) {
    n += 1;
    next = `${base}_${n}`;
  }
  used.add(next);
  return next;
}

export function escapeMermaidLabel(label: string): string {
  return label
    .replace(/&/g, "#amp;")
    .replace(/"/g, "#quot;")
    .replace(/</g, "#lt;")
    .replace(/>/g, "#gt;")
    .replace(/\n/g, "<br/>");
}

export function unescapeMermaidLabel(label: string): string {
  return stripWrappingQuotes(label)
    .replace(/#quot;/g, "\"")
    .replace(/#lt;/g, "<")
    .replace(/#gt;/g, ">")
    .replace(/#amp;/g, "&")
    .replace(/<br\s*\/?>/gi, "\n")
    .trim();
}

function stripWrappingQuotes(label: string): string {
  const text = label.trim();
  if (text.length >= 2) {
    const start = text[0];
    const end = text[text.length - 1];
    if ((start === "\"" && end === "\"") || (start === "'" && end === "'")) {
      return text.slice(1, -1);
    }
  }
  return text;
}

export function mermaidFence(source: string, pageId?: string): string {
  const body = source.trimEnd();
  const bound = pageId ? `%% opend-page: ${pageId}\n${body}` : body;
  return ["```mermaid", bound, "```"].join("\n");
}

export function defaultFlowchartSource(): string {
  return [
    "flowchart TD",
    "    start[\"Start\"] --> check{\"Ready?\"}",
    "    check -->|yes| done[\"Done\"]",
    "    check -->|no| start",
  ].join("\n");
}

function stripComments(text: string): string {
  return text
    .split("\n")
    .filter((line) => !/^\s*%%/.test(line))
    .join("\n");
}

export function isFlowchartMermaid(text: string): boolean {
  const header = stripComments(text).trim().split(/[\n;]/)[0] || "";
  return /^(flowchart|graph)\b/i.test(header);
}

export function isSequenceMermaid(text: string): boolean {
  const header = stripComments(text).trim().split("\n")[0] || "";
  return /^sequenceDiagram\b/i.test(header);
}

export function isCanvasEditableMermaid(text: string): boolean {
  return isFlowchartMermaid(text) || isSequenceMermaid(text);
}

export function normalizeMermaidDirection(raw: unknown): MermaidDirection {
  const dir = String(raw || "TD").toUpperCase();
  if (dir === "TB") return "TD";
  if (dir === "LR" || dir === "BT" || dir === "RL") return dir;
  return "TD";
}

function detectDirection(header: string): MermaidDirection {
  const match = header.match(/\b(TD|TB|LR|BT|RL)\b/i);
  return normalizeMermaidDirection(match?.[1] || "TD");
}

type ParseNode = { node: MermaidNode; next: number; explicit: boolean };
type FlowStatement = { text: string; line: number; column: number };

export class MermaidParseError extends Error {
  line: number;
  column: number;
  constructor(message: string, line: number, column: number) {
    super(`${message} (line ${line}, column ${column})`);
    this.name = "MermaidParseError";
    this.line = line;
    this.column = column;
  }
}

function skipWs(src: string, i: number): number {
  while (i < src.length && /\s/.test(src[i] || "")) i += 1;
  return i;
}

function takeNode(src: string, i: number): ParseNode | null {
  i = skipWs(src, i);
  const idMatch = src.slice(i).match(/^([A-Za-z](?:[A-Za-z0-9_]|-(?=[A-Za-z0-9]))*)/);
  if (!idMatch) return null;
  const id = idMatch[1];
  let pos = i + id.length;
  const classHit = src.slice(pos).match(/^:::[\w-]+/);
  if (classHit) pos += classHit[0].length;
  const rest = src.slice(pos);
  const shapes: Array<[RegExp, MermaidShape]> = [
    [/^\(\["([^"]*)"\]\)/, "stadium"],
    [/^\(\[([^\]]*)\]\)/, "stadium"],
    [/^\[\("([^"]*)"\)\]/, "cylinder"],
    [/^\[\(([^)]*)\)\]/, "cylinder"],
    [/^\(\("([^"]*)"\)\)/, "circle"],
    [/^\(\(([^)]*)\)\)/, "circle"],
    [/^\{\{"([^"]*)"\}\}/, "hexagon"],
    [/^\{\{([^}]*)\}\}/, "hexagon"],
    [/^\[\["([^"]*)"\]\]/, "subroutine"],
    [/^\[\[([^\]]*)\]\]/, "subroutine"],
    [/^\["([^"]*)"\]/, "rect"],
    [/^\[([^\]]*)\]/, "rect"],
    [/^\("([^"]*)"\)/, "round"],
    [/^\(([^)]*)\)/, "round"],
    [/^\{"([^"]*)"\}/, "diamond"],
    [/^\{([^}]*)\}/, "diamond"],
    [/^>"([^"]*)"\]/, "asymmetric"],
    [/^>([^\]]*)\]/, "asymmetric"],
  ];
  for (const [re, shape] of shapes) {
    const hit = rest.match(re);
    if (!hit) continue;
    return {
      node: { id, label: unescapeMermaidLabel(hit[1] || id), shape },
      next: pos + hit[0].length,
      explicit: true,
    };
  }
  return { node: { id, label: id, shape: "rect" }, next: pos, explicit: false };
}

function takeNodeGroup(src: string, i: number): { nodes: ParseNode[]; next: number } | null {
  const first = takeNode(src, i);
  if (!first) return null;
  const nodes = [first];
  let pos = first.next;
  while (true) {
    const amp = skipWs(src, pos);
    if (src[amp] !== "&") break;
    const next = takeNode(src, amp + 1);
    if (!next) return null;
    nodes.push(next);
    pos = next.next;
  }
  return { nodes, next: pos };
}

function parseSubgraphHeader(line: string): MermaidSubgraph | null {
  const match = line.match(
    /^subgraph\s+(?:([A-Za-z](?:[A-Za-z0-9_]|-(?=[A-Za-z0-9]))*)\s*)?(?:\[\s*(?:"([^"]*)"|([^\]]+))\s*\]|\(\s*"([^"]*)"\s*\)|"([^"]*)")?\s*$/i,
  );
  if (!match) return null;
  const id = match[1] || sanitizeMermaidId(match[2] || match[3] || match[4] || match[5] || "subgraph");
  const label = unescapeMermaidLabel(match[2] || match[3] || match[4] || match[5] || match[1] || id);
  return { id, label };
}

function takeEdgeLabel(src: string, i: number): { label?: string; next: number } {
  const pos = skipWs(src, i);
  if (src[pos] !== "|") return { next: i };
  if (src[pos + 1] === "\"") {
    const end = src.indexOf("\"|", pos + 2);
    if (end < 0) return { next: i };
    return { label: unescapeMermaidLabel(src.slice(pos + 2, end)), next: end + 2 };
  }
  const end = src.indexOf("|", pos + 1);
  if (end < 0) return { next: i };
  return { label: unescapeMermaidLabel(src.slice(pos + 1, end)), next: end + 1 };
}

function takeEdge(src: string, i: number): { kind: MermaidEdgeKind; arrow: boolean; label?: string; next: number } | null {
  const rest = src.slice(i);
  const patterns: Array<[RegExp, MermaidEdgeKind, boolean]> = [
    [/^\s*-\.->/, "dotted", true],
    [/^\s*-\.-/, "dotted", false],
    [/^\s*==>/, "thick", true],
    [/^\s*===/, "thick", false],
    [/^\s*-->/, "arrow", true],
    [/^\s*---/, "line", false],
  ];
  for (const [re, kind, arrow] of patterns) {
    const hit = rest.match(re);
    if (!hit) continue;
    const labeled = takeEdgeLabel(src, i + hit[0].length);
    return { kind, arrow, label: labeled.label || undefined, next: labeled.next };
  }
  const textArrow = rest.match(/^\s*--\s+([^-]+?)\s+-->/);
  if (textArrow) {
    return { kind: "arrow", arrow: true, label: unescapeMermaidLabel(textArrow[1]), next: i + textArrow[0].length };
  }
  const textLine = rest.match(/^\s*--\s+([^-]+?)\s+---/);
  if (textLine) {
    return { kind: "line", arrow: false, label: unescapeMermaidLabel(textLine[1]), next: i + textLine[0].length };
  }
  return null;
}

function splitFlowchartStatements(text: string): FlowStatement[] {
  const out: FlowStatement[] = [];
  let buf = "";
  let line = 1;
  let column = 1;
  let startLine = 1;
  let startColumn = 1;
  let quote: string | null = null;
  let depth = 0;
  const push = () => {
    const trimmed = buf.trim();
    if (trimmed) out.push({ text: trimmed, line: startLine, column: startColumn });
    buf = "";
  };
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] || "";
    if (ch === "\n") {
      push();
      line += 1;
      column = 1;
      startLine = line;
      startColumn = 1;
      continue;
    }
    if (!quote && (ch === "\"" || ch === "'")) quote = ch;
    else if (quote && ch === quote) quote = null;
    else if (!quote) {
      if (ch === "[" || ch === "(" || ch === "{") depth += 1;
      if (ch === "]" || ch === ")" || ch === "}") depth = Math.max(0, depth - 1);
      if (ch === ";" && depth === 0) {
        push();
        column += 1;
        startLine = line;
        startColumn = column;
        continue;
      }
    }
    if (!buf.trim()) {
      startLine = line;
      startColumn = column;
    }
    buf += ch;
    column += 1;
  }
  push();
  return out;
}

function parseFlowStatement(
  statement: FlowStatement,
  remember: (parsed: ParseNode) => void,
  edges: MermaidEdge[],
) {
  const src = statement.text;
  const group = takeNodeGroup(src, 0);
  if (!group) {
    throw new MermaidParseError(`Could not parse flowchart statement "${src}"`, statement.line, statement.column);
  }
  for (const item of group.nodes) remember(item);
  let current = group.nodes;
  let i = group.next;
  while (skipWs(src, i) < src.length) {
    const edge = takeEdge(src, i);
    if (!edge) {
      throw new MermaidParseError(`Unexpected flowchart text "${src.slice(skipWs(src, i))}"`, statement.line, statement.column);
    }
    const nextGroup = takeNodeGroup(src, edge.next);
    if (!nextGroup) {
      throw new MermaidParseError("Flowchart link is missing a destination", statement.line, statement.column);
    }
    for (const item of nextGroup.nodes) remember(item);
    for (const from of current) {
      for (const to of nextGroup.nodes) {
        edges.push({
          from: from.node.id,
          to: to.node.id,
          label: edge.label,
          kind: edge.kind,
          arrow: edge.arrow,
        });
      }
    }
    current = nextGroup.nodes;
    i = nextGroup.next;
  }
}

export function parseMermaidFlowchart(text: string): MermaidGraph {
  const cleaned = stripComments(text).trim();
  if (!cleaned) {
    return { type: "flowchart", direction: "TD", nodes: [], edges: [], subgraphs: [] };
  }
  const statements = splitFlowchartStatements(cleaned);
  const header = statements[0];
  if (!header) {
    return { type: "flowchart", direction: "TD", nodes: [], edges: [], subgraphs: [] };
  }
  if (!/^(flowchart|graph)\b/i.test(header.text) && !/^[A-Za-z]/.test(header.text)) {
    throw new MermaidParseError("Mermaid flowchart must start with flowchart or graph", header.line, header.column);
  }
  const headerMatch = header.text.match(/^(flowchart|graph)\b(?:\s+(TD|TB|LR|BT|RL))?(?:\s+(.*))?$/i);
  const direction = headerMatch ? normalizeMermaidDirection(headerMatch[2] || "TD") : "TD";
  const body = /^(flowchart|graph)\b/i.test(header.text) ? statements.slice(1) : statements;
  if (headerMatch?.[3]?.trim()) {
    body.unshift({ text: headerMatch[3].trim(), line: header.line, column: header.column });
  }
  const nodes = new Map<string, MermaidNode>();
  const edges: MermaidEdge[] = [];
  const subgraphs: MermaidSubgraph[] = [];
  const stack: string[] = [];

  const remember = (parsed: ParseNode) => {
    const prev = nodes.get(parsed.node.id);
    const parentId = parsed.node.parentId || prev?.parentId || stack[stack.length - 1];
    if (!prev) {
      nodes.set(parsed.node.id, { ...parsed.node, parentId });
      return;
    }
    nodes.set(parsed.node.id, {
      ...prev,
      label: parsed.explicit ? parsed.node.label : prev.label,
      shape: parsed.explicit ? parsed.node.shape : prev.shape,
      parentId: prev.parentId || parentId,
    });
  };

  for (const statement of body) {
    const line = statement.text;
    if (/^subgraph\b/i.test(line)) {
      const subgraph = parseSubgraphHeader(line);
      if (!subgraph) {
        throw new MermaidParseError(`Could not parse subgraph "${line}"`, statement.line, statement.column);
      }
      subgraphs.push({ ...subgraph, parentId: stack[stack.length - 1] });
      stack.push(subgraph.id);
      continue;
    }
    if (/^end\b/i.test(line)) {
      stack.pop();
      continue;
    }
    if (/^direction\b/i.test(line)) continue;
    if (/^(style|classDef|class|click|linkStyle)\b/i.test(line)) continue;
    parseFlowStatement(statement, remember, edges);
  }

  return { type: "flowchart", direction, nodes: [...nodes.values()], edges, subgraphs };
}

function nodeToken(node: MermaidNode): string {
  const [open, close] = SHAPE_WRAP[node.shape] ?? SHAPE_WRAP.rect;
  return `${node.id}${open}${escapeMermaidLabel(node.label || node.id)}${close}`;
}

function serializeEdgeLabel(label: string): string {
  const encoded = escapeMermaidLabel(label);
  return /[^A-Za-z0-9_ ]/.test(label) ? `|"${encoded}"|` : `|${encoded}|`;
}

function serializeSubgraph(
  graph: MermaidGraph,
  subgraph: MermaidSubgraph,
  indent: string,
  emitted: Set<string>,
): string[] {
  const lines = [`${indent}subgraph ${subgraph.id}["${escapeMermaidLabel(subgraph.label || subgraph.id)}"]`];
  for (const child of graph.subgraphs.filter((item) => item.parentId === subgraph.id)) {
    lines.push(...serializeSubgraph(graph, child, `${indent}  `, emitted));
  }
  for (const node of graph.nodes.filter((item) => item.parentId === subgraph.id)) {
    lines.push(`${indent}  ${nodeToken(node)}`);
    emitted.add(node.id);
  }
  lines.push(`${indent}end`);
  return lines;
}

export function serializeMermaidFlowchart(graph: MermaidGraph): string {
  const dir = graph.direction === "TB" ? "TD" : graph.direction;
  const lines = [`flowchart ${dir}`];
  const emitted = new Set<string>();
  for (const subgraph of graph.subgraphs.filter((item) => !item.parentId)) {
    lines.push(...serializeSubgraph(graph, subgraph, "  ", emitted));
  }
  for (const node of graph.nodes) {
    if (!emitted.has(node.id)) {
      lines.push(`  ${nodeToken(node)}`);
      emitted.add(node.id);
    }
  }
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  for (const edge of graph.edges) {
    const from = nodesById.get(edge.from);
    const to = nodesById.get(edge.to);
    if (!from || !to) continue;
    const op = edgeToken(edge);
    const label = edge.label ? serializeEdgeLabel(edge.label) : "";
    lines.push(`  ${from.id} ${op}${label} ${to.id}`);
  }
  return lines.join("\n");
}

export function mermaidNodeSize(shape: MermaidShape, label = ""): { w: number; h: number } {
  const lines = Math.max(1, label.split("\n").length);
  const longest = Math.max(...label.split("\n").map((line) => line.length), 4);
  const textW = Math.min(280, Math.max(120, longest * 8 + 28));
  const textH = 28 + lines * 18;
  if (shape === "diamond") return { w: Math.max(140, textW), h: Math.max(140, textH + 36) };
  if (shape === "circle") return { w: Math.max(112, textW), h: Math.max(112, textH + 24) };
  if (shape === "stadium") return { w: Math.max(168, textW), h: Math.max(64, textH) };
  return { w: Math.max(168, textW), h: Math.max(72, textH) };
}

export function mermaidDisplayLabel(label: string, width: number, height: number, fontSize = 13): string {
  const innerW = Math.max(18, width - 24);
  const innerH = Math.max(fontSize, height - 16);
  const maxLines = Math.max(1, Math.floor(innerH / (fontSize + 5)));
  const maxChars = Math.max(3, Math.floor(innerW / (fontSize * 0.56)));
  const clip = (line: string) => (line.length <= maxChars ? line : `${line.slice(0, Math.max(1, maxChars - 1))}…`);
  const lines = label.replace(/\r\n/g, "\n").split("\n");
  if (lines.length <= maxLines && lines.every((line) => line.length <= maxChars)) return lines.join("\n");
  const kept = lines.slice(0, maxLines).map(clip);
  if (lines.length > maxLines) {
    const last = kept[kept.length - 1] ?? "";
    kept[kept.length - 1] = last.endsWith("…") ? last : `${last.slice(0, Math.max(1, maxChars - 1))}…`;
  }
  return kept.join("\n");
}

export function mermaidShapeFromPalette(kind: string): MermaidShape | null {
  if (kind in SHAPE_WRAP) return kind as MermaidShape;
  if (kind === "ellipse") return "circle";
  if (kind === "triangle" || kind === "star" || kind === "arrow") return "rect";
  return null;
}

export function mermaidNodeFabricJson(opts: {
  id: string;
  label: string;
  shape: MermaidShape;
  left: number;
  top: number;
  width?: number;
  height?: number;
  parentId?: string;
}): FabricObj {
  const fallback = mermaidNodeSize(opts.shape, opts.label);
  const box = { w: opts.width || fallback.w, h: opts.height || fallback.h };
  const display = mermaidDisplayLabel(opts.label, box.w, box.h);
  const lines = Math.max(1, display.split("\n").length);
  const textH = lines * 18;
  return {
    type: "Group",
    originX: "left",
    originY: "top",
    left: opts.left,
    top: opts.top,
    width: box.w,
    height: box.h,
    _id: opts.id,
    _mermaidNode: true,
    _shapeKind: opts.shape,
    _mermaidParent: opts.parentId || "",
    _mermaidLabel: opts.label,
    objects: [
      shapeObject(opts.shape, box.w, box.h),
      {
        type: "Textbox",
        originX: "left",
        originY: "top",
        left: 12,
        top: Math.max(8, (box.h - textH) / 2),
        width: Math.max(40, box.w - 24),
        text: display,
        fontSize: 13,
        fontFamily: "Inter",
        fontWeight: "500",
        fill: "#1e1b4b",
        textAlign: "center",
      },
    ],
  };
}

function subgraphFabricJson(opts: {
  id: string;
  label: string;
  left: number;
  top: number;
  width: number;
  height: number;
  parentId?: string;
}): FabricObj[] {
  return [
    {
      type: "Rect",
      originX: "left",
      originY: "top",
      left: opts.left,
      top: opts.top,
      width: opts.width,
      height: opts.height,
      rx: 10,
      ry: 10,
      fill: "rgba(241,245,249,0.72)",
      stroke: "#94a3b8",
      strokeWidth: 1.5,
      _id: opts.id,
      _mermaidSubgraph: true,
      _mermaidLabel: opts.label,
      _mermaidParent: opts.parentId || "",
    },
    {
      type: "Textbox",
      originX: "left",
      originY: "top",
      left: opts.left + 12,
      top: opts.top + 8,
      width: Math.max(40, opts.width - 24),
      text: opts.label,
      fontSize: 12,
      fontFamily: "Inter",
      fontWeight: "600",
      fill: "#475569",
      _mermaidSubgraph: true,
      _mermaidLabel: opts.label,
      _id: `${opts.id}_label`,
    },
  ];
}

function fitLayout(layout: MermaidLayout, size: CanvasSize): MermaidLayout {
  const pad = 24;
  // Keep mermaid's native box sizes. Scaling with the viewport made the canvas
  // jump on resize, HMR, and panel toggles. Center when smaller; grow and scroll
  // when the diagram is larger than the view.
  const scale = 1;
  const width = Math.max(size.width, layout.width * scale + pad * 2);
  const height = Math.max(size.height, layout.height * scale + pad * 2);
  const ox = (width - layout.width * scale) / 2;
  const oy = (height - layout.height * scale) / 2;
  const mapBox = (box: MermaidLayoutBox): MermaidLayoutBox => ({
    x: ox + box.x * scale,
    y: oy + box.y * scale,
    w: Math.max(24, box.w * scale),
    h: Math.max(18, box.h * scale),
  });
  return {
    width,
    height,
    nodes: Object.fromEntries(Object.entries(layout.nodes).map(([id, box]) => [id, mapBox(box)])),
    subgraphs: Object.fromEntries(Object.entries(layout.subgraphs).map(([id, box]) => [id, mapBox(box)])),
  };
}

function boxesFromLayout(
  graph: MermaidGraph,
  size: CanvasSize,
  layout?: MermaidLayout,
): {
  nodes: Map<string, MermaidLayoutBox>;
  subgraphs: Map<string, MermaidLayoutBox>;
} {
  if (layout && Object.keys(layout.nodes).length) {
    const fitted = fitLayout(layout, size);
    const nodes = new Map<string, MermaidLayoutBox>();
    for (const node of graph.nodes) {
      const box = fitted.nodes[node.id];
      if (box) nodes.set(node.id, box);
    }
    if (nodes.size === graph.nodes.length) {
      return {
        nodes,
        subgraphs: new Map(Object.entries(fitted.subgraphs)),
      };
    }
  }
  const placed = fitPlacedBoxes(layoutGraph(graph, size), size);
  const nodes = new Map<string, MermaidLayoutBox>();
  for (const [id, box] of placed) nodes.set(id, { x: box.x, y: box.y, w: box.w, h: box.h });
  const subgraphs = new Map<string, MermaidLayoutBox>();
  const subgraphBox = (id: string): MermaidLayoutBox | null => {
    const cached = subgraphs.get(id);
    if (cached) return cached;
    const boxes: MermaidLayoutBox[] = [];
    for (const node of graph.nodes) {
      if (node.parentId !== id) continue;
      const box = nodes.get(node.id);
      if (box) boxes.push(box);
    }
    for (const child of graph.subgraphs) {
      if (child.parentId !== id) continue;
      const box = subgraphBox(child.id);
      if (box) boxes.push(box);
    }
    if (!boxes.length) return null;
    const left = Math.min(...boxes.map((box) => box.x)) - 24;
    const top = Math.min(...boxes.map((box) => box.y)) - 32;
    const right = Math.max(...boxes.map((box) => box.x + box.w)) + 24;
    const bottom = Math.max(...boxes.map((box) => box.y + box.h)) + 20;
    const box = { x: left, y: top, w: right - left, h: bottom - top };
    subgraphs.set(id, box);
    return box;
  };
  for (const subgraph of graph.subgraphs) subgraphBox(subgraph.id);
  return { nodes, subgraphs };
}

function fitPlacedBoxes(
  placed: Map<string, { x: number; y: number; w: number; h: number }>,
  size: CanvasSize,
): Map<string, { x: number; y: number; w: number; h: number }> {
  if (!placed.size) return placed;
  const boxes = [...placed.values()];
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.w));
  const bottom = Math.max(...boxes.map((box) => box.y + box.h));
  const fitted = fitLayout(
    {
      nodes: Object.fromEntries([...placed.entries()].map(([id, box]) => [id, { x: box.x - left, y: box.y - top, w: box.w, h: box.h }])),
      subgraphs: {},
      width: Math.max(1, right - left),
      height: Math.max(1, bottom - top),
    },
    size,
  );
  return new Map(Object.entries(fitted.nodes).map(([id, box]) => [id, { x: box.x, y: box.y, w: box.w, h: box.h }]));
}

function layoutGraph(graph: MermaidGraph, size: CanvasSize): Map<string, { x: number; y: number; w: number; h: number }> {
  const outgoing = new Map<string, string[]>();
  const indeg = new Map<string, number>();
  for (const node of graph.nodes) {
    outgoing.set(node.id, []);
    indeg.set(node.id, 0);
  }
  for (const edge of graph.edges) {
    outgoing.get(edge.from)?.push(edge.to);
    indeg.set(edge.to, (indeg.get(edge.to) ?? 0) + 1);
  }
  const rank = new Map<string, number>();
  const queue = graph.nodes.filter((n) => (indeg.get(n.id) ?? 0) === 0).map((n) => n.id);
  if (!queue.length && graph.nodes[0]) queue.push(graph.nodes[0].id);
  for (const id of queue) rank.set(id, 0);
  const seen = new Set(queue);
  while (queue.length) {
    const id = queue.shift()!;
    const r = rank.get(id) ?? 0;
    for (const next of outgoing.get(id) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      rank.set(next, r + 1);
      queue.push(next);
    }
  }
  for (const node of graph.nodes) {
    if (!rank.has(node.id)) rank.set(node.id, 0);
  }
  const layers = new Map<number, string[]>();
  for (const node of graph.nodes) {
    const r = rank.get(node.id) ?? 0;
    const list = layers.get(r) ?? [];
    list.push(node.id);
    layers.set(r, list);
  }
  const horizontal = graph.direction === "LR" || graph.direction === "RL";
  const placed = new Map<string, { x: number; y: number; w: number; h: number }>();
  const ranks = [...layers.keys()].sort((a, b) => a - b);
  if (graph.direction === "BT" || graph.direction === "RL") ranks.reverse();
  const gap = 48;
  const rankGap = 88;
  let cursor = 64;
  for (const r of ranks) {
    const ids = layers.get(r) ?? [];
    const boxes = ids.map((id) => {
      const node = graph.nodes.find((n) => n.id === id)!;
      return { id, ...mermaidNodeSize(node.shape, node.label) };
    });
    if (horizontal) {
      const rankW = Math.max(...boxes.map((box) => box.w), 0);
      const total = boxes.reduce((sum, box) => sum + box.h, 0) + Math.max(0, boxes.length - 1) * gap;
      let y = Math.max(48, (size.height - total) / 2);
      for (const box of boxes) {
        placed.set(box.id, { x: cursor + (rankW - box.w) / 2, y, w: box.w, h: box.h });
        y += box.h + gap;
      }
      cursor += rankW + rankGap;
    } else {
      const rankH = Math.max(...boxes.map((box) => box.h), 0);
      const total = boxes.reduce((sum, box) => sum + box.w, 0) + Math.max(0, boxes.length - 1) * gap;
      let x = Math.max(48, (size.width - total) / 2);
      for (const box of boxes) {
        placed.set(box.id, { x, y: cursor + (rankH - box.h) / 2, w: box.w, h: box.h });
        x += box.w + gap;
      }
      cursor += rankH + rankGap;
    }
  }
  return placed;
}

function shapeObject(shape: MermaidShape, w: number, h: number): FabricObj {
  const fill = "#eef2ff";
  const stroke = "#4338ca";
  if (shape === "circle") {
    return {
      type: "Circle",
      originX: "left",
      originY: "top",
      left: 0,
      top: 0,
      radius: Math.min(w, h) / 2,
      fill,
      stroke,
      strokeWidth: 2,
    };
  }
  if (shape === "diamond" || shape === "hexagon") {
    const cx = w / 2;
    const cy = h / 2;
    const sides = shape === "diamond" ? 4 : 6;
    const start = shape === "diamond" ? 0 : -Math.PI / 2;
    const points = Array.from({ length: sides }, (_, i) => {
      const a = start + (Math.PI * 2 * i) / sides;
      return { x: cx + (w / 2) * Math.cos(a), y: cy + (h / 2) * Math.sin(a) };
    });
    return {
      type: "Polygon",
      originX: "left",
      originY: "top",
      left: 0,
      top: 0,
      points,
      fill,
      stroke,
      strokeWidth: 2,
    };
  }
  const radius = shape === "stadium" || shape === "round" || shape === "cylinder" ? Math.min(h / 2, 28) : 8;
  return {
    type: "Rect",
    originX: "left",
    originY: "top",
    left: 0,
    top: 0,
    width: w,
    height: h,
    rx: radius,
    ry: radius,
    fill,
    stroke,
    strokeWidth: 2,
  };
}

export function edgeEnds(
  from: { x: number; y: number; w: number; h: number },
  to: { x: number; y: number; w: number; h: number },
  direction: MermaidDirection,
): { start: { x: number; y: number }; end: { x: number; y: number } } {
  const fromCx = from.x + from.w / 2;
  const fromCy = from.y + from.h / 2;
  const toCx = to.x + to.w / 2;
  const toCy = to.y + to.h / 2;
  const reverse =
    (direction === "TD" || direction === "TB") && toCy < fromCy
    || direction === "BT" && toCy > fromCy
    || direction === "LR" && toCx < fromCx
    || direction === "RL" && toCx > fromCx;
  const flow = reverse
    ? direction === "LR" ? "RL" : direction === "RL" ? "LR" : direction === "BT" ? "TD" : "BT"
    : direction;
  if (flow === "LR") {
    return {
      start: { x: from.x + from.w, y: fromCy },
      end: { x: to.x, y: toCy },
    };
  }
  if (flow === "RL") {
    return {
      start: { x: from.x, y: fromCy },
      end: { x: to.x + to.w, y: toCy },
    };
  }
  if (flow === "BT") {
    return {
      start: { x: fromCx, y: from.y },
      end: { x: toCx, y: to.y + to.h },
    };
  }
  return {
    start: { x: fromCx, y: from.y + from.h },
    end: { x: toCx, y: to.y },
  };
}

export function canvasJsonFromGraph(
  graph: MermaidGraph,
  size: CanvasSize = { width: 1600, height: 900 },
  layout?: MermaidLayout,
): string {
  const placed = boxesFromLayout(graph, size, layout);
  const objects: FabricObj[] = [];
  for (const subgraph of graph.subgraphs) {
    const box = placed.subgraphs.get(subgraph.id);
    if (!box) continue;
    objects.push(
      ...subgraphFabricJson({
        id: subgraph.id,
        label: subgraph.label,
        left: box.x,
        top: box.y,
        width: box.w,
        height: box.h,
        parentId: subgraph.parentId,
      }),
    );
  }
  for (const node of graph.nodes) {
    const box = placed.nodes.get(node.id);
    if (!box) continue;
    objects.push(
      mermaidNodeFabricJson({
        id: node.id,
        label: node.label,
        shape: node.shape,
        left: box.x,
        top: box.y,
        width: box.w,
        height: box.h,
        parentId: node.parentId,
      }),
    );
  }
  const usedIds = new Set<string>([
    ...graph.nodes.map((node) => node.id),
    ...graph.subgraphs.flatMap((subgraph) => [subgraph.id, `${subgraph.id}_label`]),
  ]);
  for (const edge of graph.edges) {
    const from = placed.nodes.get(edge.from);
    const to = placed.nodes.get(edge.to);
    if (!from || !to) continue;
    const { start, end } = edgeEnds(from, to, graph.direction);
    const edgeId = allocateMermaidId("edge", usedIds);
    objects.push({
      type: "Path",
      originX: "left",
      originY: "top",
      _isConnector: true,
      _from: edge.from,
      _to: edge.to,
      _edgeLabel: edge.label || "",
      _connector: {
        kind: "arrow",
        start,
        end,
        startHead: "none",
        endHead: edgeHasArrow(edge) ? "arrow" : "none",
        dash: edge.kind === "dotted" ? "dashed" : "solid",
      },
      stroke: "#334155",
      strokeWidth: edge.kind === "thick" ? 4 : 2,
      fill: "",
      _id: edgeId,
    });
    if (edge.label) {
      const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
      const width = Math.max(56, Math.min(180, edge.label.length * 7 + 16));
      objects.push({
        type: "Textbox",
        originX: "left",
        originY: "top",
        left: mid.x - width / 2,
        top: mid.y - 10,
        width,
        text: edge.label,
        fontSize: 12,
        fontFamily: "Inter",
        fontWeight: "500",
        fill: "#334155",
        textAlign: "center",
        backgroundColor: "#f8fafc",
        _id: `${edgeId}_label`,
        _edgeLabelFor: edgeId,
        _mermaidLabel: edge.label,
      });
    }
  }
  return JSON.stringify({
    version: "6.0.0",
    background: "#f8fafc",
    objects,
    _mermaid: {
      type: "flowchart",
      direction: normalizeMermaidDirection(graph.direction),
    } satisfies CanvasMermaidSettings,
  });
}

export function canvasJsonFromMermaid(
  source: string,
  size: CanvasSize = { width: 1600, height: 900 },
  layout?: MermaidLayout,
): string {
  return canvasJsonFromGraph(parseMermaidFlowchart(source), size, layout);
}

export function canvasSizeForMermaidJson(json: string, min: CanvasSize): CanvasSize {
  try {
    const parsed = JSON.parse(json) as {
      objects?: Array<{ left?: number; top?: number; width?: number; height?: number; scaleX?: number; scaleY?: number }>;
    };
    let right = 0;
    let bottom = 0;
    for (const obj of parsed.objects ?? []) {
      const w = (Number(obj.width) || 0) * (Number(obj.scaleX) || 1);
      const h = (Number(obj.height) || 0) * (Number(obj.scaleY) || 1);
      right = Math.max(right, (Number(obj.left) || 0) + w);
      bottom = Math.max(bottom, (Number(obj.top) || 0) + h);
    }
    return {
      width: Math.max(min.width, Math.ceil(right + 24)),
      height: Math.max(min.height, Math.ceil(bottom + 24)),
    };
  } catch {
    return min;
  }
}

function objId(obj: FabricObj): string {
  return typeof obj._id === "string" ? obj._id : "";
}

function objBox(obj: FabricObj): { x: number; y: number; w: number; h: number } {
  const x = Number(obj.left) || 0;
  const y = Number(obj.top) || 0;
  const scaleX = Number(obj.scaleX) || 1;
  const scaleY = Number(obj.scaleY) || 1;
  const rawW = Number(obj.width) || (Number(obj.radius) ? Number(obj.radius) * 2 : 0);
  const rawH = Number(obj.height) || (Number(obj.radius) ? Number(obj.radius) * 2 : 0);
  return { x, y, w: (rawW || 120) * scaleX, h: (rawH || 64) * scaleY };
}

function contains(box: { x: number; y: number; w: number; h: number }, pt: { x: number; y: number }, pad = 28): boolean {
  return pt.x >= box.x - pad && pt.x <= box.x + box.w + pad && pt.y >= box.y - pad && pt.y <= box.y + box.h + pad;
}

function innermostSubgraphId(objects: FabricObj[], point: { x: number; y: number }): string {
  let best: { id: string; area: number } | null = null;
  walkObjects(objects, (obj) => {
    if (obj._mermaidSubgraph !== true || String(obj.type || "").toLowerCase() !== "rect") return;
    const box = objBox(obj);
    if (!contains(box, point, 0)) return;
    const id = objId(obj);
    if (!id) return;
    const area = Math.max(1, box.w * box.h);
    if (!best || area < best.area) best = { id, area };
  });
  return best?.id ?? "";
}

function liveLabel(raw: string): string {
  return raw.replace(/\r\n/g, "\n");
}

function labelOf(obj: FabricObj): string {
  if (typeof obj._mermaidLabel === "string" && obj._mermaidLabel.trim()) return liveLabel(obj._mermaidLabel);
  if (typeof obj.text === "string" && obj.text.trim()) return liveLabel(obj.text);
  const kids = Array.isArray(obj.objects) ? (obj.objects as FabricObj[]) : [];
  for (const kid of kids) {
    if (typeof kid.text === "string" && kid.text.trim()) return liveLabel(kid.text);
  }
  if (typeof obj._elementName === "string" && obj._elementName.trim()) return liveLabel(obj._elementName);
  return objId(obj) || "Node";
}

function shapeOf(obj: FabricObj): MermaidShape {
  const stored = typeof obj._shapeKind === "string" ? obj._shapeKind : "";
  if (stored in SHAPE_WRAP) return stored as MermaidShape;
  const type = String(obj.type || "").toLowerCase();
  if (type === "circle") return "circle";
  if (type === "polygon") {
    const pts = Array.isArray(obj.points) ? obj.points.length : 0;
    if (pts === 4) return "diamond";
    if (pts === 6) return "hexagon";
  }
  const rx = Number(obj.rx) || Number(obj._cornerRadius) || 0;
  if (rx >= 24) return "stadium";
  if (rx >= 12) return "round";
  return "rect";
}

function walkObjects(objects: FabricObj[], visit: (obj: FabricObj) => void) {
  for (const obj of objects) {
    visit(obj);
    if (String(obj.type).toLowerCase() === "group" && Array.isArray(obj.objects) && !obj._mermaidNode) {
      walkObjects(obj.objects as FabricObj[], visit);
    }
  }
}

function edgeKindFromConnector(obj: FabricObj): { kind: MermaidEdgeKind; arrow: boolean } {
  const spec = (obj._connector ?? {}) as { dash?: string; endHead?: string; kind?: string };
  const arrow = !(spec.endHead === "none" || spec.kind === "line");
  if (spec.dash === "dashed" || spec.dash === "dotted") return { kind: "dotted", arrow };
  if ((Number(obj.strokeWidth) || 0) >= 4) return { kind: "thick", arrow };
  if (!arrow) return { kind: "line", arrow: false };
  return { kind: "arrow", arrow: true };
}

function rawBinding(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function readCanvasMermaidSettings(parsed: { _mermaid?: unknown } | null | undefined): CanvasMermaidSettings | null {
  const raw = parsed?._mermaid;
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as { type?: unknown; direction?: unknown; autonumber?: unknown };
  if (rec.type === "sequence") {
    return { type: "sequence", autonumber: rec.autonumber === true };
  }
  return { type: "flowchart", direction: normalizeMermaidDirection(rec.direction) };
}

export function inferMermaidDirection(objects: FabricObj[]): MermaidDirection {
  let dx = 0;
  let dy = 0;
  let n = 0;
  walkObjects(objects, (obj) => {
    if (!obj._isConnector) return;
    const spec = (obj._connector ?? {}) as { start?: { x: number; y: number }; end?: { x: number; y: number } };
    if (!spec.start || !spec.end) return;
    dx += spec.end.x - spec.start.x;
    dy += spec.end.y - spec.start.y;
    n += 1;
  });
  if (!n) return "TD";
  if (Math.abs(dx) > Math.abs(dy)) return dx >= 0 ? "LR" : "RL";
  return dy >= 0 ? "TD" : "BT";
}

export function canvasMermaidSettingsFromJson(canvasJson: string): CanvasMermaidSettings | null {
  let parsed: { objects?: FabricObj[]; _mermaid?: unknown } = {};
  try {
    parsed = JSON.parse(canvasJson || "{}") as { objects?: FabricObj[]; _mermaid?: unknown };
  } catch {
    return null;
  }
  const stored = readCanvasMermaidSettings(parsed);
  const objects = Array.isArray(parsed.objects) ? parsed.objects : [];
  const sequenceObjects = objects.some(
    (obj) => obj._seqRole === "participant" || obj._seqRole === "actor" || typeof obj._seqLifeline === "string",
  );
  if (sequenceObjects) {
    return {
      type: "sequence",
      autonumber: stored?.type === "sequence" ? stored.autonumber === true : false,
    };
  }
  if (stored) return stored;
  const hasNode = objects.some((obj) => obj._mermaidNode === true);
  if (!hasNode) return null;
  return { type: "flowchart", direction: inferMermaidDirection(objects) };
}

export function attachCanvasMermaidSettings(json: string, settings: CanvasMermaidSettings): string {
  try {
    const data = JSON.parse(json || "{}") as Record<string, unknown>;
    data._mermaid =
      settings.type === "sequence"
        ? { type: "sequence", autonumber: settings.autonumber === true }
        : { type: "flowchart", direction: normalizeMermaidDirection(settings.direction) };
    return JSON.stringify(data);
  } catch {
    return json;
  }
}

export function mermaidFromCanvasJson(canvasJson: string): { source: string; warnings: string[]; graph: MermaidGraph } {
  let parsed: { objects?: FabricObj[]; _mermaid?: unknown } = {};
  try {
    parsed = JSON.parse(canvasJson || "{}") as { objects?: FabricObj[]; _mermaid?: unknown };
  } catch {
    parsed = {};
  }
  const objects = Array.isArray(parsed.objects) ? parsed.objects : [];
  const warnings: string[] = [];
  const nodes: MermaidNode[] = [];
  const subgraphs: MermaidSubgraph[] = [];
  const boxes = new Map<string, { x: number; y: number; w: number; h: number }>();
  const used = new Set<string>();

  const rawToExport = new Map<string, string>();
  const subgraphRawToExport = new Map<string, string>();

  walkObjects(objects, (obj) => {
    if (obj._mermaidSubgraph === true && String(obj.type || "").toLowerCase() === "rect") {
      const raw = objId(obj) || `subgraph_${subgraphs.length + 1}`;
      const id = allocateMermaidId(raw, used);
      subgraphRawToExport.set(raw, id);
      const label = typeof obj._mermaidLabel === "string" && obj._mermaidLabel.trim()
        ? liveLabel(obj._mermaidLabel)
        : id;
      const parentRaw = typeof obj._mermaidParent === "string" ? obj._mermaidParent.trim() : "";
      subgraphs.push({ id, label, parentId: parentRaw || undefined });
    }
  });
  for (const subgraph of subgraphs) {
    if (!subgraph.parentId) continue;
    subgraph.parentId = subgraphRawToExport.get(subgraph.parentId) || allocateMermaidId(subgraph.parentId, used);
  }

  walkObjects(objects, (obj) => {
    if (obj._isConnector || obj._isBalloon || obj._isBgImage || obj._mermaidSubgraph || obj._edgeLabelFor) return;
    const type = String(obj.type || "").toLowerCase();
    if (type === "textbox" || type === "i-text" || type === "text") return;
    if (type === "image") {
      warnings.push(`Skipped image ${objId(obj) || "image"}`);
      return;
    }
    const mermaidNode = obj._mermaidNode === true || typeof obj._shapeKind === "string";
    if (!mermaidNode) return;
    const raw = objId(obj) || `node_${nodes.length + 1}`;
    const id = allocateMermaidId(raw, used);
    rawToExport.set(raw, id);
    const parentRaw = typeof obj._mermaidParent === "string" ? obj._mermaidParent.trim() : "";
    const box = objBox(obj);
    const inferredParent = parentRaw
      ? ""
      : innermostSubgraphId(objects, { x: box.x + box.w / 2, y: box.y + box.h / 2 });
    const parentKey = parentRaw || inferredParent;
    const parentId = parentKey
      ? subgraphRawToExport.get(parentKey) || rawToExport.get(parentKey) || allocateMermaidId(parentKey, used)
      : undefined;
    nodes.push({ id, label: labelOf(obj), shape: shapeOf(obj), parentId });
    boxes.set(id, box);
  });

  const resolveEndpoint = (raw: string): string => {
    if (!raw) return "";
    return rawToExport.get(raw) || "";
  };

  const edges: MermaidEdge[] = [];
  walkObjects(objects, (obj) => {
    if (!obj._isConnector) return;
    const spec = (obj._connector ?? {}) as { start?: { x: number; y: number }; end?: { x: number; y: number } };
    let from = resolveEndpoint(rawBinding(obj._from));
    let to = resolveEndpoint(rawBinding(obj._to));
    if (!from && spec.start) {
      from = [...boxes.entries()].find(([, box]) => contains(box, spec.start!))?.[0] ?? "";
    }
    if (!to && spec.end) {
      to = [...boxes.entries()].find(([, box]) => contains(box, spec.end!))?.[0] ?? "";
    }
    if (!from || !to || !boxes.has(from) || !boxes.has(to)) {
      warnings.push(`Skipped unbound connector ${objId(obj) || ""}`.trim());
      return;
    }
    const style = edgeKindFromConnector(obj);
    edges.push({
      from,
      to,
      label: typeof obj._edgeLabel === "string" && obj._edgeLabel.trim()
        ? liveLabel(obj._edgeLabel)
        : undefined,
      kind: style.kind,
      arrow: style.arrow,
    });
  });

  const stored = readCanvasMermaidSettings(parsed);
  const graph: MermaidGraph = {
    type: "flowchart",
    direction: stored?.direction ?? inferMermaidDirection(objects),
    nodes,
    edges,
    subgraphs,
  };
  return { source: serializeMermaidFlowchart(graph), warnings, graph };
}

export function looksLikeDiagramCanvas(canvasJson: string): boolean {
  const { graph } = mermaidFromCanvasJson(canvasJson);
  return graph.nodes.length > 0;
}
