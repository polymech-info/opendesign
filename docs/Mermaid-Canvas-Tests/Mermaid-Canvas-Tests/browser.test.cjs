const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { setup } = require("./runtime.cjs");
let browser;
before(async () => {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    headless: true,
  });
});
after(async () => {
  await browser?.close();
});

function check(label, run) {
  test(label, { timeout: 30000 }, async () => {
    const page = await setup(browser);
    try {
      await run(page);
    } finally {
      await page.close();
    }
  });
}

check(
  "Serializing via the editor retains diagram metadata without global registration",
  async (page) => {
    const result = await page.evaluate(async () => {
      await makeEditor(false);
      const j = JSON.parse(state.getCanvasJSON());
      return j.objects.map((o) => [o._id, !!o._mermaidNode, !!o._isConnector]);
    });
    assert.deepEqual(result, [
      ["A", true, false],
      ["B", true, false],
      ["edge_1", false, true],
      ["annotation", false, false],
    ]);
  },
);

check(
  "Control case: explicit toObject properties preserve the graph and restored path",
  async (page) => {
    const data = await page.evaluate(async () => {
      await makeEditor(false);
      const serialized = JSON.stringify(c1.toObject(props));
      const g = libs.mermaid.mermaidFromCanvasJson(serialized).graph;
      return [g.nodes.length, g.edges.length, c1.item(2).path.length > 0];
    });
    assert.deepEqual(data, [2, 1, true]);
  },
);

check(
  "Changing direction retains unrelated content, styles and background",
  async (page) => {
    const [before, after] = await page.evaluate(async () => {
      await makeEditor();
      const first = snapshot();
      await state.setMermaidDirection("LR");
      return [first, snapshot()];
    });
    assert.deepEqual(after, { ...before, dir1: "LR" });
  },
);

check(
  "Undo restores the page from before the direction change",
  async (page) => {
    const [before, after] = await page.evaluate(async () => {
      await makeEditor();
      const first = snapshot();
      await state.setMermaidDirection("LR");
      await delay(20);
      state.undo();
      await delay(150);
      return [first, snapshot()];
    });
    assert.deepEqual(after, before);
  },
);

check(
  "Switching pages while layout waits cannot overwrite the destination",
  async (page) => {
    const [before, after] = await page.evaluate(async () => {
      await makeEditor();
      const first = snapshot(),
        render = renderSVG;
      let wake;
      const block = new Promise((resolve) => (wake = resolve));
      window.renderSVG = async (s) => {
        await block;
        return render(s);
      };
      const done = state.setMermaidDirection("BT");
      state.setActiveCanvas("page2");
      await delay(10);
      wake();
      await done;
      return [first, snapshot()];
    });
    assert.deepEqual(
      [after.b, after.bg2, after.dir2],
      [before.b, before.bg2, before.dir2],
    );
  },
);

check("An arrow-key nudge also moves the bound endpoint", async (page) => {
  const [dx, dEdge] = await page.evaluate(async () => {
    await makeEditor();
    const node = c1.item(0),
      edge = c1.item(2);
    c1.setActiveObject(node);
    await delay(10);
    const x = node.left,
      edgeX = edge._connector.start.x;
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", shiftKey: true }),
    );
    window.dispatchEvent(
      new KeyboardEvent("keyup", { key: "ArrowRight", shiftKey: true }),
    );
    return [node.left - x, edge._connector.start.x - edgeX];
  });
  assert.equal(dx, 10);
  assert.equal(dEdge, dx);
});

check(
  "One pointer sample moves a bound endpoint by the full drag distance",
  async (page) => {
    await page.evaluate(() => makeDragCanvas());
    await page.mouse.move(121, 117);
    await page.mouse.down();
    await page.mouse.move(151, 117, { steps: 1 });
    await page.mouse.up();
    const { node, endpoint, bound } = await page.evaluate(() => ({
      node: a.left,
      endpoint: p._connector.start.x,
      bound: p._from,
    }));
    assert.equal(bound, "A");
    assert.equal(node, 130);
    assert.equal(endpoint, node + 80);
  },
);

check("Alt bypasses delayed grid snapping during a pause", async (page) => {
  await page.evaluate(() => makeDragCanvas());
  await page.keyboard.down("Alt");
  await page.mouse.move(121, 117);
  await page.mouse.down();
  await page.mouse.move(147, 117, { steps: 2 });
  await page.waitForTimeout(170);
  await page.mouse.up();
  await page.keyboard.up("Alt");
  assert.equal(await page.evaluate(() => a.left), 126);
});

check(
  "Final grid snap is reflected in the spec before canvas history runs",
  async (page) => {
    await page.evaluate(() => {
      window.c = newCanvas(800, 500);
      libs["snap-guides"].installSnapGuides(c);
      libs["diagram-nodes"].installDiagramCanvas(c);
      window.p = libs.connectors.createConnector("arrow", 800, 500);
      libs.connectors.applyConnectorPatch(p, {
        start: { x: 120, y: 115 },
        end: { x: 460, y: 115 },
      });
      c.add(p);
      libs.connectors.decorateMarkupObject(p);
      c.on("object:modified", () => {
        window.saved = { ...p._connector.start };
      });
      c.renderAll();
    });
    await page.mouse.move(160, 115);
    await page.mouse.down();
    await page.mouse.move(177, 134, { steps: 2 });
    await page.mouse.up();
    const [stored, final] = await page.evaluate(() => [
      window.saved,
      p._connector.start,
    ]);
    assert.deepEqual(stored, final);
  },
);

