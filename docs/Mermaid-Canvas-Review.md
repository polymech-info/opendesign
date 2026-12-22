# Mermaid and Fabric canvas review

**Hold the direction command until it can preserve page content and undo history.** I reproduced a page switch that replaced the second page with the first page’s graph. On a single page the same command discarded a text annotation, a custom fill and the background color. Undo kept the new layout.

## What I tested

I reviewed all seven modules. The accompanying archive uses the names below. Line numbers refer to the unchanged fixtures.

| Module | Supplied material |
|---|---|
| `mermaid.ts` | Upload ending in `133841` |
| `editor.ts` | `useCanvasState` upload ending in `133847` |
| `snap-guides.ts` | Upload ending in `133935` |
| `connectors.ts` | Upload ending in `(4)(8)` |
| `mermaid-layout.ts`, `diagram-nodes.ts`, `diagram-snap.ts` | Three inline snippets, in order |

The harness uses Node 24.24, Chromium 141, Fabric 6.7.1, Mermaid 11.17.2, Preact 10.29.8 and TypeScript 5.9.3. I chose these versions because the supplied JSON declares Fabric 6 and the application lockfile was unavailable. The browser runs real rendering, pointer events and the supplied editor hook. Missing application services use stand-ins, including the JSON loader, renderer wrapper, ID assignment and new-connection helper. Project-specific initialization could change some results.

| Targeted checks | Passed | Failed |
|---|---:|---:|
| Original fixtures | 4 | 30 |
| With the optional trial patch | 9 | 25 |

The suite deliberately exercises suspected failures. Several checks share a cause. The built-in example retained its graph and labels through plain JSON, and a chain kept its diamond shape. A separate browser control verified that Mermaid accepted all six syntax examples in that control. The trial patch applies only to the fixture copies. It leaves the page replacement and history bugs open.

## 1. Prevent page loss

### Critical · A pending layout can overwrite a different page

**Where** — `editor.ts` 1548–1588, 256–261.

I paused the renderer after starting a direction change on page 1. I switched to page 2, which contained only `B_page_note`, then resumed rendering. Page 2 ended up with `A`, `B` and `edge_1`. Page 1’s direction field had already changed while it still showed the previous layout.

`setMermaidDirection` reads the source canvas, mutates its settings and awaits rendering. `applyCanvasJson` then resolves the currently active canvas again. Both a page switch and a second edit during the wait can invalidate the result.

**Fix first.** Capture the page ID, canvas reference, page revision and request sequence before starting. Stage the layout without touching live state. Discard a stale result before applying it. Pass the original page and canvas explicitly. Serialize commits per page and update the active document only when it belongs to that page. Keep page-specific document data with its canvas when saving inactive pages.

### Critical · Direction changes replace the document and erase its undo trail

**Where** — `editor.ts` 282–300, 1548–1588. `mermaid.ts` 682–755, 875–953.

This reproduced even with custom properties registered globally. Export filters out standalone text and images. The caller ignores warnings, serializes the graph, parses it again and creates default objects. The page background changed from `#4a9cd3` to `#f8fafc` and the node fill from `#f64297` to `#eef2ff`. The loader replaces history with the new state, then appends that state again. Undo has no earlier page to restore.

**Fix.** Use Mermaid to calculate positions. Patch the existing nodes, subgraph frames and connector routes by stable ID. Keep original objects, styles, layer order, background and unrelated content. Commit the new direction only after successful layout, with exactly one undo entry. Keep full-page replacement separate from a layout edit. If a valid mapping cannot be established, leave the original page intact and report why.

### High · History can lose custom fields or stop recording

**Where** — `editor.ts` 256–261, 302–308, 442–453, 1246–1263, 1609–1629.

On stock Fabric 6.7.1, passing the field list to `toJSON` saved none of the custom object fields. Converting that result back to Mermaid yielded just a header. A global `FabricObject.customProperties` registration can mask the bug. The explicit call below retained all tested fields.

```ts
let raw = JSON.stringify(canvas.toObject([...FABRIC_EXTRA_PROPS]));
```

Check that the list includes IDs, node and subgraph flags, shape, parent, label, connector spec, both bindings and edge label. Continue attaching root settings separately.

