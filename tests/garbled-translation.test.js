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

test("a garbled translation saved earlier is asked for again and replaced; good ones and Kokborok stay", async () => {
  const good = { headline: "खबर", summary: "सार" };
  const trp = { headline: "Kok \u0995", summary: "Kok" };
  const story = {
    id: "2", headline: "H", summary: "S", headline_bn: "খবর", summary_bn: "সংক্ষেপ",
    translations: { hi: { headline: "\u09B8िक्किम", summary: "सार" }, ne: good, as: { headline: "খবৰ", summary: "সাৰাংশ" }, trp, trpb: trp },
  };
  const asked = [];
  const saved = [];
  const db = { listStories: async ({ status }) => (status === "approved" ? [story] : []), updateStory: async (id, f) => saved.push(f) };
  let answer = { hi: { headline: "\u09B8िक्किम", summary: "सार" } };
  const ai = { translate: async (s, codes) => (asked.push(codes), answer) };
  await fillMissingTranslations({ db, ai, log: () => {} });
  assert.deepEqual(saved, [], "a second garbled answer is not saved");
  answer = { hi: { headline: "सिक्किम", summary: "सार" } };
  await fillMissingTranslations({ db, ai, log: () => {} });
  assert.deepEqual(asked, [["hi"], ["hi"]]);
  assert.deepEqual(saved, [{ translations: { ...story.translations, hi: answer.hi } }]);
});

test("a number in another script is noticed too", () => {
  assert.equal(garbled("१५\u09EF ग्राम", "ne"), true);
  assert.equal(garbled("159 ग्राम, १५९ ग्राम", "ne"), false);
});

test("older published stories are repaired too, but only their garbled translations", async () => {
  const ok = { headline: "खबर", summary: "सार" };
  const full = (id, over = {}) => ({
    id, headline: "H", summary: "S", headline_bn: "খবর", summary_bn: "সংক্ষেপ",
    translations: { hi: ok, ne: ok, as: { headline: "খবৰ", summary: "সাৰাংশ" }, trp: { headline: "K", summary: "K" }, trpb: { headline: "ক", summary: "ক" }, ...over },
  });
  const all = Array.from({ length: 450 }, (_, i) => full(String(i)));
  all[420] = full("420", { hi: { headline: "\u09B8िक्किम", summary: "सार" }, ne: undefined }); // Nepali was never made
  all[430] = { ...full("430"), translations: {} }; // never translated: left alone
  const db = {
    listStories: async ({ status, limit, offset = 0 }) => (status === "approved" ? all.slice(offset, offset + limit) : []),
    updateStory: async (id, f) => saved.push([id, f.translations.hi]),
  };
  const saved = [];
  const asked = [];
  const ai = { translate: async (s, codes) => (asked.push(codes), { hi: ok }) };
  assert.equal(await fillMissingTranslations({ db, ai, log: () => {} }), 1);
  assert.deepEqual(asked, [["hi"]]);
  assert.deepEqual(saved, [["420", ok]]);
});

test("English letters inside a word and a misspelt Tripura are noticed; English names with an ending are fine", () => {
  assert.equal(garbled("৮০ হাজাৰ গanja গছ", "as"), true);
  assert.equal(garbled("खawzawl में सप्ताह", "hi"), true);
  assert.equal(garbled("त्रिपूरकी महिला", "ne"), true);
  assert.equal(garbled("त्रिपुराकी महिला BSFको L2 टोली, SKOCH पुरस्कार", "ne"), false);
  assert.equal(garbled("BSFৰ অভিযান ২০26 PM Modi", "as"), false);
});

test("when all languages together fail, they are asked for one at a time; not when the limit is used up", async () => {
  const story = { id: "3", headline: "H", summary: "S", headline_bn: "খবর", summary_bn: "সংক্ষেপ", translations: { trp: { headline: "K", summary: "K" }, trpb: { headline: "ক", summary: "ক" }, as: { headline: "খবৰ", summary: "সাৰাংশ" } } };
  const ok = { headline: "खबर", summary: "सार" };
  const run = async (message) => {
    const asked = [];
    const saved = [];
    const db = { listStories: async ({ status }) => (status === "approved" ? [story] : []), updateStory: async (id, f) => saved.push(f.translations) };
    const ai = {
      translate: async (s, codes) => {
        asked.push(codes.join());
        if (codes.length > 1 || codes[0] === "ne") throw new Error(message);
        return { [codes[0]]: ok };
      },
    };
    await fillMissingTranslations({ db, ai, log: () => {} });
    return { asked, saved };
  };
  const bad = await run("The answer was not JSON.");
  assert.deepEqual(bad.asked, ["hi,ne", "hi", "ne"]);
  assert.deepEqual(bad.saved, [{ ...story.translations, hi: ok }]);
  const limit = await run("Gemini error 429: the free daily limit is used up");
  assert.deepEqual(limit, { asked: ["hi,ne"], saved: [] });
});
