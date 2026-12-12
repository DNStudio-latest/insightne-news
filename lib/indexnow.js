// IndexNow: tells Bing (and other IndexNow search engines) about a newly published story, so they fetch it soon
// instead of waiting to find it. Only public story addresses are sent. On when settings.json "indexNow" has
// enabled: true (or INDEXNOW_ON=1 is set on the server); INDEXNOW_ON=0 turns it off.
// The key is public by design: the key file public/<key>.txt proves to the search engine that this site owns it.
import { settings } from "./config.js";
import { langPath } from "./languages.js";

export const INDEXNOW_KEY = "ce2033fd4ac643d5a7442ef6a7313557";
const ENDPOINT = "https://api.indexnow.org/indexnow";

export const indexNowOn = () => process.env.INDEXNOW_ON !== "0" && (process.env.INDEXNOW_ON === "1" || settings.indexNow?.enabled === true);

// The English address of a story, plus the Bengali one when the story has Bengali text (same rule as the sitemap).
export function storyAddresses(story) {
  if (!story?.slug) return [];
  const path = `/story/${story.slug}`;
  const urls = [new URL(langPath("en", path), settings.siteUrl).toString()];
  if (story.summary_bn?.trim()) urls.push(new URL(langPath("bn", path), settings.siteUrl).toString());
  return urls;
}

// Sends the addresses in one request. Retries up to three times on network errors, 429 and 5xx; other errors stop at once.
export async function submitToIndexNow(urls, { fetchFn = fetch, attempts = 3, pauseMs = 2000 } = {}) {
  const list = [...new Set(urls.filter(Boolean))];
  if (!list.length) return { sent: 0 };
  const host = new URL(settings.siteUrl).host;
  const body = JSON.stringify({ host, key: INDEXNOW_KEY, keyLocation: `https://${host}/${INDEXNOW_KEY}.txt`, urlList: list });
  let lastError = null;
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await fetchFn(ENDPOINT, {
        method: "POST",
        headers: { "content-type": "application/json; charset=utf-8" },
        body,
        signal: AbortSignal.timeout(15000),
      });
      // 200 = accepted, 202 = received and the key check is pending. Both mean the search engine has the addresses.
      if (res.status === 200 || res.status === 202) return { sent: list.length, status: res.status };
      lastError = new Error(`IndexNow answered ${res.status}`);
      if (res.status !== 429 && res.status < 500) break;
    } catch (err) {
      lastError = err;
    }
    if (i < attempts) await new Promise((r) => setTimeout(r, pauseMs * i));
  }
  throw lastError;
}

// Used when a story is published. Does nothing unless switched on, and only for approved stories.
export async function indexStoryNow(story, options = {}) {
  if (!indexNowOn() || story?.status !== "approved") return { sent: 0, skipped: true };
  return submitToIndexNow(storyAddresses(story), options);
}
