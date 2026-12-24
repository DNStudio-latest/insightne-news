import { site } from "../../lib/site-cache.js";
import { settings, generalRegion, states, northeastRegions, widerRegions, topics, ARTICLES } from "../../lib/config.js";
import { capitalsWeather } from "../../lib/weather.js";
import { indiaMatch } from "../../lib/cricket.js";
import { LivePlayer, CricketBox, WhatsAppFollow, GoogleFavourite, WeatherStrip, PageShell, LeadStory, LatestList, ArticlesList, Card, CategoryBlock, StoryRow, StatesBoxes, SectionHead, StoryGrid, Videos, categoryUrl } from "../components.js";
import { LiveUpdates, PollBox } from "../client.js";
import AdTestkart from "./AdTestkart.js";
import { initLang, lang, href } from "../../lib/lang.js";
import { alternatesFor } from "../../lib/seo.js";
import { pictureOf } from "../../lib/proof-shot.js";
import { pinnedForFront, withoutStories } from "../../lib/pins.js";
import { db } from "../../lib/db.js";
import { elections, electionConfig, loadSnapshot, loadMeta, isLive } from "../../lib/results/store.js";
import { loadTurnout, pollStage } from "../../lib/results/turnout.js";
import ResultsStrip from "./results/ResultsStrip.js";
import CountingNotice from "./results/CountingNotice.js";
import "./results/results.css";

// A story appears the moment you press APPROVE (the approval page empties the one-minute memory in lib/site-cache.js).
// The homepage names itself; each language has its own address. The website keeps the page ready for a minute at a time.
export async function generateMetadata({ params }) {
  const { lang } = await params;
  return { alternates: alternatesFor(lang, "/") };
}
export const revalidate = 60;

// The newest story from each different state first, so no single state fills the section.
function acrossTheRegion(stories, count) {
  const picked = [];
  const seen = new Set();
  for (const s of stories) if (!seen.has(s.region) && picked.length < count) (seen.add(s.region), picked.push(s));
  for (const s of stories) if (!picked.includes(s) && picked.length < count) picked.push(s);
  return picked;
}

// Tells Google the site's name, logo and social pages (shown in Google Search and Google News).
const siteInfo = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "NewsMediaOrganization", "@id": `${settings.siteUrl}/#org`, name: settings.siteName, url: settings.siteUrl, logo: { "@type": "ImageObject", url: `${settings.siteUrl}/icon`, width: 192, height: 192 }, sameAs: [settings.youtubeUrl, settings.whatsappChannelUrl, ...Object.entries(settings.social || {}).filter(([k]) => !k.startsWith("_")).map(([, v]) => v)].filter(Boolean), publishingPrinciples: `${settings.siteUrl}/about` },
    { "@type": "WebSite", name: settings.siteName, url: settings.siteUrl, publisher: { "@id": `${settings.siteUrl}/#org` }, potentialAction: { "@type": "SearchAction", target: `${settings.siteUrl}/search?q={q}`, "query-input": "required name=q" } },
  ],
};

const POLL_LABELS = {
  en: { title: "Readers' poll", votes: "votes", note: "Readers' opinions, not a scientific survey.", failed: "Your vote could not be saved. Please try again." },
  bn: { title: "পাঠকের মত", votes: "ভোট", note: "এটি পাঠকদের মতামত, বৈজ্ঞানিক সমীক্ষা নয়।", failed: "ভোট দেওয়া যায়নি। আবার চেষ্টা করুন।" },
  hi: { title: "पाठकों की राय", votes: "वोट", note: "यह पाठकों की राय है, वैज्ञानिक सर्वेक्षण नहीं।", failed: "आपका वोट सेव नहीं हो सका। फिर से कोशिश करें।" },
  as: { title: "পাঠকৰ মত", votes: "ভোট", note: "এয়া পাঠকৰ মতামত, বৈজ্ঞানিক সমীক্ষা নহয়।", failed: "আপোনাৰ ভোট সংৰক্ষণ কৰিব পৰা নগ'ল। পুনৰ চেষ্টা কৰক।" },
  ne: { title: "पाठकको राय", votes: "मत", note: "यो पाठकहरूको राय हो, वैज्ञानिक सर्वेक्षण होइन।", failed: "तपाईंको मत सुरक्षित हुन सकेन। फेरि प्रयास गर्नुहोस्।" },
};

