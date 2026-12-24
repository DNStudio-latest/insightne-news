// The six steps: COLLECT -> SELECT -> ARRANGE -> SUMMARIZE -> FLAG -> SAVE as pending.
import { fetchAllFeeds } from "./feeds.js";
import { checkSummaryFacts } from "./fact-check.js";
import { findCopiedPhrase, sensitiveKeywordReasons } from "./text.js";
import { aboutNortheast } from "./rules.js";
import { garbled, garbledLanguages, missingLanguages } from "./languages.js";

const SCORE_BATCH = 25;

async function inBatches(items, size, fn) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(await fn(items.slice(i, i + size)));
  return out;
}

// Runs fn on each item, a few at a time.
async function eachLimited(items, limit, fn) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) await fn(items[next++]);
    }),
  );
}

// Makes sure every article ends up in exactly one group, even if the AI missed or repeated one.
export function cleanGroups(groups, articleIds, existingIds) {
  const remaining = new Set(articleIds);
  const clean = [];
  for (const g of groups) {
    const ids = g.articleIds.filter((id) => remaining.has(id));
    ids.forEach((id) => remaining.delete(id));
    if (ids.length) clean.push({ articleIds: ids, existingStoryId: existingIds.has(g.existingStoryId) ? g.existingStoryId : null });
  }
  for (const id of remaining) clean.push({ articleIds: [id], existingStoryId: null });
  return clean;
}

export async function runPipeline({ db, ai, sources, settings, trusted = new Set(), fetchFeeds = fetchAllFeeds, log = console.log }) {
  const run = {
    started_at: new Date().toISOString(),
    practice_mode: Boolean(ai.noAi), // true = no-AI mode
    feeds_ok: 0,
    feeds_failed: [],
    articles_new: 0,
    articles_kept: 0,
    stories_created: 0,
    stories_updated: 0,
    auto_published: 0,
    error: null,
  };

  try {
    // 1. COLLECT
    log(`Checking ${sources.length} news feeds…`);
    const { articles, okCount, failed } = await fetchFeeds(sources, { newerThanHours: settings.onlyArticlesNewerThanHours });
    run.feeds_ok = okCount;
    run.feeds_failed = failed;
    failed.forEach((f) => log(`  ✗ Skipped ${f.name} (${f.feed}): ${f.error}`));

    const seen = await db.seenUrls(articles.map((a) => a.url));
    let fresh = articles.filter((a) => !seen.has(a.url));
    if (fresh.length > settings.maxArticlesPerRun) {
      log(`  ${fresh.length} new articles; only the newest ${settings.maxArticlesPerRun} are checked this time (cost limit).`);
      fresh = fresh.sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt))).slice(0, settings.maxArticlesPerRun);
    }
    fresh.forEach((a, i) => (a.id = `a${i + 1}`));
    run.articles_new = fresh.length;
    log(`  ${okCount} feeds worked, ${failed.length} failed. ${fresh.length} new articles.`);
    if (!fresh.length) return run;

    // 2. SELECT: score every new article. A batch that fails is not marked as seen, so it is retried next time.
    const scores = new Map();
    await inBatches(fresh, SCORE_BATCH, async (batch) => {
      try {
        const result = await ai.score(batch);
        const scored = batch.filter((a) => result.has(a.id));
        scored.forEach((a) => scores.set(a.id, result.get(a.id)));
        await db.markSeen(scored.map((a) => ({ url: a.url, source_name: a.sourceName, title: a.title, score: result.get(a.id) })));
      } catch (err) {
        log(`  ✗ Scoring failed for ${batch.length} articles (will retry next run): ${err.message}`);
        run.error = `Scoring: ${err.message}`;
      }
    });
    const passed = fresh.filter((a) => (scores.get(a.id) ?? 0) >= settings.minimumScore);
    // National and world news: only the most important few per run, so Northeast news always comes first.
    const outside = passed.filter((a) => !aboutNortheast(a)).sort((a, b) => scores.get(b.id) - scores.get(a.id));
    const dropped = new Set(outside.slice(settings.maxOutsideNortheastPerRun ?? 15).map((a) => a.id));
    if (dropped.size) log(`  ${dropped.size} less important national/world articles left out (limit ${settings.maxOutsideNortheastPerRun ?? 15} per run).`);
    const kept = passed.filter((a) => !dropped.has(a.id));
    run.articles_kept = kept.length;
    log(`  ${kept.length} articles scored ${settings.minimumScore} or more.`);
    if (!kept.length) return run;

    // 3. ARRANGE: group reports of the same event, and match them to stories we already have.
    const existing = await db.recentStories(3);
    const existingIds = new Set(existing.map((s) => s.id));
    let groups;
    try {
      groups = await ai.group(kept, existing);
    } catch (err) {
      log(`  ✗ Grouping failed, keeping every article separate: ${err.message}`);
      groups = [];
    }
    groups = cleanGroups(groups, kept.map((a) => a.id), existingIds);
    const byId = new Map(kept.map((a) => [a.id, a]));

    // 4–6. SUMMARIZE, FLAG, SAVE
    await eachLimited(groups, 4, async (group) => {
      const items = group.articleIds.map((id) => byId.get(id));
      const sourceRows = items.map((a) => ({ source_name: a.sourceName, url: a.url, original_title: a.title, snippet: a.snippet, published_at: a.publishedAt }));

      if (group.existingStoryId) {
        await db.addSources(group.existingStoryId, sourceRows);
        run.stories_updated++;
        return;
      }

      try {
        const originals = items.flatMap((a) => [a.title, a.snippet]);
        let s = await ai.summarize(items);
        let copied = findCopiedPhrase(s.summary, originals);
        if (copied) {
          s = await ai.summarize(items, `Your last summary copied the words "${copied}" from a source. Rewrite fully in your own words.\n`);
          copied = findCopiedPhrase(s.summary, originals);
        }

        const reasons = new Set(s.checkReasons);
        if (copied) reasons.add(`Summary repeats source wording ("${copied}") — please rewrite`);
        const keywordReasons = sensitiveKeywordReasons(`${s.headline} ${s.summary} ${originals.join(" ")}`);
        keywordReasons.forEach((r) => reasons.add(r));
        // Every figure, month, name and quotation in the brief must be in the sources, or a person checks it first.
        checkSummaryFacts(s, [...originals, ...items.map((a) => a.sourceName)]).forEach((r) => reasons.add(r));
        const needsCheck = s.needsCheck || reasons.size > 0;

        const story = {
          headline: s.headline,
          summary: s.summary,
          region: s.region,
          topic: s.topic,
          score: Math.max(...items.map((a) => scores.get(a.id))),
          needs_check: needsCheck,
          check_reasons: [...reasons],
          status: "pending",
        };

        // Auto-publish (settings.json → autoPublish): only important stories with a summary and nothing to check.
        if (shouldAutoPublish(story, settings)) {
          story.status = "approved";
          story.auto_published = true;
          story.published_at = new Date().toISOString();
          run.auto_published++;
        }

        await db.createStory(story, sourceRows);
        run.stories_created++;
      } catch (err) {
        log(`  ✗ Could not summarize "${items[0].title}": ${err.message}`);
        run.error = `Summary: ${err.message}`;
      }
    });

    log(`  ${run.stories_created} new stories waiting for approval, ${run.stories_updated} existing stories got extra sources.`);
    await db.forgetSeenOlderThan(30);
    return run;
  } catch (err) {
    run.error = err.message;
    log(`✗ Run stopped: ${err.message}`);
    return run;
  } finally {
    run.finished_at = new Date().toISOString();
    try {
      await db.logRun(run);
    } catch (err) {
      log(`✗ Could not save the run report: ${err.message}`);
    }
  }
}

