// Local browser harness. All omitted application modules are represented here.
const { join } = require("node:path");
const fs = require("node:fs");
const ts = require("typescript");
async function setup(browser) {
  const page = await browser.newPage({
    viewport: { width: 1500, height: 950 },
  });
  page.on("pageerror", (e) => console.error("PAGE", e.message));
  await page.route("**/*", (r) =>
    r.request().url() === "https://localhost/"
      ? r.fulfill({
          contentType: "text/html",
          body: '<!doctype html><html><body style="margin:0"><div id="state"></div></body></html>',
        })
      : r.abort(),
  );
  await page.goto("https://localhost/");
  for (const path of [
    "fabric/dist/index.js",
    "mermaid/dist/mermaid.min.js",
    "preact/dist/preact.umd.js",
    "preact/hooks/dist/hooks.umd.js",
  ])
    await page.addScriptTag({ path: join(__dirname, "node_modules", path) });
  await page.evaluate(() => {
    mermaid.initialize({ startOnLoad: false, securityLevel: "strict" });
    const noop = () => {};
    let seq = 0;
    window.renderSVG = async (s) =>
      (await mermaid.render("test-" + ++seq, s)).svg;
    window.delay = (ms) => new Promise((r) => setTimeout(r, ms));
    window.props = [
      "_id",
      "_mermaidNode",
      "_shapeKind",
      "_mermaidParent",
      "_mermaidSubgraph",
      "_mermaidLabel",
      "_isConnector",
      "_connector",
      "_from",
      "_to",
      "_edgeLabel",
      "_layerId",
      "_isBalloon",
      "_balloon",
      "_isElementGroup",
      "_elementName",
    ];
    window.libs = {
      fabric,
      hooks: preactHooks,
      "mermaid-render": { renderMermaidSvg: (s) => window.renderSVG(s) },
      "background-image": { isBgImage: (o) => !!o?._isBgImage },
      "construction-lines": {
        constructionSnapValues: () => [],
        pageConstructionLines: () => null,
      },
      "tabler-icons": { isIconObject: () => false },
      "diagram-connect": { installDiagramConnect: noop },
      "object-identity": {
        readObjectId: (o) => o._id,
        ensureObjectIdentity: noop,
        collectIds: (c) => new Set(c.getObjects().map((o) => o._id)),
        nextUnique: (id, ids) => {
          let i = 1,
            n = id;
          while (ids.has(n)) n = id + "_" + i++;
          return n;
        },
      },
      "element-group": {
        isMermaidNode: (o) => !!o?._mermaidNode,
        isElementGroup: (o) => !!o?._isElementGroup,
        isInsideElementGroup: () => false,
        setElementGroupsCtrlPick: noop,
      },
      "image-radius": {
        FABRIC_EXTRA_PROPS: props,
        applyRectCornerRadius: noop,
      },
      "style-presets": {
        ensureStyleRenderer: noop,
        noteGlassBackdropSourceChange: noop,
      },
      "fabric-text-edit": { installTextEditScrollLock: noop },
      "image-crop": { installImageCropGestures: noop },
      tools: { getActiveDocument: () => null, setActiveDocument: noop },
      project: { documentFromCanvasJson: () => null },
      "fabric-json": {
        loadFabricJSON: async (c, j) => {
          await c.loadFromJSON(j);
          libs["diagram-nodes"].restoreLiveCanvasMermaid(c, j);
          libs.connectors.restoreMarkupObjects(c);
        },
      },
    };
    window.newCanvas = (w = 600, h = 400) => {
      const el = document.createElement("canvas");
      document.body.appendChild(el);
      return new fabric.Canvas(el, {
        width: w,
        height: h,
        enableRetinaScaling: false,
      });
    };
    window.loadModule = (name, body) => {
      const e = (libs[name] = {});
      new Function("exports", "require", body)(
        e,
        (key) => libs[key.split("/").pop()] || {},
      );
    };
  });
  for (const name of [
    "mermaid",
    "mermaid-layout",
    "snap-guides",
    "diagram-snap",
    "connectors",
    "diagram-nodes",
    "editor",
  ]) {
    const code = ts.transpileModule(
      fs.readFileSync(join(__dirname, "fixtures", name + ".ts"), "utf8"),
      {
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.CommonJS,
        },
      },
    ).outputText;
    await page.evaluate(([n, s]) => loadModule(n, s), [name, code]);
  }
  await page.evaluate(() => {
    window.makeEditor = async function (registerProperties = true) {
      if (registerProperties) fabric.FabricObject.customProperties = props;
      window.state = null;
      function Editor() {
        window.state = libs.editor.useCanvasState();
        return null;
      }
      preact.render(preact.h(Editor, {}), document.querySelector("#state"));
      window.c1 = newCanvas(800, 400);
      window.c2 = newCanvas(800, 400);
      const a = libs.mermaid.canvasJsonFromMermaid("flowchart TD\nA-->B", {
        width: 800,
        height: 400,
      });
      await libs["fabric-json"].loadFabricJSON(c1, a);
      c1.item(0).item(0).set({ fill: "#f64297" });
      c1.add(
        new fabric.Textbox("Stand-alone note", {
          left: 2,
          top: 2,
          _id: "annotation",
        }),
      );
      c1.backgroundColor = "#4a9cd3";
      c2.add(
        new fabric.Textbox("Page B only", {
          left: 2,
          top: 2,
          _id: "B_page_note",
        }),
      );
      state.registerCanvas("page1", c1);
      state.registerCanvas("page2", c2);
      state.setActiveCanvas("page1");
      window.snapshot = () => ({
        a: c1.getObjects().map((i) => i._id),
        b: c2.getObjects().map((i) => i._id),
        bg1: c1.backgroundColor,
        bg2: c2.backgroundColor,
        dir1: c1._mermaid?.direction,
        dir2: c2._mermaid?.direction,
        fill: c1.item(0)?.item?.(0).fill,
      });
      // The hook takes its initial history snapshot after 100 ms.
      await delay(150);
    };
    window.makeDragCanvas = () => {
      window.c = newCanvas(800, 500);
      libs["snap-guides"].installSnapGuides(c);
      libs["diagram-nodes"].installDiagramCanvas(c);
      window.a = new fabric.Rect({
        left: 100,
        top: 100,
        width: 80,
        height: 60,
        strokeWidth: 0,
        fill: "#add",
        _mermaidNode: true,
        _id: "A",
      });
      window.b = new fabric.Rect({
        left: 470,
        top: 310,
        width: 80,
        height: 60,
        strokeWidth: 0,
        fill: "#ada",
        _mermaidNode: true,
        _id: "B",
      });
      window.p = libs.connectors.createConnector("arrow", 800, 500);
      libs.connectors.applyConnectorPatch(p, {
        start: { x: 180, y: 130 },
        end: { x: 470, y: 340 },
      });
      c.add(p, a, b);
      libs.connectors.decorateMarkupObject(p);
      libs.connectors.bindConnectorEnds(c, p);
      c.renderAll();
    };
  });
  return page;
}
module.exports = { setup };
