# Mermaid designer

OpenDesign stays a local Fabric canvas. Mermaid support means the **Elements
palette** and **templates** become diagram-oriented, and export writes
**GitHub-valid Markdown**: a fenced ` ```mermaid ` block that GitHub renders in
README files, issues, pull requests, discussions, and wikis.

`docs/mermaid-designer.md` was empty when this inventory was written. Scope
below follows the current editor, GitHub’s diagram docs, and the request to
keep most of the UI.

## Goal

Author a diagram on the existing canvas, then copy or download Markdown that
GitHub draws without extra plugins.

Target file shape:

````markdown
# Checkout

```mermaid
flowchart TD
    cart["Cart"] --> pay{"Paid?"}
    pay -->|yes| done["Done"]
    pay -->|no| cart
```
````

GitHub requires the language id `mermaid` (not `mmd`, not `opendesign`). A
blank line before and after the fence is the documented style. Diagram source
must stay under GitHub’s render limits (about 50,000 characters and 500 edges).

## What stays

Keep the current shell:

- multi-page canvas, zoom, undo/redo, snap, layers, versions
- left rail: Chat, Templates, Elements, Icons, Layers, Text, Uploads, Background, Designs, Versions
- right property panel, context menu, align / group / copy-paste
- Tanit chat, `pm-opendesign prompt` / `query`, MCP
- PNG / PDF / JSON / pack as secondary outputs
- Design DSL as the on-disk editable IR

The canvas remains the authoring surface. Mermaid is a **projection** of that
scene, the same way Fabric JSON is a rendering projection of the Design DSL.

## What GitHub will and will not draw

Use this as the export contract.

| GitHub | Export rule |
|---|---|
| Fence | ` ```mermaid ` … ` ``` ` |
| Diagram header | First non-comment line is the type (`flowchart TD`, `sequenceDiagram`, …) |
| Node ids | `[A-Za-z][A-Za-z0-9_]*`. Quote labels that contain spaces or punctuation |
| Reserved ids | Never emit `end`, `subgraph`, `class`, `click` as a node id |
| Labels | Prefer quoted strings: `A["Cart"]`. Escape `"` as `#quot;` |
| Styles | `style id fill:#…,stroke:#…` and `classDef` / `class`. Skip glass, gradients, shadows, image fills |
| Icons | Do not emit Font Awesome or icon-pack names. GitHub drops those |
| Math | No KaTeX in labels |
| HTML | Avoid. GitHub may draw `<b>` / `<i>`, other hosts will not |
| Interaction | No `click` callbacks. Optional URL `click` is GitHub-only; omit by default |
| Direction | `TD` `LR` `BT` `RL` on flowcharts |
| Preview check | A block whose only line is `info` reports GitHub’s Mermaid version |

Do **not** export the current ` ````opendesign ` DSL fence as the GitHub
deliverable. GitHub shows that as a code block, not a diagram.

## Current gaps

These are the blockers in the tree today.

1. **Markdown export is Design DSL, not Mermaid.**  
   `src/cli-dsl.ts` `designDslMarkdown()` wraps `serializeDsl()` in an
   `opendesign` fence. MCP `design_export` `format=md` uses the same helper.
   Toolbar **JSON** downloads canvas JSON. There is no Mermaid button.