I also forced a rejected history load. The rejection escaped and the restore flag stayed set, so later snapshots were suppressed. Advance the index after success, release the flag in `finally`, and serialize overlapping restores. Apply the same cleanup to template loading. Replace the 100 ms initialization timer with an explicit load-complete snapshot. Keep the 150 ms pending save per page and flush it before undo. The current shared timer can cancel another page’s save.

## 2. Keep connectors attached

| Location | Observed behavior | Correction |
|---|---|---|
| `diagram-nodes.ts` 60–76 | A single drag moved the node from x=100 to x=130. Its bound start stayed at 180 instead of 210. The first event uses the already-moved position as its baseline. | Capture the initial pose in `before:transform`. The trial covers the first sample. |
| `editor.ts` 175–188, 917–956, 1653–1683 | Shift+Right moved the node by 10 px and the connector by 0. Selection moves and resizes also lack a common update path in the supplied code. | Store each endpoint relative to its node. Convert to scene coordinates after every geometry edit, including group transforms and nudges. |
| `snap-guides.ts` 908–949, `connectors.ts` 595–634 | The final grid adjustment ran before canvas `object:modified`. The canvas handler saw start (137, 134). The later object `modified` handler changed it to (141.5, 138.892). | Finish snapping, synchronize the spec, resolve bindings, then capture history. Use the same sequence for delayed grid snaps. |
| `snap-guides.ts` 920–928, `connectors.ts` 540–560 | Holding Alt during a pause snapped x=126 to 130. The timer receives no event. Endpoint controls also run diagram snapping after generic snapping honors Alt. | Cancel pending timers on bypass and apply the same modifier policy to node snapping and binding. |
| `diagram-snap.ts` 109–143 | For a 0–100 square, (4, −12) projected to (0, 0) instead of (4, 0). | Return the clamped point for exterior positions. Use the true outline for circles, diamonds and rotated shapes. |
| `connectors.ts` 164–211 | A 132 px dashed line had zero transparent pixels along its center. The forward and reverse strokes filled each other’s gaps. A horizontal elbow also produced a zero-length end tangent. | Stroke the shaft once with no fill. Draw heads separately and use the nearest distinct preceding point for their direction. |

`createConnector` and `createBalloon` install controls, while `decorateMarkupObject` installs the move watcher. Confirm every creation path calls the decorator. A fresh undecorated connector moved visually without updating its spec. Also preserve the node chosen during endpoint drag. Repeating the hit test at release can select another overlapping object.

## 3. Preserve the graph through import and export

**Where** — `mermaid.ts` 166–299, 306–350, 818–824. `mermaid-layout.ts` 95–110.

| Input | Result from the supplied parser |
|---|---|
| `flowchart LR; A-->B; B-->C;` | Empty graph. Mermaid rendered three nodes and two edges. |
| `A & B --> C & D` | Only A survived. Mermaid rendered four edges. |
| `A -->\|"x\|y"\| B` | The target changed from B to a new node named y. |
| `A:::hot --> B` or `A-a --> user-2` | Parsing stopped at A and lost the link. |
| `A["old"]` followed by `A["new"]` | The old label survived. Mermaid used the new one. |
| `direction LR` inside a subgraph | A spurious node named `direction` appeared. |
| `A -.- B` and `B === C` | Both acquired arrowheads after export. |
| `A -->` | Mermaid rejected the input. The catch block imported A alone. |

Parse once into a validated graph. Track whether a declaration explicitly sets a label. Represent line style and arrowheads independently. Reject unconsumed input with a line and column, or preserve the source in a read-only preview. Fallback layout is appropriate only when the graph is already valid and measurement failed. Keep canvas text literal and decode Mermaid entities once at the source boundary.

**IDs and dangling edges** — `diagram-snap.ts` 50–52, `mermaid.ts` 343–345, 743, 899–943. Raw IDs `x-a` and `x_a` exported as distinct nodes but their link became a self-loop. A blank string becomes `n_node` before geometric recovery. A stale nonempty ID passes the warning check and later vanishes during serialization. Keep raw IDs for live binding, allocate export IDs in one collision-checked map, and translate both endpoints through it. Reserve generated edge and subgraph-label IDs. Validate endpoints after node deletion, rename, copy and paste. The current geometry fallback also assumes top-left origins even though library items use center origins.

## 4. Correct the two coordinate conversions

