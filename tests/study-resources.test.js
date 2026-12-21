import test from "node:test";
import assert from "node:assert/strict";
import { settings } from "../lib/config.js";

// Guards the data behind /study-resources: every item needs a title, seller, price and a Testkart affiliate link.
test("study resources: every item is complete and links to Testkart", () => {
  const items = settings.studyResources?.items || [];
  assert.ok(items.length > 0, "at least one item");
  const urls = new Set();
  for (const it of items) {
    assert.ok(it.title && it.type && it.seller, `incomplete item: ${JSON.stringify(it)}`);
    assert.ok(Number.isFinite(it.price) && it.price > 0, `bad price for ${it.title}`);
    assert.match(it.url, /^https:\/\/testkart\.in\/_api\/affiliate\/visit\?ref=[\w-]+$/, `bad link for ${it.title}`);
    assert.ok(!urls.has(it.url), `duplicate link for ${it.title}`);
    urls.add(it.url);
  }
});

// Tools we use (ElevenLabs): each needs a title, a plain description and an https link.
test("study resources: every tool is complete", () => {
  for (const t of settings.studyResources?.tools || []) {
    assert.ok(t.title && t.text, `incomplete tool: ${JSON.stringify(t)}`);
    assert.match(t.url, /^https:\/\/[\w.-]+\/[\w-]+$/, `bad link for ${t.title}`);
  }
});
