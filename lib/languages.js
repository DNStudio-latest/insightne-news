// The languages readers can choose. English is the original; the others are translated by Gemini
// (Bengali can also be written by hand in the editors). Safe to use in the browser too.
export const LANGUAGES = [
  { code: "en", name: "English", english: "English" },
  { code: "bn", name: "বাংলা", english: "Bengali" },
  { code: "hi", name: "हिन्दी", english: "Hindi" },
  { code: "as", name: "অসমীয়া", english: "Assamese" },
  { code: "ne", name: "नेपाली", english: "Nepali" },
  { code: "trp", name: "Kokborok (Roman)", english: "Kokborok", html: "trp" },
  // The same Kokborok, spelled in Bengali letters: many readers in Tripura read it that way.
  { code: "trpb", name: "ককবরক (বাংলা লিপি)", english: "Kokborok (Bengali script)", html: "trp-Beng" },
];
export const LANGUAGE_CODES = LANGUAGES.map((l) => l.code);
export const TRANSLATED = LANGUAGE_CODES.filter((c) => c !== "en");
export const validLang = (code) => (LANGUAGE_CODES.includes(code) ? code : "en");
// The language tag for the page's lang="" attribute (Kokborok in Bengali letters is "trp-Beng").
export const htmlLang = (code) => LANGUAGES.find((l) => l.code === code)?.html || validLang(code);

// Each language has its own web address: English at the plain address (/story/x), the others with a prefix
// (/bn/story/x). Only these languages are offered to search engines; the others are readable but set to
// "noindex" until their machine translations have been reviewed. Bengali is the first to be indexed.
export const INDEXED_LANGUAGES = ["en", "bn"];

// "/story/x" in a language -> "/bn/story/x" ("/" -> "/bn"). English keeps the plain address.
export function langPath(code, path = "/") {
  const clean = path.startsWith("/") ? path : `/${path}`;
  if (!code || code === "en" || !LANGUAGE_CODES.includes(code)) return clean;
  return clean === "/" ? `/${code}` : `/${code}${clean}`;
}

// "/bn/story/x" -> { lang: "bn", path: "/story/x" }; "/story/x" -> { lang: "en", path: "/story/x" }.
export function splitLangPath(pathname) {
  const m = /^\/([a-z]{2,4})(\/.*)?$/.exec(pathname || "");
  if (m && m[1] !== "en" && LANGUAGE_CODES.includes(m[1])) return { lang: m[1], path: m[2] || "/" };
  return { lang: "en", path: pathname || "/" };
}

// A story's text in a language: Bengali lives in its own columns (headline_bn …), the others in "translations".
export function storyText(story, field, code) {
  if (!story) return "";
  if (code === "bn") return story[`${field}_bn`]?.trim() || story[field] || "";
  if (code !== "en") {
    const t = story.translations || {};
    // Kokborok in Bengali letters shows the Roman version until it has been written (before English).
    return t[code]?.[field]?.trim() || (code === "trpb" && t.trp?.[field]?.trim()) || story[field] || "";
  }
  return story[field] || "";
}

// The translations stored after a save. A changed English text clears the machine versions (they are made again at
// the next run), but a Kokborok version typed in the same form is kept. `kok` (Roman script) and `kokBn` (Bengali
// script) are each { headline, summary } to set it, null to remove it (the collector writes it again), or undefined
// when the form had no such boxes.
export function translationsAfterEdit(existing, englishChanged, kok, kokBn) {
  const out = englishChanged ? {} : { ...(existing?.translations || {}) };
  for (const [code, value] of [["trp", kok], ["trpb", kokBn]]) {
    if (value === undefined) continue;
    if (value) out[code] = value;
    else delete out[code];
  }
  return out;
}

// The AI sometimes puts letters of another Indian script in the middle of a word (Malayalam letters in a Bengali headline).
// True when a text has letters or numbers that do not belong to the language. The danda (।) is shared by all of them.
const SCRIPT = { bn: "Bengali", as: "Bengali", trpb: "Bengali", hi: "Devanagari", ne: "Devanagari", trp: "Latin" };
export function garbled(text, code) {
  if (!SCRIPT[code]) return false;
  // An English letter straight after a native one ("গanja"), and "Tripura" misspelt. An English name with an ending (BSFको) is fine.
  if (SCRIPT[code] !== "Latin" && /(?=[\p{L}\p{M}])[\p{Script=Bengali}\p{Script=Devanagari}][A-Za-z]|त्रिपू/u.test(String(text || ""))) return true;
  const letters = String(text || "").match(/[\p{L}\p{M}\p{Nd}]/gu) || [];
  const own = new RegExp(`[\\p{Script_Extensions=${SCRIPT[code]}}\\p{Script_Extensions=Latin}\\p{Script=Inherited}0-9]`, "u");
  return letters.some((c) => !own.test(c));
}

const savedTranslation = (story, code) => (code === "bn" ? { headline: story.headline_bn, summary: story.summary_bn } : story.translations?.[code]);

// Which saved translations are garbled. Kokborok is never counted, because editors correct it by hand.
export function garbledLanguages(story) {
  return TRANSLATED.filter((code) => {
    const t = savedTranslation(story, code);
    return !code.startsWith("trp") && Boolean(t?.summary?.trim()) && garbled(`${t.headline || ""} ${t.summary}`, code);
  });
}

// Which translations a story still needs: the ones not made yet, and the saved ones that are garbled.
export function missingLanguages(story) {
  const bad = garbledLanguages(story);
  return TRANSLATED.filter((code) => bad.includes(code) || !savedTranslation(story, code)?.summary?.trim());
}
