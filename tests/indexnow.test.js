import { test } from "node:test";
import assert from "node:assert/strict";
import { settings } from "../lib/config.js";
import { INDEXNOW_KEY, storyAddresses, submitToIndexNow, indexStoryNow } from "../lib/indexnow.js";

const ok = () => new Response("", { status: 200 });
const status = (code) => new Response("", { status: code });
const noPause = { pauseMs: 0 };

test("a story with Bengali text gives both addresses, one without gives English only", () => {
  const base = settings.siteUrl.replace(/\/$/, "");
  assert.deepEqual(storyAddresses({ slug: "abc-123", summary_bn: "বাংলা" }), [`${base}/story/abc-123`, `${base}/bn/story/abc-123`]);
  assert.deepEqual(storyAddresses({ slug: "abc-123", summary_bn: "  " }), [`${base}/story/abc-123`]);
  assert.deepEqual(storyAddresses({}), []);
});

test("the request names the site host, the key and the key file under the same host", async () => {
  let sent;
  const fetchFn = async (url, init) => { sent = { url: String(url), body: JSON.parse(init.body) }; return ok(); };
  const result = await submitToIndexNow(["https://x/story/a", "https://x/story/a"], { fetchFn, ...noPause });
  const host = new URL(settings.siteUrl).host;
  assert.equal(sent.url, "https://api.indexnow.org/indexnow");
  assert.equal(sent.body.host, host);
  assert.equal(sent.body.key, INDEXNOW_KEY);
  assert.equal(sent.body.keyLocation, `https://${host}/${INDEXNOW_KEY}.txt`);
  assert.deepEqual(sent.body.urlList, ["https://x/story/a"]);
  assert.equal(result.sent, 1);
});

test("a server error is retried and a later success counts", async () => {
  const answers = [status(500), status(429), ok()];
  let calls = 0;
  const fetchFn = async () => answers[calls++];
  const result = await submitToIndexNow(["https://x/story/a"], { fetchFn, ...noPause });
  assert.equal(calls, 3);
  assert.equal(result.status, 200);
});

test("a rejected request (400) is not retried and throws", async () => {
  let calls = 0;
  const fetchFn = async () => { calls++; return status(400); };
  await assert.rejects(submitToIndexNow(["https://x/story/a"], { fetchFn, ...noPause }), /IndexNow answered 400/);
  assert.equal(calls, 1);
});

test("nothing is sent while INDEXNOW_ON is not 1", async () => {
  const before = process.env.INDEXNOW_ON;
  delete process.env.INDEXNOW_ON;
  let calls = 0;
  const fetchFn = async () => { calls++; return ok(); };
  const result = await indexStoryNow({ slug: "a", status: "approved" }, { fetchFn });
  if (before !== undefined) process.env.INDEXNOW_ON = before;
  assert.equal(calls, 0);
  assert.equal(result.skipped, true);
});

test("when switched on, only approved stories are sent", async () => {
  const before = process.env.INDEXNOW_ON;
  process.env.INDEXNOW_ON = "1";
  let calls = 0;
  const fetchFn = async () => { calls++; return ok(); };
  try {
    await indexStoryNow({ slug: "a", status: "pending" }, { fetchFn });
    assert.equal(calls, 0);
    await indexStoryNow({ slug: "a", status: "approved" }, { fetchFn });
    assert.equal(calls, 1);
  } finally {
    if (before === undefined) delete process.env.INDEXNOW_ON; else process.env.INDEXNOW_ON = before;
  }
});