// Writes summaries for news briefs that are still waiting without one (for example, stories collected
// in no-AI mode). Your own reports are never touched. At most `limit` stories per run.
export async function fillMissingSummaries({ db, ai, settings = {}, limit = 40, log = console.log }) {
  if (ai.noAi) return 0;
  const pending = await db.listStories({ status: "pending", limit: 1000 });
  const empty = pending.filter((s) => s.kind !== "original" && !s.summary?.trim() && s.sources?.length).slice(0, limit);
  let filled = 0;
  for (const story of empty) {
    const items = story.sources.map((src) => ({ sourceName: src.source_name, title: src.original_title || story.headline, snippet: src.snippet || "" }));
    const originals = items.flatMap((a) => [a.title, a.snippet]);
    try {
      const s = await ai.summarize(items);
      if (!s.summary) continue;
      const copied = findCopiedPhrase(s.summary, originals);
      const reasons = new Set([...(story.check_reasons || []), ...s.checkReasons, ...sensitiveKeywordReasons(`${s.headline} ${s.summary} ${originals.join(" ")}`), ...checkSummaryFacts(s, [...originals, ...items.map((a) => a.sourceName)])]);
      if (copied) reasons.add(`Summary repeats source wording ("${copied}") — please rewrite`);
      const fields = {
        headline: s.headline,
        summary: s.summary,
        region: s.region,
        topic: s.topic ?? story.topic ?? null,
        needs_check: Boolean(story.needs_check || s.needsCheck || reasons.size),
        check_reasons: [...reasons],
      };
      if (shouldAutoPublish({ ...story, ...fields }, settings)) Object.assign(fields, { status: "approved", auto_published: true, published_at: new Date().toISOString() });
      await db.updateStory(story.id, fields);
      filled++;
    } catch (err) {
      log(`  ✗ Could not fill the summary of "${story.headline}": ${err.message}`);
    }
  }
  if (empty.length) log(`  Wrote summaries for ${filled} of ${empty.length} waiting stories.`);
  return filled;
}