// The current reader poll, in the reader's language, with its vote totals.
async function readerPoll() {
  try {
    const open = await site.poll();
    if (!open) return null;
    const { poll } = open;
    const bn = lang() === "bn";
    return {
      poll: { id: poll.id, question: (bn && poll.question_bn) || poll.question, options: poll.options.map((o) => (bn && o.text_bn) || o.text) },
      initialCounts: open.counts,
      labels: bn
        ? POLL_LABELS.bn
        : POLL_LABELS[lang()] || POLL_LABELS.en,
    };
  } catch {
    return null; // If the poll tables are not set up yet, the page simply shows no poll.
  }
}

// Before counting starts (and until the first figures arrive), the news page says when live updates will appear.
async function countingNotice() {
  try {
    const now = Date.now();
    for (const e of elections()) {
      const cfg = await electionConfig(db, e.slug);
      if (!cfg?.enabled || !cfg.window?.from) continue;
      const from = Date.parse(cfg.window.from);
      if (isLive(cfg, now)) {
        if (!(await loadSnapshot(db, e.slug))) return { title: cfg.title, from: cfg.window.from, starting: true };
      } else if (from > now && from - now < 48 * 3600 * 1000) {
        return { title: cfg.title, from: cfg.window.from, starting: false };
      }
    }
  } catch {}
  return null;
}

// On counting day the live results panel goes to the very top of the news page (every language; the numbers are the same).
async function liveCounting() {
  try {
    for (const e of elections()) {
      const cfg = await electionConfig(db, e.slug);
      // Polling day (7 am to 4 pm): the top panel shows the turnout figures typed in on /admin/results, before any counting.
      const stage = cfg && pollStage(cfg);
      if (stage) {
        const t = await loadTurnout(db, e.slug);
        return { slug: e.slug, initial: { election: { slug: e.slug, title: cfg.title, polling: true, stage }, snapshot: null, status: {}, turnout: { updates: t.updates.slice(-12).map(({ label, percent, note }) => ({ label, percent, note })), electors: cfg.polling?.electors || null, stations: cfg.polling?.stations || null, date: cfg.polling?.date || null } } };
      }
      if (!isLive(cfg)) continue;
      const [snapshot, meta] = await Promise.all([loadSnapshot(db, e.slug), loadMeta(db, e.slug)]);
      if (!snapshot) continue;
      return { slug: e.slug, initial: { election: { slug: e.slug, title: cfg.title }, snapshot, status: { paused: Boolean(meta.paused), delayed: Boolean(meta.lastError) } } };
    }
  } catch {}
  return null;
}

