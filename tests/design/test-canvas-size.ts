import assert from "node:assert/strict";

import { formatDesignLength, parseDesignLength } from "../../src/client/lib/canvas-rulers.ts";
import {
  canvasOrientation,
  matchCanvasSize,
  normalizeCanvasSize,
  orientedCanvasSize,
} from "../../src/client/lib/canvas-size.ts";

assert.equal(canvasOrientation(794, 1123), "portrait");
assert.equal(canvasOrientation(1123, 794), "landscape");
assert.equal(canvasOrientation(1080, 1080), "square");

assert.deepEqual(orientedCanvasSize(794, 1123, "landscape"), { width: 1123, height: 794 });
assert.deepEqual(orientedCanvasSize(1123, 794, "portrait"), { width: 794, height: 1123 });

assert.equal(matchCanvasSize(794, 1123)?.label, "A4 Portrait");
assert.equal(matchCanvasSize(1123, 794)?.label, "A4 Landscape");
assert.equal(matchCanvasSize(559, 397)?.label, "A6 Landscape");

assert.equal(normalizeCanvasSize(50, 1080), null);
assert.deepEqual(normalizeCanvasSize(9000, 1080), { width: 8192, height: 1080 });

const a4w = formatDesignLength(794, "mm", 794);
const a4h = formatDesignLength(1123, "mm", 1123);
assert.equal(normalizeCanvasSize(parseDesignLength(a4w, "mm", 794)!, 1123)?.width, 794);
assert.equal(normalizeCanvasSize(794, parseDesignLength(a4h, "mm", 1123)!)?.height, 1123);
assert.deepEqual(
  normalizeCanvasSize(parseDesignLength("210", "mm", 1)!, parseDesignLength("297", "mm", 1)!),
  { width: 794, height: 1123 },
);

console.log("test-canvas-size: ok");
