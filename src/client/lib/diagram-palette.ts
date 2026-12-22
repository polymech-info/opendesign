import type { MermaidShape } from "../../design/mermaid";
import type { SequenceFragmentKind, SequenceParticipantKind } from "../../design/mermaid-sequence";

export const MERMAID_NODE_PALETTE: { shape: MermaidShape; label: string; group: string }[] = [
  { shape: "rect", label: "Rectangle", group: "Nodes" },
  { shape: "round", label: "Round", group: "Nodes" },
  { shape: "stadium", label: "Stadium", group: "Nodes" },
  { shape: "diamond", label: "Diamond", group: "Nodes" },
  { shape: "circle", label: "Circle", group: "Nodes" },
  { shape: "hexagon", label: "Hexagon", group: "Nodes" },
  { shape: "cylinder", label: "Cylinder", group: "Nodes" },
  { shape: "subroutine", label: "Subroutine", group: "Nodes" },
  { shape: "asymmetric", label: "Asymmetric", group: "Nodes" },
];

export const SEQUENCE_ITEM_PALETTE: {
  kind: SequenceParticipantKind | "note" | "message" | "return" | SequenceFragmentKind;
  label: string;
  group: string;
}[] = [
  { kind: "participant", label: "Participant", group: "Actors" },
  { kind: "actor", label: "Actor", group: "Actors" },
  { kind: "note", label: "Note", group: "Actors" },
  { kind: "message", label: "Message", group: "Flow" },
  { kind: "return", label: "Return", group: "Flow" },
  { kind: "loop", label: "Loop", group: "Fragments" },
  { kind: "alt", label: "Alt", group: "Fragments" },
  { kind: "opt", label: "Opt", group: "Fragments" },
  { kind: "par", label: "Par", group: "Fragments" },
];

export const SEQUENCE_CONNECT_PALETTE = SEQUENCE_ITEM_PALETTE.filter(
  (item) => item.kind === "participant" || item.kind === "actor",
);
