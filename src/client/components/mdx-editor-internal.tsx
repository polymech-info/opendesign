import { useMemo, type MutableRef } from "preact/compat";
import {
  MDXEditor,
  headingsPlugin,
  linkPlugin,
  linkDialogPlugin,
  toolbarPlugin,
  quotePlugin,
  thematicBreakPlugin,
  tablePlugin,
  imagePlugin,
  markdownShortcutPlugin,
  searchPlugin,
  frontmatterPlugin,
  UndoRedo,
  BoldItalicUnderlineToggles,
  BlockTypeSelect,
  InsertThematicBreak,
  InsertTable,
  ListsToggle,
  CreateLink,
  listsPlugin,
  codeBlockPlugin,
  codeMirrorPlugin,
} from "@mdxeditor/editor";
import "@mdxeditor/editor/style.css";
import "../styles/mdx-editor-theme.css";
import "../styles/mdx-editor-viewer.css";
import { mdxCodeMirrorDarkExtensions } from "../lib/mdx-codemirror-dark";

const CODE_BLOCK_LANGUAGES = {
  "": "Text",
  text: "Text",
  js: "JavaScript",
  javascript: "JavaScript",
  ts: "TypeScript",
  typescript: "TypeScript",
  css: "CSS",
  json: "JSON",
  html: "HTML",
  markdown: "Markdown",
  md: "Markdown",
  python: "Python",
  py: "Python",
  bash: "Bash",
  sh: "Shell",
  sql: "SQL",
  yaml: "YAML",
  yml: "YAML",
  xml: "XML",
  rust: "Rust",
  go: "Go",
  cpp: "C++",
  c: "C",
  math: "Math",
  mermaid: "Mermaid",
};

export default function MDXEditorInternal({
  value,
  onChange,
  placeholder,
  isDarkTheme = false,
  editorRef,
}: {
  value: string;
  onChange: (markdown: string) => void;
  placeholder?: string;
  isDarkTheme?: boolean;
  editorRef: MutableRef<unknown>;
}) {
  const plugins = useMemo(
    () => [
      frontmatterPlugin(),
      headingsPlugin(),
      linkPlugin(),
      linkDialogPlugin(),
      quotePlugin(),
      thematicBreakPlugin(),
      listsPlugin(),
      tablePlugin(),
      markdownShortcutPlugin(),
      searchPlugin(),
      imagePlugin({
        disableImageSettingsButton: true,
        disableImageResize: true,
      }),
      codeBlockPlugin({ defaultCodeBlockLanguage: "text" }),
      codeMirrorPlugin({
        codeBlockLanguages: CODE_BLOCK_LANGUAGES,
        codeMirrorExtensions: isDarkTheme ? mdxCodeMirrorDarkExtensions() : [],
      }),
      toolbarPlugin({
        toolbarClassName: "mdx-toolbar mdx-toolbar-viewer",
        toolbarContents: () => (
          <>
            <UndoRedo />
            <BlockTypeSelect />
            <BoldItalicUnderlineToggles />
            <ListsToggle />
            <CreateLink />
            <InsertThematicBreak />
            <InsertTable />
          </>
        ),
      }),
    ],
    [isDarkTheme],
  );

  return (
    <MDXEditor
      className={isDarkTheme ? "dark-theme dark-editor mdx-editor-viewer-root" : "mdx-editor-viewer-root"}
      ref={editorRef as never}
      markdown={value || ""}
      onChange={onChange}
      plugins={plugins}
      placeholder={placeholder}
      contentEditableClassName={`prose prose-sm max-w-none p-8 ${isDarkTheme ? "prose-invert" : ""}`}
    />
  );
}
