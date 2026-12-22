# Mermaid canvas regression tests

This is an isolated reproduction of the supplied code. Run the tests on the unchanged fixtures first. They deliberately target failure cases. A nonzero exit is expected.

## Run

Node 24.24.0 was used for this review. The core suite uses Node's built-in TypeScript support and needs no npm packages.

```sh
node --test core.test.cjs
```

For all tests, run these commands from this directory.

```sh
npm ci --ignore-scripts --omit=optional
npx playwright install chromium
npm test
```

If Chromium is already installed, you can skip browser installation and set `CHROMIUM_PATH` to the browser executable. The reference run used Chromium 141.0.7390.0 on Linux. Browser versions and fonts may change exact dimensions. Browser tests use a fresh, isolated document for each case. Requests outside the test page are blocked.

## Compare the trial

In a spare extraction of the archive, run the following commands. The patch changes only files under `fixtures/`. Git is needed for this optional step.

```sh
git apply --check trial.patch
git apply trial.patch
npm test
```

| Run | Passed | Failed |
|---|---:|---:|
| Unchanged fixtures | 4 | 30 |
| After the five trial changes | 9 | 25 |

The five changes cover property serialization, the first drag delta, Fabric group coordinates, SVG ancestor transforms and exterior point clamping. The patch demonstrates individual fixes. The direction command still replaces pages and clears history. Check for any existing import normalization before porting the group coordinate change. See [results.md](results.md) for individual outcomes.

## Scope

- `fixtures/mermaid.ts`, `editor.ts`, `snap-guides.ts` and `connectors.ts` are the four uploaded files with normalized line endings. The three other fixtures reproduce the inline snippets. The editor hook is named `editor.ts` here for convenience.
- `core.test.cjs` exercises the parser, JSON projection and export directly. Some tests describe full Mermaid support. If the editor intentionally supports a subset, replace those expectations with explicit diagnostics and a check that the original document stays intact.
- `browser.test.cjs` uses real Fabric, Preact, Mermaid and Playwright. `runtime.cjs` transpiles the fixtures, resolves imports by module basename and supplies stand-ins for missing application helpers. Only run it on trusted code.
- The loader uses Fabric's `loadFromJSON` followed by the supplied settings and markup restoration. The renderer calls Mermaid in strict mode. The helper for drawing new connections, styling, crop, identity assignment, background handling and document state are stubbed. The diagram property list is explicit. The direction and nudge tests register custom properties globally to isolate them from the separate serialization bug.
- This is a behavioral harness. It does not type-check the whole application. The original dependency lockfile, app startup configuration, full loader and helper modules were unavailable.
