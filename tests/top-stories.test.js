import { test } from "node:test";
import assert from "node:assert/strict";
import { topStories } from "../lib/top.js";

const story = (id, hoursAgo, kind = "original") => ({ id, kind, published_at: new Date(Date.now() - hoursAgo * 3600000).toISOString() });

test("an old story that many people read today is not in Top 5 today", async () => {
  const recent = [story("a", 2), story("b", 5), story("c", 20), story("d", 40), story("e", 60), story("f", 70)];
  const db = { mostRead: async () => [story("old", 24 * 49), recent[3], recent[1]], listStories: async () => recent };
  assert.deepEqual((await topStories(db)).map((s) => s.id), ["d", "b", "a", "c", "e"]);
});
