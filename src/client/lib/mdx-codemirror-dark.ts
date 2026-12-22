import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { Prec, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";

const mdxCodeMirrorDarkTheme = EditorView.theme(
  {
    "&": {
      color: "#abb2bf",
      backgroundColor: "#18191b",
    },
    ".cm-content": {
      caretColor: "#edeef0",
    },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: "#edeef0" },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
      backgroundColor: "rgb(56 139 253 / 0.35)",
    },
    ".cm-activeLine": { backgroundColor: "rgb(255 255 255 / 0.04)" },
    ".cm-gutters": {
      backgroundColor: "#111113",
      color: "#777b84",
      border: "none",
      borderRight: "1px solid #363a3f",
    },
    ".cm-activeLineGutter": { backgroundColor: "rgb(255 255 255 / 0.04)" },
  },
  { dark: true },
);

const mdxCodeMirrorDarkHighlight = HighlightStyle.define([
  { tag: tags.keyword, color: "#c678dd" },
  { tag: tags.string, color: "#98c379" },
  { tag: tags.comment, color: "#5c6370", fontStyle: "italic" },
  { tag: tags.number, color: "#d19a66" },
  {
    tag: [tags.variableName, tags.propertyName, tags.definition(tags.name)],
    color: "#e06c75",
  },
  { tag: [tags.typeName, tags.className], color: "#e5c07b" },
  {
    tag: [tags.function(tags.variableName), tags.labelName],
    color: "#61afef",
  },
  { tag: [tags.operator, tags.punctuation, tags.brace], color: "#abb2bf" },
]);

export function mdxCodeMirrorDarkExtensions(): Extension[] {
  return [Prec.highest([mdxCodeMirrorDarkTheme, syntaxHighlighting(mdxCodeMirrorDarkHighlight)])];
}