2. **OpenDesign has no `mermaid` dependency.**  
   `apps/viewer-next` already renders ` ```mermaid ` via `mermaid` /
   `beautiful-mermaid`. OpenDesign `package.json` does not.

3. **Shape kind is not durable in the DSL.**  
   The Elements palette can add diamond, hexagon, circle, triangle, star,
   chevron. `projectShape()` in `src/design/project.ts` writes every `shape`
   as a Fabric `Rect`. After a DSL round-trip, Mermaid cannot tell `{decision}`
   from `[step]`.

4. **Connectors are geometry, not graph edges.**  
   Lines snap to nearby corners and edges (`left-sidebar.tsx`), but
   `ConnectorSpec` stores points, heads, and dash — not `from` / `to` node ids.
   Mermaid edges are `A --> B`.

5. **DSL `line` / `path` / `group` are weakly projected.**  
   `projectNodeToFabric()` handles `shape`, `txt`, `icon`, `img`. Connectors
   live mainly in Fabric JSON (`_isConnector`). A Mermaid serializer that only
   reads the DSL will miss edges unless connectors are written into the IR.

6. **Templates and guides are store-still oriented.**  
   `SEED_TEMPLATES`: Feature Cards, Quote Card, Stats, Screenshot Card, poster,
   paper sizes. Default `.OpenDesign/style_guide.md` and `SKILL.md` talk about
   1920×1080 listing stills. Canvas presets are screenshots, LinkedIn, stories,
   paper.

7. **Agent tools have no Mermaid export.**  
   `design_export` formats: `dsl`, `md`, `json`, `png`. Chat brief and MCP
   `create_design` still assume feature-card widgets.

## Palette changes

Keep the Elements panel layout. Swap the catalog.

### Nodes (replace marketing shapes)

Map each palette button to a Mermaid flowchart shape:

| Palette | Fabric stand-in (already exists) | Mermaid |
|---|---|---|
| Process | `rect` / `round` | `id["Label"]` or `id("Label")` |
| Stadium | `round` | `id(["Label"])` |
| Decision | `diamond` | `id{"Label"}` |
| IO | parallelogram (new) or `hexagon` | `id[/"Label"/]` |
| Database | cylinder (new) | `id[("Label")]` |
| Circle | `circle` | `id(("Label"))` |
| Hexagon | `hexagon` | `id{{"Label"}}` |
| Subroutine | double rect (new) | `id[["Label"]]` |
| Text / note | existing Text | `id>"Label"]` or a note |

Hide or demote Star, Chevron, balloons, and photo-paste from the default
diagram palette. Those objects have no stable Mermaid equivalent; export
should skip them and list them as warnings.

Each node needs:

- stable Mermaid id (from `_id`, sanitized)
- label from inner text, or from a bound `txt` child
- `role=node` (or keep `shape` plus `props.shape=diamond`)

### Edges (keep Lines & arrows, bind them)

Keep Line, Arrow, Elbow, Curve. On export:

| Connector | Mermaid |
|---|---|
| line, no heads | `A --- B` |
| arrow | `A --> B` |
| dashed | `A -.-> B` |
| thick | `A ==> B` |
| circle / diamond heads | `A --o B` / `A --x B` |
| label on the edge | `A -->|yes| B` |

Required behavior:

- store `from` and `to` node ids when an endpoint snaps to a node
- moving a node moves attached edges
- unlabeled free lines that hit no node are export warnings, not fake ids

### Style palette

Diagram fills should be flat color + stroke. Keep the fill/stroke controls.
Treat glass, gradient, image fill, and photo backgrounds as canvas-only; do
not put them in the Mermaid block. Optional `%%{init: {"theme": "base"}}%%`
plus `themeVariables` is allowed on GitHub if a theme is required.

### Other rails

- **Templates** — diagram starters (below)
- **Icons** — optional decoration on canvas; omit from Mermaid unless mapped to plain label text
- **Text** — node labels and edge labels, not poster headlines
- **Uploads / Background** — stay for canvas preview; GitHub Mermaid cannot show those photos

## Template changes

Replace the default seed set for a Mermaid project. Keep store-still templates
available only if this remains a dual-purpose editor.

Suggested seeds (`src/server/seed-templates.ts`, OPFS `SEED_TEMPLATES`):

| id | Purpose | Header |
|---|---|---|
| `flow-td` | Top-down flowchart | `flowchart TD` |
| `flow-lr` | Left-right flowchart | `flowchart LR` |
| `sequence` | Sequence diagram | `sequenceDiagram` |
| `state` | State diagram | `stateDiagram-v2` |
| `class` | Class diagram | `classDiagram` |
| `er` | Entity relationship | `erDiagram` |

Each template stores Fabric JSON **and** `_designDsl` with node roles, plus a
page field `diagramType` / `diagramDirection`.

Canvas size presets (`src/client/lib/canvas-size.ts`) should add diagram
boards (for example 1600×900 and 1200×1600). Screenshot / LinkedIn / paper
presets can stay in the picker.

`use-designs.ts` currently injects `feature-cards` if missing. A Mermaid
project should inject `flow-td` instead.

## Document model

Add diagram metadata on the page / DSL canvas line:

```text
canvas main 1600 900
diagram flowchart
direction TD
```

Node props the serializer needs:

- `shape=` mermaid shape token
- `label=` or child `txt`
- `class=` optional classDef name

Connector / line props:

- `from=` `to=` node ids
- `kind=` arrow | line | dotted | thick
- `text=` edge label

Groups become `subgraph`. Nested groups need stable subgraph ids.

Sanitize ids on create: `feature.chat` is a legal OpenDesign id and an
**illegal** Mermaid id (`.`). Export must map `feature.chat` → `feature_chat`
and keep the mapping stable.

## Serializer and importer

New module, for example `src/design/mermaid.ts`:

1. Read Design DSL + connector bindings
2. Emit GitHub Markdown (title + `mermaid` fence)
3. Validate: unique ids, reserved words, edge endpoints exist, size limits
4. Return warnings for skipped objects

Importer (needed for templates and paste):

1. Accept a `.md` file or a raw ` ```mermaid ` fence
2. Parse flowchart (phase 1) into nodes, edges, subgraphs
3. Lay out with Mermaid or a simple layered layout onto the canvas
4. Write DSL + Fabric JSON

Without import, templates are one-way pictures and pasted GitHub snippets
cannot be edited.

Phase 1 diagram type: **flowchart / graph**. Sequence, state, class, and ER
need different palettes (participants, lifelines, class boxes). Collect them
as later templates, not as freeform shapes.

## Render / preview

Two different renders:

1. **Canvas** — keep Fabric. This is the editor.
2. **GitHub preview** — optional panel that runs `mermaid.render()` on the
   exported source so authors see what GitHub will draw.

