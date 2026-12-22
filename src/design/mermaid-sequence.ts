/** Sequence-diagram Mermaid parse, serialize, and Fabric canvas projection. */

import {
  mermaidDisplayLabel,
  sanitizeMermaidId,
  type CanvasSize,
  type MermaidLayoutBox,
} from "./mermaid";

export type SequenceParticipantKind = "participant" | "actor";

export type SequenceArrow =
  | "->>"
  | "-->>"
  | "->"
  | "-->"
  | "-x"
  | "--x"
  | "-)"
  | "--)";

export type SequenceNotePlace = "left of" | "right of" | "over";

export type SequenceFragmentKind = "loop" | "alt" | "opt" | "par" | "critical" | "break";

export type SequenceParticipant = {
  id: string;
  label: string;
  kind: SequenceParticipantKind;
};

export type SequenceMessage = {
  from: string;
  to: string;
  text: string;
  arrow: SequenceArrow;
};

export type SequenceNote = {
  place: SequenceNotePlace;
  actors: string[];
  text: string;
};

export type SequenceFragment = {
  kind: SequenceFragmentKind;
  label: string;
  start: number;
  end: number;
  branches: Array<{ label: string; start: number }>;
};

export type SequenceGraph = {
  type: "sequence";
  autonumber: boolean;
  participants: SequenceParticipant[];
  messages: SequenceMessage[];
  notes: Array<SequenceNote & { at: number }>;
  fragments: SequenceFragment[];
};

export type SequenceLayout = {
  participants: Record<string, MermaidLayoutBox>;
  participantBoxes?: MermaidLayoutBox[];
  messages: MermaidLayoutBox[];
  notes: MermaidLayoutBox[];
  fragments: MermaidLayoutBox[];
  width: number;
  height: number;
};

type FabricObj = Record<string, unknown>;

const ARROWS: SequenceArrow[] = ["-->>", "->>", "-->", "->", "--x", "-x", "--)", "-)"];

export function defaultSequenceSource(): string {
  return [
    "sequenceDiagram",
    "  participant A as Client",
    "  participant B as Service",
    "  A->>B: Request",
    "  B-->>A: Response",
  ].join("\n");
}