- **SVG to layout** — `mermaid-layout.ts` 48–92. The nested test positioned A at (43, 58) instead of (80.5, 93). The inner frame had the same error. Local bounding boxes omit ancestor transforms. Give the hidden SVG a nonzero viewport, transform all four local corners with `root.getScreenCTM().inverse().multiply(element.getScreenCTM())`, then subtract the viewBox origin once. Apply this to cluster rectangles too.
- **Layout to Fabric** — `mermaid.ts` 371–415, 599–651. A 168 × 72 group at (64, 164) drew its rectangle at (148, 200) through direct Fabric loading. Use group-centered child coordinates. Calling `triggerLayout()` alone shifted the group to the misplaced shape in the test. Check whether the project loader already compensates before porting this change.
- **Layout completeness** — `mermaid.ts` 417–527, 653–745, 889–897. Subgraph frames lose their parent, and fallback bounds omit an outer group containing only another group. Build bounds from descendants. A six-node fallback chain ended at y=936 on a 900 px page. Fit all content consistently or report overflow. Minimum box clamps can make scaled nodes overlap.

The supplied projection stores edge labels as metadata and emits paths without drawing commands. Direct Fabric loading produced zero segments. Calling `restoreMarkupObjects` produced eight for the tested arrow. Confirm the editor, undo, thumbnails and export loaders all restore paths and display labels. The sample’s return edge crosses both nodes because `edgeEnds` uses global direction for every edge. Route reverse edges, loops and parallel links explicitly. Cylinder, subroutine and asymmetric shapes currently reuse rectangle geometry.

## 5. Build and integration checks

The isolated strict TypeScript check found `toJSON` receiving an argument at `editor.ts` 257, a control target type mismatch at `connectors.ts` 539 and `best` narrowing to `never` at `snap-guides.ts` 459 and 483. Return the best candidate from a helper instead of relying on assignments inside a closure. Narrow the control target or accept the smaller interactive-object interface. Check the nullable canvas paths at 461 and 734 and the source of `Template` at 1592. Missing app imports and declarations prevent a full build verdict.

Additional findings from the supplied source warrant focused checks in the full app.

- **Keyboard shortcuts** — `editor.ts` 1733–1739 intercepts undo even in a text field. The redo branch compares the shifted key to lowercase `z`. Check the editing target first and normalize the key. At 1790–1810, unrelated plain text can paste an older object from memory. Only use the private fallback when the native payload is unavailable.
- **Mode detection** — `diagram-snap.ts` 23–35, 55–71 and `mermaid.ts` 907–910, 956–959 apply different criteria. An ordinary palette shape can be a connector target and trigger JSON diagram detection while live mode stays off. Define separate, explicit rules for mode, snap targets and export.
- **Creation and deletion** — `diagram-nodes.ts` 97–118 computes the size without the label. With a long label, a newly created node centered at x=457 on an 800 px page. Center using measured dimensions. Check ID uniqueness when concurrent creations finish. At `editor.ts` 1237–1241, deleting a selection triggers history for each object. Batch the removals and related edge cleanup into one action.
- **Performance** — `moveBoundConnectors` sanitizes every connector on each sample, including unrelated ones. Each patch rebuilds controls. Check the bound IDs first, keep controls stable during a drag and index incident edges on large boards. `serializeMermaidFlowchart` searches the full node array twice per edge. A node ID map removes that repeated work.
- **SVG trust boundary** — `mermaid-layout.ts` 53 assigns the SVG string to [innerHTML](https://developer.mozilla.org/en-US/docs/Web/API/Element/innerHTML) and mounts it in the document. Verify that only trusted or sanitized SVG reaches this helper. The absent renderer wrapper prevents a finding about the application’s actual exposure.

Before release, rerun the page-switch and undo cases in the full app. Verify that every page retains its own original objects after a failed, canceled or superseded layout. Then test a dragged, resized and keyboard-moved node after save, reopen, undo and redo.

## References

[Fabric 6 serialization changes](https://github.com/fabricjs/fabric.js/issues/8299) · [Fabric custom fields](https://fabricjs.com/docs/using-custom-properties/) · [Mermaid flowchart syntax](https://mermaid.js.org/syntax/flowchart.html) · [SVG getBBox and transforms](https://developer.mozilla.org/en-US/docs/Web/API/SVGGraphicsElement/getBBox)
