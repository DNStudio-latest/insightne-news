import { test } from "node:test";
import assert from "node:assert/strict";
import { garbled } from "../lib/languages.js";
import { fillMissingTranslations } from "../lib/pipeline.js";

test("letters of another script are noticed; normal text, English names and numbers are fine", () => {
  assert.equal(garbled("রিভার প\u0D4D\u0D32\u0D3Eন্টেশন পার্কে", "bn"), true);
  assert.equal(garbled("चकमा \u0995\u09BEउंसिल", "hi"), true);
  assert.equal(garbled("রিভার প্ল্যান্টেশন পার্কে BSF ১.০৫ লাখ গাছ ধ্বংস করল। ₹500", "bn"), false);
  assert.equal(garbled("त्रिपुरा पुलिस ने 1.05 लाख पौधे नष्ट किए।", "hi"), false);
  assert.equal(garbled("অসমৰ মুখ্যমন্ত্ৰীয়ে কয়", "as"), false);
  assert.equal(garbled("Tripura ni kókborok", "trp"), false);
});

test("a garbled translation is not saved, the good one is", async () => {
  const saved = [];
  const story = { id: "1", headline: "H", summary: "S", translations: {} };
  const db = { listStories: async ({ status }) => (status === "approved" ? [story] : []), updateStory: async (id, f) => saved.push(f) };
  const ai = { translate: async () => ({ bn: { headline: "খবর \u0D32", summary: "সংক্ষেপ" }, hi: { headline: "खबर", summary: "सार" } }) };
  await fillMissingTranslations({ db, ai, log: () => {} });
  assert.deepEqual(saved, [{ translations: { hi: { headline: "खबर", summary: "सार" } } }]);
});
