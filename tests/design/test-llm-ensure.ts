import assert from "node:assert/strict";

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { llmPortCandidates, parseLlmUrl, resolveServeKey } from "../../src/server/llm.ts";

assert.deepEqual(parseLlmUrl("http://127.0.0.1:8090"), {
  url: "http://127.0.0.1:8090",
  host: "127.0.0.1",
  port: 8090,
});
assert.equal(parseLlmUrl("http://127.0.0.1").port, 8090);

assert.deepEqual(llmPortCandidates(8090, true), [8090]);
assert.deepEqual(llmPortCandidates(8090, false, 3), [8090, 8091, 8092]);

const prevKey = process.env.OPEND_LLM_KEY;
delete process.env.OPEND_LLM_KEY;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opend-llm-key-"));
const first = resolveServeKey(dir);
const second = resolveServeKey(dir);
assert.ok(first.length >= 16);
assert.equal(first, second);
process.env.OPEND_LLM_KEY = "from-env";
assert.equal(resolveServeKey(dir), "from-env");
if (prevKey == null) delete process.env.OPEND_LLM_KEY;
else process.env.OPEND_LLM_KEY = prevKey;
fs.rmSync(dir, { recursive: true, force: true });

console.log("test-llm-ensure: ok");