export default async function HomePage({ params }) {
  await initLang((await params).lang);
  const [stories, articles, videos, mostRead, weather, poll, cricket, live, pinnedRaw, counting, notice] = await Promise.all([
    site.listStories({ status: "approved", limit: 100 }),
    site.listStories({ status: "approved", topic: ARTICLES, limit: 6 }),
    site.videos(4),
    site.mostRead(1, 15).catch(() => []),
    capitalsWeather(),
    readerPoll(),
    indiaMatch(),
    site.live(),
    site.pinned().catch(() => []), // stories the editor pinned (empty until the pin column exists)
    liveCounting(),
    countingNotice(),
  ]);

  if (!stories.length) {
    return (
      <PageShell>
        <div className="empty">No stories here yet. Please check back soon.</div>        <Videos videos={videos} />
      </PageShell>
    );
  }

  const lead = stories.find((s) => s.is_lead) || stories.find((s) => s.kind === "original" && pictureOf(s)) || stories[0];
  const others = stories.filter((s) => s.id !== lead.id);
  const pinned = pinnedForFront(pinnedRaw, lead);
  const isOwn = (s) => s.kind === "original" && s.topic !== ARTICLES;
  const pinnedOwn = pinned.filter(isOwn); // pinned stories of our own go first in "InsightNE Originals"
  const pinnedOther = pinned.filter((s) => !isOwn(s)); // other pinned stories lead the Latest list
  const ownStories = withoutStories(others, pinned).filter(isOwn);
  // Under the lead: the newest stories written by our team, sub-editors first (not News Hunter or desk copy).
  const byPerson = ownStories.filter((s) => s.author && s.author !== settings.defaultAuthor);
  const underLead = [...byPerson.filter((s) => s.author_id), ...byPerson.filter((s) => !s.author_id)]
    .filter((s, i, all) => all.findIndex((x) => x.headline === s.headline) === i) // a story saved twice shows once
    .slice(0, 2);
  // More than are shown: on computers the column takes as many as fit beside the lead (see "columns end together" in globals.css).
  // Pinned stories of our own are here too, at their own time, so the newest story is always at the top.
  const latest = [...pinnedOther, ...withoutStories(others.filter((s) => s.topic !== ARTICLES && !underLead.includes(s)), pinnedOther)].slice(0, 9); // articles have their own column
  // The stories under the lead are not shown there on phones, so on phones they are in the Latest list, at their own time.
  const underIds = underLead.map((s) => s.id);
  const latestIds = new Set([...latest.map((s) => s.id), ...underIds]);
  const latestAll = [...pinnedOther, ...others.filter((s) => latestIds.has(s.id) && !pinnedOther.includes(s))];
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
  // Stories already shown higher up go last in the sections below, so readers meet new stories as they scroll.
  const shown = new Set([lead, ...pinned, ...underLead, ...latest.slice(0, 8)].map((s) => s.id));
  const newFirst = (list, count) => {
    const picked = [...list.filter((s) => !shown.has(s.id)), ...list.filter((s) => shown.has(s.id))].slice(0, count);
    picked.forEach((s) => shown.add(s.id));
    return picked;
  };
  const popular = mostRead.filter((s) => !shown.has(s.id) && new Date(s.published_at).toISOString() >= weekAgo).slice(0, 6); // no old news
  const showPopular = popular.length >= 3 && underLead.length > 0;
  if (showPopular) popular.slice(0, 3).forEach((s) => shown.add(s.id));
  const originals = [...pinnedOwn, ...newFirst(ownStories.filter((s) => !underLead.includes(s)), 6)].slice(0, Math.max(6, pinnedOwn.length)); // six: two full rows of three
  const hasSide = articles.length > 0 || showPopular;
  const across = newFirst(acrossTheRegion(others.filter((s) => northeastRegions.includes(s.region) && !shown.has(s.id)), 9), 9);
  const topicRows = topics.filter((t) => t !== ARTICLES).map((t) => [t, newFirst(others.filter((s) => s.topic === t), 4)]);
  const storiesByState = states.map((state) => [state, others.filter((s) => s.region === state).slice(0, 6)]);

  return (
    <PageShell ticker={stories.slice(0, 10)} updatedAt={stories[0].published_at}>
      <LiveUpdates since={stories[0].published_at} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(siteInfo).replace(/</g, "\\u003c") }} />
      <h1 className="sr-only">{settings.siteName}: {settings.tagline}</h1>

      {counting && <ResultsStrip initial={counting.initial} endpoint={`/api/results/${counting.slug}`} href={href(`/results/${counting.slug}`)} />}
      {!counting && notice && <CountingNotice title={notice.title} from={notice.from} starting={notice.starting} />}
      <LivePlayer live={live} />
      <WeatherStrip weather={weather} className="on-computer" />
      <CricketBox match={cricket} />

      <div className={hasSide ? "front-top with-side" : "front-top"}>
        <div className="lead-col">
          <LeadStory story={lead} />
          {underLead.length > 0 && (
            <div className="under-lead">
              {underLead.map((s) => (
                <Card key={s.id} story={s} showSummary={false} />
              ))}
            </div>
          )}
        </div>
        <LatestList stories={latestAll} phoneOnly={underIds} />
        {hasSide && (
          <div className="front-side">
            <ArticlesList stories={articles.slice(0, showPopular ? 3 : 6)} />
            {showPopular && <LatestList stories={popular} title="Most read today" className="most-read" />}
          </div>
        )}
      </div>

      <WeatherStrip weather={weather} className="on-phone" />

      {originals.length > 0 && (
        <section className="section">
          <SectionHead title="InsightNE Originals" href={href("/originals")} />
          <StoryGrid stories={originals} columns={3} compact />
        </section>
      )}

      <AdTestkart />

      <div className="follow-row">
        <WhatsAppFollow />
        <GoogleFavourite />
      </div>

      {poll && <PollBox {...poll} />}

      <CategoryBlock title={`Across the ${generalRegion}`} href={categoryUrl(generalRegion)} stories={across} />

      <StatesBoxes storiesByState={storiesByState} />

      {widerRegions.map((r) => (
        <StoryRow key={r} title={r} stories={others.filter((s) => s.region === r)} />
      ))}

      <Videos videos={videos} />

      {topicRows.map(([t, list]) => (
        <StoryRow key={t} title={t} stories={list} />
      ))}
    </PageShell>
  );
}
