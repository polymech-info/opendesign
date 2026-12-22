# Regression results

Each row describes the expected behavior. Tests count individual cases, so several failures can have the same cause.

| Test | Original | Trial |
|---|---|---|
| Serializing via the editor retains diagram metadata without global registration | Fail | Pass |
| Control case: explicit toObject properties preserve the graph and restored path | Pass | Pass |
| Changing direction retains unrelated content, styles and background | Fail | Fail |
| Undo restores the page from before the direction change | Fail | Fail |
| Switching pages while layout waits cannot overwrite the destination | Fail | Fail |
| An arrow-key nudge also moves the bound endpoint | Fail | Fail |
| One pointer sample moves a bound endpoint by the full drag distance | Fail | Pass |
| Alt bypasses delayed grid snapping during a pause | Fail | Fail |
| Final grid snap is reflected in the spec before canvas history runs | Fail | Fail |
| Direct Fabric loading puts the visible shape at its group position | Fail | Pass |
| Nested Mermaid SVG bounds include every ancestor transform | Fail | Pass |
| Invalid Mermaid input cannot silently produce a partial canvas | Fail | Fail |
| Nearest exterior point projects perpendicularly onto a straight edge | Fail | Pass |
| A dashed 132 px connector has visible gaps | Fail | Fail |
| Renderer control: Mermaid accepts the six syntax fixtures with the expected graph sizes | Pass | Pass |
| The built-in example retains its three edges and two labels in plain JSON | Pass | Pass |
| A chain with an explicit diamond keeps the shape on bare references | Pass | Pass |
| Header on the same line retains the correct endpoints | Fail | Fail |
| Two statements on one body line retains the correct endpoints | Fail | Fail |
| A label containing a pipe retains the correct endpoints | Fail | Fail |
| Class shorthand retains the correct endpoints | Fail | Fail |
| Multiple sources and targets retains the correct endpoints | Fail | Fail |
| Hyphenated IDs retains the correct endpoints | Fail | Fail |
| A later explicit node label wins | Fail | Fail |
| Subgraph direction does not become a node | Fail | Fail |
| Subgraph parent survives the fallback layout and JSON | Fail | Fail |
| Markerless links do not acquire arrowheads | Fail | Fail |
| Two IDs that normalize alike must remain distinct endpoints | Fail | Fail |
| A used suffix cannot be allocated twice | Fail | Fail |
| A stale endpoint cannot silently disappear from the source | Fail | Fail |
| An empty endpoint is eligible for geometric recovery | Fail | Fail |
| Generated edge IDs do not collide with node IDs | Fail | Fail |
| A fallback chain fits the requested page | Fail | Fail |
| Live label text is not decoded as Mermaid syntax on export | Fail | Fail |
