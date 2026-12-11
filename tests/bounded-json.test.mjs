import assert from "node:assert/strict";
import { test } from "node:test";
import { readBoundedJson } from "../backend/lib/bounded-json.ts";

const request = (body, headers = {}) => new Request("https://moneyfeed.example/api/test", {
  method: "POST", headers, body,
});

test("bounded JSON accepts a valid body at the byte limit", async () => {
  const body = JSON.stringify({ name: "é" });
  const result = await readBoundedJson(request(body), Buffer.byteLength(body));
  assert.deepEqual(result, { status: "ok", value: { name: "é" } });
  assert.deepEqual(await readBoundedJson(request(body), body.length), { status: "too_large" });
});

test("bounded JSON rejects oversized declared and chunked bodies", async () => {
  const declared = await readBoundedJson(request("{}", { "content-length": "1000" }), 20);
  assert.deepEqual(declared, { status: "too_large" });
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"name":"'));
      controller.enqueue(new TextEncoder().encode("x".repeat(100)));
      controller.enqueue(new TextEncoder().encode('"}'));
      controller.close();
    },
  });
  const chunked = new Request("https://moneyfeed.example/api/test", { method: "POST", body: stream, duplex: "half" });
  assert.deepEqual(await readBoundedJson(chunked, 32), { status: "too_large" });
});

test("bounded JSON rejects malformed and invalid UTF-8 input", async () => {
  assert.deepEqual(await readBoundedJson(request("{"), 20), { status: "invalid" });
  assert.deepEqual(await readBoundedJson(request(new Uint8Array([0xff])), 20), { status: "invalid" });
});
