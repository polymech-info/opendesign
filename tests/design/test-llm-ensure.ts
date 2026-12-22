import assert from "node:assert/strict";

import { llmPortCandidates, parseLlmUrl, resolveLlmServeKey } from "../../src/server/llm.ts";

assert.deepEqual(parseLlmUrl("http://127.0.0.1:8090"), {
  url: "http://127.0.0.1:8090",
  host: "127.0.0.1",
  port: 8090,
});
assert.equal(parseLlmUrl("http://127.0.0.1").port, 8090);

assert.deepEqual(llmPortCandidates(8090, true), [8090]);
assert.deepEqual(llmPortCandidates(8090, false, 3), [8090, 8091, 8092]);

const previous = process.env.OPEND_LLM_KEY;
delete process.env.OPEND_LLM_KEY;
const generated = resolveLlmServeKey();
assert.equal(generated.length, 48);
assert.equal(resolveLlmServeKey(), generated);
process.env.OPEND_LLM_KEY = "pinned-serve-key";
assert.equal(resolveLlmServeKey(), "pinned-serve-key");
if (previous === undefined) delete process.env.OPEND_LLM_KEY;
else process.env.OPEND_LLM_KEY = previous;

console.log("test-llm-ensure: ok");