function decodeSeqText(text: string): string {
  return text
    .replace(/#59;/g, ";")
    .replace(/#quot;/g, "\"")
    .replace(/<br\s*\/?>/gi, "\n")
    .trim();
}

function encodeSeqText(text: string): string {
  return text.replace(/;/g, "#59;").replace(/\n/g, "<br/>");
}

function stripComments(text: string): string {
  return text
    .split("\n")
    .filter((line) => !/^\s*%%/.test(line))
    .join("\n");
}

function rememberParticipant(
  participants: Map<string, SequenceParticipant>,
  id: string,
  label?: string,
  kind: SequenceParticipantKind = "participant",
) {
  const clean = sanitizeMermaidId(id);
  const prev = participants.get(clean);
  if (!prev) {
    participants.set(clean, { id: clean, label: label || id, kind });
    return clean;
  }
  if (label && prev.label === prev.id) participants.set(clean, { ...prev, label, kind: kind || prev.kind });
  return clean;
}

export function parseMermaidSequence(text: string): SequenceGraph {
  const cleaned = stripComments(text).trim();
  const lines = cleaned.split("\n").map((line) => line.trim()).filter(Boolean);
  const header = lines[0] || "";
  if (!/^sequenceDiagram\b/i.test(header) && cleaned) {
    throw new Error("Mermaid sequence diagram must start with sequenceDiagram");
  }
  const body = /^sequenceDiagram\b/i.test(header) ? lines.slice(1) : lines;
  const participants = new Map<string, SequenceParticipant>();
  const messages: SequenceMessage[] = [];
  const notes: Array<SequenceNote & { at: number }> = [];
  const fragments: SequenceFragment[] = [];
  const stack: SequenceFragment[] = [];
  let autonumber = false;

  for (const line of body) {
    if (/^autonumber\b/i.test(line)) {
      autonumber = true;
      continue;
    }
    const participant = line.match(/^(participant|actor)\s+([A-Za-z][\w]*)(?:\s+as\s+(.+))?$/i);
    if (participant) {
      rememberParticipant(
        participants,
        participant[2],
        participant[3] ? decodeSeqText(participant[3]) : participant[2],
        participant[1].toLowerCase() === "actor" ? "actor" : "participant",
      );
      continue;
    }
    const note = line.match(/^Note\s+(left of|right of|over)\s+([A-Za-z][\w]*)(?:\s*,\s*([A-Za-z][\w]*))?\s*:\s*(.*)$/i);
    if (note) {
      const actors = [rememberParticipant(participants, note[2])];
      if (note[3]) actors.push(rememberParticipant(participants, note[3]));
      notes.push({
        place: note[1].toLowerCase() as SequenceNotePlace,
        actors,
        text: decodeSeqText(note[4] || ""),
        at: messages.length,
      });
      continue;
    }
    const fragment = line.match(/^(loop|alt|opt|par|critical|break)\b\s*(.*)$/i);
    if (fragment) {
      const next: SequenceFragment = {
        kind: fragment[1].toLowerCase() as SequenceFragmentKind,
        label: decodeSeqText(fragment[2] || ""),
        start: messages.length,
        end: messages.length,
        branches: [],
      };
      fragments.push(next);
      stack.push(next);
      continue;
    }
    const branch = line.match(/^(else|and)\b\s*(.*)$/i);
    if (branch && stack.length) {
      stack[stack.length - 1].branches.push({
        label: decodeSeqText(branch[2] || branch[1]),
        start: messages.length,
      });
      continue;
    }
    if (/^end$/i.test(line)) {
      const open = stack.pop();
      if (open) open.end = messages.length;
      continue;
    }
    if (/^(activate|deactivate|title|accTitle|accDescr)\b/i.test(line)) continue;

    const arrow = ARROWS.find((token) => line.includes(token));
    if (!arrow) continue;
    const split = line.indexOf(arrow);
    const from = line.slice(0, split).trim();
    const rest = line.slice(split + arrow.length);
    const colon = rest.indexOf(":");
    const to = (colon >= 0 ? rest.slice(0, colon) : rest).trim();
    if (!/^[A-Za-z][\w]*$/.test(from) || !/^[A-Za-z][\w]*$/.test(to)) continue;
    messages.push({
      from: rememberParticipant(participants, from),
      to: rememberParticipant(participants, to),
      text: decodeSeqText(colon >= 0 ? rest.slice(colon + 1) : ""),
      arrow,
    });
  }

  while (stack.length) {
    const open = stack.pop();
    if (open) open.end = messages.length;
  }

  return {
    type: "sequence",
    autonumber,
    participants: [...participants.values()],
    messages,
    notes,
    fragments,
  };
}

export function serializeMermaidSequence(graph: SequenceGraph): string {
  const lines = ["sequenceDiagram"];
  if (graph.autonumber) lines.push("  autonumber");
  for (const participant of graph.participants) {
    const keyword = participant.kind === "actor" ? "actor" : "participant";
    const label = participant.label && participant.label !== participant.id
      ? ` as ${encodeSeqText(participant.label)}`
      : "";
    lines.push(`  ${keyword} ${participant.id}${label}`);
  }
  if (graph.participants.length) lines.push("");

  const notesByAt = new Map<number, Array<SequenceNote & { at: number }>>();
  for (const note of graph.notes) {
    const list = notesByAt.get(note.at) ?? [];
    list.push(note);
    notesByAt.set(note.at, list);
  }
  const fragmentsStarting = new Map<number, SequenceFragment[]>();
  for (const fragment of graph.fragments) {
    const list = fragmentsStarting.get(fragment.start) ?? [];
    list.push(fragment);
    fragmentsStarting.set(fragment.start, list);
  }

  const emitNotes = (at: number, indent: string) => {
    for (const note of notesByAt.get(at) ?? []) {
      const actors = note.actors.join(",");
      lines.push(`${indent}Note ${note.place} ${actors}: ${encodeSeqText(note.text)}`);
    }
  };

  const emitRange = (start: number, end: number, indent: string) => {
    let i = start;
    emitNotes(i, indent);
    while (i < end) {
      const opening = (fragmentsStarting.get(i) ?? []).filter(
        (fragment) =>
          fragment.start >= start &&
          fragment.end <= end &&
          !(fragment.start === start && fragment.end === end),
      );
      if (opening.length) {
        const fragment = opening[0];
        lines.push(`${indent}${fragment.kind}${fragment.label ? ` ${encodeSeqText(fragment.label)}` : ""}`);
        let cursor = fragment.start;
        for (const branch of fragment.branches) {
          emitRange(cursor, branch.start, `${indent}  `);
          const token = fragment.kind === "par" ? "and" : "else";
          lines.push(`${indent}${token}${branch.label ? ` ${encodeSeqText(branch.label)}` : ""}`);
          cursor = branch.start;
        }
        emitRange(cursor, fragment.end, `${indent}  `);
        lines.push(`${indent}end`);
        i = fragment.end;
        emitNotes(i, indent);
        continue;
      }
      const message = graph.messages[i];
      if (message) {
        const text = message.text ? `: ${encodeSeqText(message.text)}` : "";
        lines.push(`${indent}${message.from}${message.arrow}${message.to}${text}`);
      }
      i += 1;
      emitNotes(i, indent);
    }
  };

  emitRange(0, graph.messages.length, "  ");
  return lines.join("\n");
}

function mapBox(
  box: MermaidLayoutBox,
  scaleX: number,
  scaleY: number,
  ox: number,
  oy: number,
): MermaidLayoutBox {
  return {
    x: ox + box.x * scaleX,
    y: oy + box.y * scaleY,
    w: Math.max(48, box.w * scaleX),
    h: Math.max(24, box.h * scaleY),
  };
}

function fitSequenceLayout(layout: SequenceLayout, size: CanvasSize): SequenceLayout {
  const pad = 24;
  const width = Math.max(size.width, layout.width + pad * 2);
  const height = Math.max(size.height, layout.height + pad * 2);
  const ox = (width - layout.width) / 2;
  const oy = pad;
  return {
    width,
    height,
    participants: Object.fromEntries(
      Object.entries(layout.participants).map(([id, box]) => [id, mapBox(box, 1, 1, ox, oy)]),
    ),
    participantBoxes: (layout.participantBoxes ?? []).map((box) => mapBox(box, 1, 1, ox, oy)),
    messages: layout.messages.map((box) => mapBox(box, 1, 1, ox, oy)),
    notes: layout.notes.map((box) => mapBox(box, 1, 1, ox, oy)),
    fragments: layout.fragments.map((box) => mapBox(box, 1, 1, ox, oy)),
  };
}

function participantBox(
  index: number,
  count: number,
  size: CanvasSize,
): MermaidLayoutBox {
  const width = Math.max(56, Math.min(180, (size.width - 48) / Math.max(count, 1) - 12));
  const gap = count > 1 ? Math.max(8, (size.width - 48 - width * count) / (count - 1)) : 0;
  return {
    x: 24 + index * (width + gap),
    y: 28,
    w: width,
    h: 52,
  };
}

function fallbackLayout(graph: SequenceGraph, size: CanvasSize): SequenceLayout {
  const participants: Record<string, MermaidLayoutBox> = {};
  graph.participants.forEach((participant, index) => {
    participants[participant.id] = participantBox(index, graph.participants.length, size);
  });
  const messages = graph.messages.map((_, index) => ({
    x: 40,
    y: 120 + index * 48,
    w: size.width - 80,
    h: 28,
  }));
  const notes = graph.notes.map((note, index) => {
    const actor = participants[note.actors[0]] ?? { x: 40, y: 36, w: 140, h: 52 };
    const y = 120 + Math.max(0, note.at - 1) * 48;
    return { x: actor.x, y, w: Math.max(140, actor.w), h: 44 + index * 0 };
  });
  const fragments = graph.fragments.map((fragment) => {
    const top = 108 + fragment.start * 48;
    const bottom = 120 + Math.max(fragment.start + 1, fragment.end) * 48;
    return { x: 24, y: top, w: size.width - 48, h: Math.max(56, bottom - top) };
  });
  return {
    participants,
    messages,
    notes,
    fragments,
    width: size.width,
    height: Math.max(size.height, 160 + graph.messages.length * 48),
  };
}

function participantFabric(opts: {
  id: string;
  label: string;
  kind: SequenceParticipantKind;
  box: MermaidLayoutBox;
}): FabricObj {
  return {
    type: "Group",
    originX: "left",
    originY: "top",
    left: opts.box.x,
    top: opts.box.y,
    width: opts.box.w,
    height: opts.box.h,
    _id: opts.id,
    _mermaidNode: true,
    _mermaidLabel: opts.label,
    _seqRole: opts.kind,
    _shapeKind: opts.kind === "actor" ? "round" : "rect",
    objects: [
      {
        type: "Rect",
        originX: "left",
        originY: "top",
        left: 0,
        top: 0,
        width: opts.box.w,
        height: opts.box.h,
        rx: opts.kind === "actor" ? 18 : 6,
        ry: opts.kind === "actor" ? 18 : 6,
        fill: "#eef2ff",
        stroke: "#4338ca",
        strokeWidth: 2,
      },
      {
        type: "Textbox",
        originX: "left",
        originY: "top",
        left: 10,
        top: Math.max(8, (opts.box.h - 18) / 2),
        width: Math.max(40, opts.box.w - 20),
        text: mermaidDisplayLabel(opts.label, opts.box.w, opts.box.h),
        fontSize: 13,
        fontFamily: "Inter",
        fontWeight: "600",
        fill: "#1e1b4b",
        textAlign: "center",
      },
    ],
  };
}

export function canvasJsonFromSequence(
  source: string,
  size: CanvasSize = { width: 1600, height: 900 },
  layout?: SequenceLayout,
): string {
  const graph = parseMermaidSequence(source);
  const placed = layout?.participantBoxes?.length || Object.keys(layout?.participants ?? {}).length
    ? fitSequenceLayout(layout as SequenceLayout, size)
    : fallbackLayout(graph, size);
  const objects: FabricObj[] = [];
  const boxes = new Map<string, MermaidLayoutBox>();

  for (const fragment of graph.fragments) {
    const box = placed.fragments[graph.fragments.indexOf(fragment)];
    if (!box) continue;
    objects.push({
      type: "Rect",
      originX: "left",
      originY: "top",
      left: box.x,
      top: box.y,
      width: box.w,
      height: box.h,
      fill: "rgba(241,245,249,0.55)",
      stroke: "#94a3b8",
      strokeWidth: 1.5,
      strokeDashArray: [6, 4],
      _id: `frag_${graph.fragments.indexOf(fragment) + 1}`,
      _seqFragment: true,
      _seqFragmentKind: fragment.kind,
      _seqFragmentLabel: fragment.label,
      _seqFragmentStart: fragment.start,
      _seqFragmentEnd: fragment.end,
      _seqFragmentBranches: JSON.stringify(fragment.branches),
    });
    objects.push({
      type: "Textbox",
      originX: "left",
      originY: "top",
      left: box.x + 8,
      top: box.y + 6,
      width: Math.max(80, box.w - 16),
      text: fragment.label ? `${fragment.kind} ${fragment.label}` : fragment.kind,
      fontSize: 12,
      fontFamily: "Inter",
      fontWeight: "600",
      fill: "#334155",
      _id: `frag_${graph.fragments.indexOf(fragment) + 1}_label`,
      _seqFragmentLabelFor: `frag_${graph.fragments.indexOf(fragment) + 1}`,
      _mermaidLabel: fragment.label,
    });
  }

  graph.participants.forEach((participant, index) => {
    const box =
      placed.participantBoxes?.[index] ??
      placed.participants[participant.id] ??
      participantBox(index, graph.participants.length, size);
    boxes.set(participant.id, box);
    objects.push(participantFabric({ ...participant, box }));
    objects.push({
      type: "Line",
      originX: "left",
      originY: "top",
      left: box.x + box.w / 2,
      top: box.y + box.h,
      x1: 0,
      y1: 0,
      x2: 0,
      y2: Math.max(180, size.height - box.y - box.h - 36),
      stroke: "#94a3b8",
      strokeWidth: 1.5,
      strokeDashArray: [4, 4],
      selectable: false,
      evented: false,
      _id: `${participant.id}_life`,
      _seqLifeline: participant.id,
    });
  });

  graph.messages.forEach((message, index) => {
    const from = boxes.get(message.from);
    const to = boxes.get(message.to);
    const row = placed.messages[index] ?? { x: 40, y: 120 + index * 48, w: size.width - 80, h: 28 };
    if (!from || !to) return;
    const y = row.y + row.h / 2;
    const startX = from.x + from.w / 2;
    const endX = to.x + to.w / 2;
    const dotted = message.arrow.startsWith("--");
    objects.push({
      type: "Path",
      originX: "left",
      originY: "top",
      _isConnector: true,
      _from: message.from,
      _to: message.to,
      _edgeLabel: message.text,
      _seqArrow: message.arrow,
      _seqIndex: index,
      _connector: {
        kind: "arrow",
        start: { x: startX, y },
        end: { x: endX === startX ? startX + 48 : endX, y },
        startHead: "none",
        endHead: message.arrow.includes("x") ? "none" : "arrow",
        dash: dotted ? "dashed" : "solid",
      },
      stroke: "#334155",
      strokeWidth: 2,
      fill: "",
      _id: `msg_${index + 1}`,
    });
    if (message.text) {
      const mid = (startX + endX) / 2;
      const width = Math.max(72, Math.min(240, message.text.length * 7 + 16));
      objects.push({
        type: "Textbox",
        originX: "left",
        originY: "top",
        left: mid - width / 2,
        top: y - 20,
        width,
        text: message.text,
        fontSize: 12,
        fontFamily: "Inter",
        fontWeight: "500",
        fill: "#334155",
        textAlign: "center",
        backgroundColor: "#f8fafc",
        _id: `msg_${index + 1}_label`,
        _edgeLabelFor: `msg_${index + 1}`,
        _mermaidLabel: message.text,
      });
    }
  });

  graph.notes.forEach((note, index) => {
    const box = placed.notes[index] ?? fallbackLayout(graph, size).notes[index];
    if (!box) return;
    objects.push({
      type: "Rect",
      originX: "left",
      originY: "top",
      left: box.x,
      top: box.y,
      width: box.w,
      height: box.h,
      fill: "#fef9c3",
      stroke: "#ca8a04",
      strokeWidth: 1.5,
      _id: `note_${index + 1}`,
      _seqNote: true,
      _seqNotePlace: note.place,
      _seqNoteActors: note.actors.join(","),
      _seqNoteAt: note.at,
      _mermaidLabel: note.text,
    });
    objects.push({
      type: "Textbox",
      originX: "left",
      originY: "top",
      left: box.x + 8,
      top: box.y + 8,
      width: Math.max(40, box.w - 16),
      text: note.text,
      fontSize: 12,
      fontFamily: "Inter",
      fill: "#713f12",
      _id: `note_${index + 1}_text`,
      _seqNoteTextFor: `note_${index + 1}`,
      _mermaidLabel: note.text,
    });
  });

  return JSON.stringify({
    version: "6.0.0",
    background: "#f8fafc",
    objects,
    _mermaid: { type: "sequence", autonumber: graph.autonumber },
  });
}

function objId(obj: FabricObj): string {
  return typeof obj._id === "string" ? obj._id : "";
}

function labelOf(obj: FabricObj): string {
  if (typeof obj._mermaidLabel === "string" && obj._mermaidLabel.trim()) return decodeSeqText(obj._mermaidLabel);
  if (typeof obj.text === "string" && obj.text.trim()) return decodeSeqText(obj.text);
  const kids = Array.isArray(obj.objects) ? (obj.objects as FabricObj[]) : [];
  for (const kid of kids) {
    if (typeof kid.text === "string" && kid.text.trim()) return decodeSeqText(kid.text);
  }
  return objId(obj) || "Participant";
}

function walkObjects(objects: FabricObj[], visit: (obj: FabricObj) => void) {
  for (const obj of objects) {
    visit(obj);
    if (String(obj.type).toLowerCase() === "group" && Array.isArray(obj.objects) && !obj._mermaidNode) {
      walkObjects(obj.objects as FabricObj[], visit);
    }
  }
}

export function sequenceFromCanvasJson(canvasJson: string): { source: string; graph: SequenceGraph } {
  let parsed: { objects?: FabricObj[]; _mermaid?: { type?: string; autonumber?: boolean } } = {};
  try {
    parsed = JSON.parse(canvasJson || "{}") as { objects?: FabricObj[]; _mermaid?: { type?: string; autonumber?: boolean } };
  } catch {
    parsed = {};
  }
  const objects = Array.isArray(parsed.objects) ? parsed.objects : [];
  const participants: SequenceParticipant[] = [];
  const messages: Array<SequenceMessage & { y: number; index: number }> = [];
  const notes: Array<SequenceNote & { at: number; y: number }> = [];
  const fragments: Array<SequenceFragment & { y: number; h: number; stored: boolean }> = [];
  const noteText = new Map<string, string>();
  const fragmentLabel = new Map<string, string>();

  walkObjects(objects, (obj) => {
    if (typeof obj._seqNoteTextFor === "string" && typeof obj.text === "string") {
      noteText.set(obj._seqNoteTextFor, decodeSeqText(obj.text));
    }
    if (typeof obj._seqFragmentLabelFor === "string" && typeof obj.text === "string") {
      fragmentLabel.set(obj._seqFragmentLabelFor, decodeSeqText(obj.text));
    }
  });

  walkObjects(objects, (obj) => {
    if (obj._mermaidNode === true && (obj._seqRole === "participant" || obj._seqRole === "actor" || !obj._seqRole)) {
      if (obj._seqLifeline || obj._seqNote || obj._seqFragment) return;
      participants.push({
        id: sanitizeMermaidId(objId(obj) || `P${participants.length + 1}`),
        label: labelOf(obj),
        kind: obj._seqRole === "actor" ? "actor" : "participant",
      });
    }
  });
  participants.sort((a, b) => {
    const left = (id: string) => {
      let x = 0;
      walkObjects(objects, (obj) => {
        if (objId(obj) === id) x = Number(obj.left) || 0;
      });
      return x;
    };
    return left(a.id) - left(b.id);
  });

  walkObjects(objects, (obj) => {
    if (obj._isConnector !== true) return;
    const from = typeof obj._from === "string" ? sanitizeMermaidId(obj._from) : "";
    const to = typeof obj._to === "string" ? sanitizeMermaidId(obj._to) : "";
    if (!from || !to) return;
    const spec = (obj._connector ?? {}) as { start?: { y?: number }; dash?: string };
    const arrow = (typeof obj._seqArrow === "string" ? obj._seqArrow : spec.dash === "dashed" ? "-->>" : "->>") as SequenceArrow;
    messages.push({
      from,
      to,
      text: typeof obj._edgeLabel === "string" ? decodeSeqText(obj._edgeLabel) : "",
      arrow: ARROWS.includes(arrow) ? arrow : "->>",
      y: Number(spec.start?.y) || Number(obj.top) || 0,
      index: Number(obj._seqIndex) || 0,
    });
  });
  messages.sort((a, b) => a.y - b.y || a.index - b.index);

  walkObjects(objects, (obj) => {
    if (obj._seqNote !== true) return;
    const actors = String(obj._seqNoteActors || "")
      .split(",")
      .map((id) => sanitizeMermaidId(id))
      .filter(Boolean);
    notes.push({
      place: (obj._seqNotePlace as SequenceNotePlace) || "over",
      actors: actors.length ? actors : [participants[0]?.id || "A"],
      text: noteText.get(objId(obj)) || "",
      at: Number(obj._seqNoteAt) || 0,
      y: Number(obj.top) || 0,
    });
  });
  notes.sort((a, b) => a.y - b.y);

  walkObjects(objects, (obj) => {
    if (obj._seqFragment !== true) return;
    const raw = fragmentLabel.get(objId(obj)) || String(obj._seqFragmentLabel || "");
    const kind = (obj._seqFragmentKind as SequenceFragmentKind) || "loop";
    const label = raw.replace(new RegExp(`^${kind}\\s+`, "i"), "");
    let branches: SequenceFragment["branches"] = [];
    if (typeof obj._seqFragmentBranches === "string" && obj._seqFragmentBranches.trim()) {
      try {
        const parsedBranches = JSON.parse(obj._seqFragmentBranches) as SequenceFragment["branches"];
        if (Array.isArray(parsedBranches)) branches = parsedBranches;
      } catch {
        branches = [];
      }
    }
    const storedStart = Number(obj._seqFragmentStart);
    const storedEnd = Number(obj._seqFragmentEnd);
    const stored = Number.isFinite(storedStart) && Number.isFinite(storedEnd);
    fragments.push({
      kind,
      label,
      start: stored ? storedStart : 0,
      end: stored ? storedEnd : messages.length,
      branches,
      y: Number(obj.top) || 0,
      h: Number(obj.height) || 0,
      stored,
    });
  });

  const graph: SequenceGraph = {
    type: "sequence",
    autonumber: parsed._mermaid?.autonumber === true,
    participants,
    messages: messages.map(({ y: _y, index: _index, ...message }) => message),
    notes: notes.map((note) => {
      const at = messages.findIndex((message) => message.y >= note.y);
      return { place: note.place, actors: note.actors, text: note.text, at: at < 0 ? messages.length : at };
    }),
    fragments: fragments
      .sort((a, b) => a.y - b.y)
      .map((fragment) => {
        if (fragment.stored && fragment.end <= messages.length) {
          return {
            kind: fragment.kind,
            label: fragment.label,
            start: fragment.start,
            end: fragment.end,
            branches: fragment.branches,
          };
        }
        const start = messages.findIndex((message) => message.y >= fragment.y);
        const end = messages.findIndex((message) => message.y > fragment.y + fragment.h);
        return {
          kind: fragment.kind,
          label: fragment.label,
          start: start < 0 ? 0 : start,
          end: end < 0 ? messages.length : end,
          branches: fragment.branches,
        };
      }),
  };

  return { source: serializeMermaidSequence(graph), graph };
}

export function sequenceParticipantFabricJson(opts: {
  id: string;
  label: string;
  kind: SequenceParticipantKind;
  left: number;
  top: number;
}): FabricObj {
  return participantFabric({
    id: opts.id,
    label: opts.label,
    kind: opts.kind,
    box: { x: opts.left, y: opts.top, w: 148, h: 52 },
  });
}