Reuse the viewer-next pattern: lazy-load `mermaid`, `securityLevel: "strict"`,
theme from the editor. Do not make Mermaid the live canvas; GitHub layout will
not match freehand positions, and that is expected.

Headless PNG can stay Fabric. A second PNG path (Mermaid SVG → PNG) is
optional.

## Export surfaces

| Surface | Change |
|---|---|
| Toolbar | Add **MD** (or change **JSON** menu) to download GitHub Markdown; Copy Markdown |
| CLI | `pm-opendesign export --format mermaid` and `--format md` writing a `mermaid` fence. Keep `--format dsl` for the current DSL file |
| `pm-opendesign dsl` | Unchanged (DSL). Add `pm-opendesign mermaid` or reuse export |
| MCP `design_export` | Add `format=mermaid`. Today `md` means DSL Markdown |
| Chat / agent | Tool or export path that returns the same Markdown |
| README | Document the new export; stop implying `opendesign` fences render on GitHub |

Stdout for CLI export should remain the written path, same as PNG/DSL today.

## Agent and project files

When the cwd is a diagram project:

- `.OpenDesign/style_guide.md` — node shapes, edge labels, GitHub limits, no glass cards
- `.OpenDesign/SKILL.md` — edit diagram nodes/edges, then export Mermaid Markdown
- `src/design/brief.ts` — mention `design_export format=mermaid`
- MCP `create_design` — `template=flow-td` as the default example instead of `feature-cards`
- `src/server/seed-guides.ts` — do not overwrite an existing project; new diagram projects need diagram defaults

Chat can keep `design_*` tools. Add query fields such as `shape`, `from`, `to`.

## Files to touch

| Area | Files |
|---|---|
| Palette | `src/client/components/left-sidebar.tsx`, `src/client/lib/shapes.ts` |
| Edges | `src/client/lib/connectors.ts`, canvas pointer handlers in `use-canvas.ts` |
| IR | `src/design/types.ts`, `parse.ts`, `serialize.ts`, `project.ts`, `mutate.ts` |
| Sync | `src/client/lib/design-ir-sync.ts`, `props-sync.ts` |
| Mermaid I/O | **new** `src/design/mermaid.ts`, maybe `src/design/mermaid-parse.ts` |
| Templates | `src/server/seed-templates.ts`, `src/client/opfs/store.ts`, `src/design/example.ts`, `use-designs.ts` |
| Canvas sizes | `src/client/lib/canvas-size.ts` |
| Export UI | `src/client/components/toolbar.tsx` |
| CLI / MCP | `src/cli.ts`, `src/cli-dsl.ts`, `src/mcp/export.ts`, `src/mcp/tools.ts`, `src/design/tools.ts` |
| Preview | **new** client preview; `package.json` add `mermaid` |
| Guides | `src/server/seed-guides.ts`, `src/design/brief.ts` |
| Docs | this file, `README.md`, `change-log.md` |
| Tests | **new** `tests/design/test-mermaid-export.ts`; extend MCP/CLI export tests |

## Tests

- Flowchart fixture → Markdown with ` ```mermaid ` and `flowchart TD`
- Diamond / stadium / cylinder survive save → reload → export
- Edge `from`/`to` survive node drag
- Ids with `.` or spaces are sanitized; labels with `"` are escaped
- Reserved id `end` is rewritten
- Skipped balloon/image produces a warning, not invalid Mermaid
- Output parses with the `mermaid` package (`mermaid.parse`)
- GitHub fence: language `mermaid`, no `opendesign` fence in `--format md` diagram mode
- CLI and MCP write the same body
- Import of a GitHub snippet recreates node count and edges

## Suggested order

1. Persist shape kind + connector `from`/`to` in the DSL  
2. Flowchart serializer + GitHub Markdown export (CLI, MCP, toolbar)  
3. Palette + flowchart templates  
4. `mermaid.parse` validation and preview pane  
5. Import / paste  
6. Sequence / state / class / ER palettes and templates  

## Open decisions

- Dual-purpose editor (stills + diagrams) vs diagram-only seeds for this package
- Whether `--format md` becomes GitHub Mermaid Markdown or stays DSL Markdown
- Auto-layout on export vs keep author positions (GitHub always re-layouts)
- Sequence diagrams on the same freeform canvas vs a structured template only

Phase 1 recommendation: keep the stills UI, switch palettes and templates when
the design’s `diagram` field is set, export flowchart Markdown for GitHub, and
leave sequence/class/ER as templates that import to a structured layout.

## Shipped

- Design `markdown` field, Document view, and GitHub **MD** export
- Mermaid widgets in the Markdown preview: Source edit, or Edit on the Fabric canvas
- Flowchart parse / serialize / canvas projection (`src/design/mermaid.ts`)
- Templates `flow-td` and `flow-lr`
- CLI / MCP `format=md` writes GitHub Markdown; `--format dsl` stays the DSL fence
