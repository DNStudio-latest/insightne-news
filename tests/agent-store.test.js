// The news collector runs on GitHub and saves on the MilesWeb server through /api/agent-store.
// These checks run the collector through that connection, so an answer that changes its type on the way is noticed.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "insightne-agent-store-"));
process.env.LOCAL_DB_FILE = path.join(tmp, "db.json");
process.env.AGENT_STORE_TOKEN = "test-token";
delete process.env.SUPABASE_URL;
delete process.env.USE_SQLITE;

const { createLocalDb } = await import("../lib/db.js");
const { importJsonStore } = await import("../lib/sqlite-db.js");
const { decode, encode, remoteStore } = await import("../lib/agent-store.js");
const { runPipeline } = await import("../lib/pipeline.js");

// Answers like app/api/agent-store/route.js does.
async function withServer(answer, work) {
  const server = http.createServer(async (req, res) => {
    let text = "";
    for await (const chunk of req) text += chunk;
    const { method, args } = decode(text);
    try {
      const result = await answer(method, args);
      res.end(encode({ ok: true, result: result === undefined ? null : result }));
    } catch (err) {
      res.statusCode = 500;
      res.end(encode({ ok: false, error: String(err?.message || err) }));
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  process.env.AGENT_STORE_URL = `http://127.0.0.1:${server.address().port}/api/agent-store`;
  try {
    await work(remoteStore("db"));
  } finally {
    delete process.env.AGENT_STORE_URL;
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}

const settings = { minimumScore: 6, onlyArticlesNewerThanHours: 48, maxArticlesPerRun: 200, autoPublish: { enabled: false } };
const articles = ["New bridge opens in Udaipur", "Book fair starts in Agartala"].map((title, i) => ({
  url: `https://example.com/${i}`, link: `https://example.com/${i}`, sourceName: "Example", title, snippet: "", publishedAt: new Date().toISOString(),
}));
const ai = {
  score: async (batch) => new Map(batch.map((a) => [a.id, 7])),
  group: async (list) => list.map((a) => ({ articleIds: [a.id], existingStoryId: null })),
  summarize: async (items) => ({ headline: `Our headline: ${items[0].title}`, summary: "A calm summary written in fresh words for readers.", region: "Tripura", topic: null, needsCheck: false, checkReasons: [] }),
};
const collect = (db) => runPipeline({ db, ai, sources: [], settings, log: () => {}, fetchFeeds: async () => ({ articles: articles.map((a) => ({ ...a })), okCount: 1, failed: [] }) });

async function collectTwice(db) {
  const first = await collect(db);
  assert.equal(first.error, null);
  assert.equal(first.articles_new, 2);
  assert.equal(first.stories_created, 2);
  const second = await collect(db);
  assert.equal(second.error, null);
  assert.equal(second.articles_new, 0, "links that were already collected are not collected again");
  assert.equal((await db.listStories({ status: "pending", limit: 10 })).length, 2);
}

test("the collector works over the connection and collects nothing twice (data file)", async () => {
  const store = createLocalDb();
  await withServer((method, args) => store[method](...args), collectTwice);
});

test("the collector works over the connection and collects nothing twice (SQLite)", async () => {
  importJsonStore({ stories: [], sources: [], seen: {}, runs: [] }, path.join(tmp, "db.sqlite"));
  process.env.USE_SQLITE = "1";
  try {
    const store = createLocalDb();
    await withServer((method, args) => store[method](...args), collectTwice);
  } finally {
    delete process.env.USE_SQLITE;
  }
});

test("an answer that is not a list stops the run, so known links are never taken as new", async () => {
  await withServer(async (method) => (method === "seenUrls" ? {} : null), async (db) => {
    await assert.rejects(db.seenUrls(["https://example.com/0"]), /did not send a list/);
  });
});