// A news brief goes live without your approval only when auto-publish is on, it scores at least "minScore",
// it has a summary, and nothing marked it NEEDS EXTRA CHECK (crime, violence, religion, copied words…).
export function shouldAutoPublish(story, settings) {
  const auto = settings.autoPublish || {};
  return Boolean(auto.enabled && story.kind !== "original" && !story.needs_check && story.summary?.trim() && (story.score ?? 0) >= (auto.minScore ?? 8));
}

// Writes the Bengali, Hindi, Assamese, Nepali and Kokborok (Roman and Bengali script) headlines and summaries that a story is still missing
// (all languages of one story in one request). Published stories go first, then the ones waiting for approval.
// Published stories older than the newest `from` ones that have a garbled translation. Only those: an old story that was
// never translated is left as it is.
async function olderGarbled(db, from, log) {
  const found = [];
  try {
    for (let offset = from; offset < 10000; offset += 200) {
      const page = await db.listStories({ status: "approved", limit: 200, offset });
      found.push(...page.filter((s) => s.summary?.trim() && garbledLanguages(s).length));
      if (page.length < 200) break;
    }
  } catch (err) {
    log(`  ✗ Older stories could not be checked: ${err.message}`);
  }
  return found;
}

// All languages in one request. When that fails for a story, each language is asked for on its own, so one bad answer does
// not leave the story without any translation. Not when Gemini is busy or its limit is used up: more requests do not help.
async function translateStory(ai, story, codes, log) {
  const text = { headline: story.headline, summary: story.summary, trp: story.translations?.trp };
  try {
    return await ai.translate(text, codes);
  } catch (err) {
    // On GitHub this line is shown on the run's own page (without the headline, which may not be published yet).
    if (process.env.GITHUB_ACTIONS) console.log(`::warning::Translation failed: ${String(err.message).replace(/\s+/g, " ").slice(0, 200)}`);
    if (codes.length < 2 || /\b(429|5\d\d)\b|did not answer/.test(err.message)) throw err;
    log(`  ✗ "${story.headline}": ${err.message} Asking for one language at a time.`);
  }
  const out = {};
  let last;
  for (const code of codes) {
    try {
      Object.assign(out, await ai.translate(text, [code]));
    } catch (err) {
      last = err;
      if (/\b(429|5\d\d)\b|did not answer/.test(err.message)) break;
    }
  }
  if (!Object.keys(out).length) throw last;
  return out;
}

export async function fillMissingTranslations({ db, ai, limit = 40, log = console.log }) {
  if (!ai.translate) return 0;
  const [published, pending] = await Promise.all([
    db.listStories({ status: "approved", limit: 200 }),
    db.listStories({ status: "pending", limit: 500 }),
  ]);
  const older = published.length === 200 ? await olderGarbled(db, 200, log) : [];
  if (older.length) log(`  ${older.length} older stories have a garbled translation.`);
  const needs = (list) => list.filter((s) => s.summary?.trim() && missingLanguages(s).length).map((story) => ({ story, codes: missingLanguages(story) }));
  const todo = [...needs(published), ...older.map((story) => ({ story, codes: garbledLanguages(story) })), ...needs(pending)].slice(0, limit);
  let done = 0;
  for (const { story, codes } of todo) {
    try {
      const out = await translateStory(ai, story, codes, log);
      const fields = {};
      const translations = { ...(story.translations || {}) };
      let changed = false;
      for (const [code, t] of Object.entries(out)) {
        if (!t.headline || !t.summary) continue;
        if (garbled(`${t.headline} ${t.summary}`, code)) {
          log(`  ✗ ${code} translation of "${story.headline}" has letters of another script; it is asked for again next time.`);
          continue;
        }
        if (code === "bn") Object.assign(fields, { headline_bn: t.headline, summary_bn: t.summary });
        else {
          translations[code] = t;
          changed = true;
        }
      }
      if (changed) fields.translations = translations;
      if (Object.keys(fields).length) {
        await db.updateStory(story.id, fields);
        done++;
      }
    } catch (err) {
      log(`  ✗ No translation for "${story.headline}": ${err.message}`);
    }
  }
  if (todo.length) log(`  Translated ${done} of ${todo.length} stories.`);
  return done;
}