check(
  "Direct Fabric loading puts the visible shape at its group position",
  async (page) => {
    const offset = await page.evaluate(async () => {
      const c = newCanvas(800, 400);
      await c.loadFromJSON(
        libs.mermaid.canvasJsonFromMermaid("flowchart LR\nA-->B", {
          width: 800,
          height: 400,
        }),
      );
      const g = c.item(0),
        shape = g.item(0);
      shape.setCoords();
      const rect = shape.getBoundingRect();
      return [rect.left - g.left, rect.top - g.top];
    });
    assert.ok(
      offset.every((v) => Math.abs(v) <= 2),
      "Shape offset " + JSON.stringify(offset),
    );
  },
);

check(
  "Nested Mermaid SVG bounds include every ancestor transform",
  async (page) => {
    const delta = await page.evaluate(async () => {
      const chart =
        "flowchart TD\nsubgraph outer[Outer]\nsubgraph inner[Inner]\nA-->B\nend\nend\nC-->D";
      const svg = await renderSVG(chart);
      const host = document.createElement("div");
      host.innerHTML = svg;
      document.body.appendChild(host);
      const root = host.querySelector("svg"),
        vb = root.viewBox.baseVal;
      const g = [...root.querySelectorAll("g.node")].find(
        (el) => el.textContent.trim() === "A",
      );
      const box = g.getBBox();
      const matrix = root.getScreenCTM().inverse().multiply(g.getScreenCTM());
      const pt = new DOMPoint(box.x, box.y).matrixTransform(matrix);
      const id = root.id;
      host.remove();
      const recorded = libs["mermaid-layout"].extractMermaidLayout(svg, id)
        .nodes.A;
      return [recorded.x - (pt.x - vb.x), recorded.y - (pt.y - vb.y)];
    });
    assert.ok(
      delta.every((v) => Math.abs(v) < 0.05),
      "Measurement error " + JSON.stringify(delta),
    );
  },
);

check(
  "Invalid Mermaid input cannot silently produce a partial canvas",
  async (page) => {
    const rejected = await page.evaluate(async () => {
      try {
        await libs["mermaid-layout"].canvasJsonFromMermaidLayout(
          "flowchart LR\nA -->",
          { width: 600, height: 400 },
        );
        return false;
      } catch {
        return true;
      }
    });
    assert.ok(
      rejected,
      "The renderer rejected the arrow without a destination. The import should reject it too.",
    );
  },
);

check(
  "Nearest exterior point projects perpendicularly onto a straight edge",
  async (page) => {
    const result = await page.evaluate(() =>
      libs["diagram-snap"].nearestBorderPoint(
        { left: 0, top: 0, right: 100, bottom: 100, cx: 50, cy: 50 },
        { x: 4, y: -12 },
      ),
    );
    assert.deepEqual(result, { x: 4, y: 0 });
  },
);

check("A dashed 132 px connector has visible gaps", async (page) => {
  const blanks = await page.evaluate(() => {
    const can = newCanvas(350, 160),
      path = libs.connectors.createConnector("line", 300, 200);
    path.set({ strokeWidth: 2 });
    libs.connectors.applyConnectorPatch(path, {
      start: { x: 20, y: 60 },
      end: { x: 152, y: 60 },
      dash: "dashed",
    });
    can.add(path);
    can.renderAll();
    return Array.from(
      { length: 132 },
      (_, i) => can.getContext().getImageData(i + 20, 60, 1, 1).data[3],
    ).filter((a) => !a).length;
  });
  assert.ok(
    blanks > 5 && blanks < 100,
    "Transparent pixels along shaft = " + blanks,
  );
});

check(
  "Renderer control: Mermaid accepts the six syntax fixtures with the expected graph sizes",
  async (page) => {
    const sizes = await page.evaluate(async () => {
      const out = [];
      for (const s of [
        "flowchart LR; A-->B; B-->C;",
        "flowchart LR\nA-->B; B-->C;",
        'flowchart TD\nA -->|"x|y"| B',
        "flowchart LR\nA:::hot --> B\nclassDef hot fill:#f00",
        "flowchart LR\nA & B --> C & D",
        "flowchart TD\nA-a --> user-2",
      ]) {
        const svg = await renderSVG(s);
        const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
        out.push([
          doc.querySelectorAll("g.node").length,
          doc.querySelectorAll("path.flowchart-link").length,
        ]);
      }
      return out;
    });
    assert.deepEqual(sizes, [
      [3, 2],
      [3, 2],
      [2, 1],
      [2, 1],
      [4, 4],
      [2, 1],
    ]);
  },
);
