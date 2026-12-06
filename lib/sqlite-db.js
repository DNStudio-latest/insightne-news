// The site's store kept in one SQLite file (node:sqlite, built into Node) instead of one big JSON file.
// It offers exactly the same functions as the JSON store in lib/db.js (localDb), so the rest of the site does not change.
// Stories, editors, sources and "seen" links have their own tables; the small collections (settings, views, polls,
// votes, push, subscribers, newsletters, runs) are each one JSON value in the `docs` table.
// Switched on only when the file store/use-sqlite exists next to the SQLite file (or USE_SQLITE=1), see lib/db.js.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { MAX_PINNED } from "./pins.js";
import { mediaDir } from "./media-store.js";

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS stories (
    id TEXT PRIMARY KEY, status TEXT, kind TEXT, region TEXT, topic TEXT, slug TEXT, author TEXT, author_id TEXT,
    headline TEXT, summary TEXT, body TEXT, headline_bn TEXT, summary_bn TEXT, body_bn TEXT,
    created_at TEXT, updated_at TEXT, published_at TEXT, score REAL,
    is_lead INTEGER, is_breaking INTEGER, auto_published INTEGER, needs_check INTEGER, pinned_at TEXT,
    data TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS stories_status ON stories(status, published_at);
  CREATE INDEX IF NOT EXISTS stories_created ON stories(created_at);
  CREATE INDEX IF NOT EXISTS stories_slug ON stories(slug);
  CREATE TABLE IF NOT EXISTS sources (id INTEGER PRIMARY KEY AUTOINCREMENT, url TEXT, story_id TEXT, data TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS sources_url ON sources(url);
  CREATE INDEX IF NOT EXISTS sources_story ON sources(story_id);
  CREATE TABLE IF NOT EXISTS seen (url TEXT PRIMARY KEY, seen_at TEXT, data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS editors (id TEXT PRIMARY KEY, name TEXT, role TEXT, active INTEGER, password_hash TEXT, created_at TEXT, data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS docs (name TEXT PRIMARY KEY, data TEXT NOT NULL);
`;

const DOC_NAMES = ["runs", "settings", "views", "polls", "pollVotes", "push", "subscribers", "newsletters"];

const str = (v) => (v == null ? null : String(v));
const bool = (v) => (v ? 1 : 0);
const istDay = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

const handles = new Map();
export function openSqlite(file) {
  let db = handles.get(file);
  if (!db) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    db = new DatabaseSync(file);
    db.exec("PRAGMA busy_timeout = 5000;");
    db.exec(SCHEMA);
    handles.set(file, db);
  }
  return db;
}

function storyCols(s) {
  return [str(s.id), str(s.status), str(s.kind), str(s.region), str(s.topic), str(s.slug), str(s.author), str(s.author_id),
    str(s.headline), str(s.summary), str(s.body), str(s.headline_bn), str(s.summary_bn), str(s.body_bn),
    str(s.created_at), str(s.updated_at), str(s.published_at), typeof s.score === "number" ? s.score : null,
    bool(s.is_lead), bool(s.is_breaking), bool(s.auto_published), bool(s.needs_check), str(s.pinned_at), JSON.stringify(s)];
}
const STORY_NAMES = "id,status,kind,region,topic,slug,author,author_id,headline,summary,body,headline_bn,summary_bn,body_bn,created_at,updated_at,published_at,score,is_lead,is_breaking,auto_published,needs_check,pinned_at,data";
const STORY_MARKS = Array(24).fill("?").join(",");
const STORY_SET = STORY_NAMES.split(",").map((c) => `${c}=?`).join(",");

function editorCols(e) {
  return [str(e.id), str(e.name), str(e.role), bool(e.active), str(e.password_hash), str(e.created_at), JSON.stringify(e)];
}

// Copies a whole JSON store ({stories, sources, seen, runs, settings, views, editors, polls...}) into the file. Used for the first
// switch and for tests. It refuses to write into a file that already holds stories.
export function importJsonStore(j, file) {
  const db = openSqlite(file);
  if (db.prepare("SELECT COUNT(*) AS n FROM stories").get().n > 0) throw new Error("The SQLite file already has stories; it will not be overwritten.");
  const insStory = db.prepare(`INSERT INTO stories (${STORY_NAMES}) VALUES (${STORY_MARKS})`);
  const insSource = db.prepare("INSERT INTO sources (url, story_id, data) VALUES (?,?,?)");
  const insSeen = db.prepare("INSERT OR REPLACE INTO seen (url, seen_at, data) VALUES (?,?,?)");
  const insEditor = db.prepare("INSERT INTO editors VALUES (?,?,?,?,?,?,?)");
  const insDoc = db.prepare("INSERT OR REPLACE INTO docs (name, data) VALUES (?,?)");
  db.exec("BEGIN");
  try {
    const ids = new Set();
    for (const s of j.stories || []) {
      if (ids.has(String(s.id))) throw new Error(`duplicate story id ${s.id}`);
      ids.add(String(s.id));
      insStory.run(...storyCols(s));
    }
    for (const s of j.sources || []) insSource.run(str(s.url), str(s.story_id), JSON.stringify(s));
    for (const [url, r] of Object.entries(j.seen || {})) insSeen.run(url, str(r?.seen_at), JSON.stringify(r));
    for (const e of j.editors || []) insEditor.run(...editorCols(e));
    for (const name of DOC_NAMES) if (j[name] !== undefined) insDoc.run(name, JSON.stringify(j[name]));
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

// The whole store as the same JSON shape the JSON store used (for backups and checks).
export function exportJsonStore(file) {
  const db = openSqlite(file);
  const out = {
    stories: db.prepare("SELECT data FROM stories ORDER BY rowid").all().map((r) => JSON.parse(r.data)),
    sources: db.prepare("SELECT data FROM sources ORDER BY id").all().map((r) => JSON.parse(r.data)),
    seen: Object.fromEntries(db.prepare("SELECT url, data FROM seen ORDER BY rowid").all().map((r) => [r.url, JSON.parse(r.data)])),
    editors: db.prepare("SELECT data FROM editors ORDER BY rowid").all().map((r) => JSON.parse(r.data)),
  };
  for (const { name, data } of db.prepare("SELECT name, data FROM docs").all()) out[name] = JSON.parse(data);
  return out;
}

export function createSqliteDb(file, { makeSlug, cleanSearch }) {
  const db = openSqlite(file);
  const q = (sql) => db.prepare(sql);
  const tx = (fn) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const out = fn();
      db.exec("COMMIT");
      return out;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  };
  const getDoc = (name, fallback) => {
    const row = q("SELECT data FROM docs WHERE name = ?").get(name);
    return row ? JSON.parse(row.data) : fallback;
  };
  const setDoc = (name, value) => q("INSERT OR REPLACE INTO docs (name, data) VALUES (?,?)").run(name, JSON.stringify(value));

  const sourcesOf = q("SELECT data FROM sources WHERE story_id = ? ORDER BY id");
  const attach = (story) => ({ ...story, slug: story.slug || makeSlug(story.headline, story.id), sources: sourcesOf.all(story.id).map((r) => JSON.parse(r.data)) });
  const parse = (rows) => rows.map((r) => JSON.parse(r.data));
  const saveStory = (s) => q(`UPDATE stories SET ${STORY_SET} WHERE id = ?`).run(...storyCols(s), String(s.id));
  const orderFor = (status) => (status === "pending" ? "COALESCE(score, 99) DESC, COALESCE(created_at, 'null') DESC, rowid" : status === "approved" ? "COALESCE(published_at, 'null') DESC, rowid" : "COALESCE(created_at, 'null') DESC, rowid");
  const findStory = (id) => {
    const row = q("SELECT data FROM stories WHERE id = ?").get(String(id));
    return row ? JSON.parse(row.data) : null;
  };

  return {
    async seenUrls(urls) {
      const found = new Set();
      for (let i = 0; i < urls.length; i += 400) {
        const chunk = urls.slice(i, i + 400);
        if (!chunk.length) continue;
        for (const r of q(`SELECT url FROM seen WHERE url IN (${chunk.map(() => "?").join(",")})`).all(...chunk)) found.add(r.url);
      }
      return new Set(urls.filter((u) => found.has(u)));
    },
    async markSeen(rows) {
      const ins = q("INSERT OR REPLACE INTO seen (url, seen_at, data) VALUES (?,?,?)");
      tx(() => {
        for (const r of rows) {
          const seenAt = new Date().toISOString();
          ins.run(String(r.url), seenAt, JSON.stringify({ ...r, seen_at: seenAt }));
        }
      });
    },
    async forgetSeenOlderThan(days) {
      const before = new Date(Date.now() - days * 86400000).toISOString();
      q("DELETE FROM seen WHERE seen_at < ?").run(before);
    },
    async recentStories(days) {
      const since = Date.now() - days * 86400000;
      return q("SELECT id, headline, status, created_at FROM stories ORDER BY rowid").all()
        .filter((s) => new Date(s.created_at).getTime() >= since)
        .map(({ id, headline, status }) => ({ id, headline, status }));
    },
    async createStory(story, sources = []) {
      const now = new Date().toISOString();
      const id = crypto.randomUUID();
      const row = { id, slug: makeSlug(story.headline, id), kind: "brief", is_lead: false, status: "pending", created_at: now, updated_at: now, published_at: null, auto_published: false, ...story };
      q(`INSERT INTO stories (${STORY_NAMES}) VALUES (${STORY_MARKS})`).run(...storyCols(row));
      await this.addSources(row.id, sources);
      return row.id;
    },
    async addSources(storyId, sources) {
      const has = q("SELECT 1 AS x FROM sources WHERE url IS ? LIMIT 1");
      const ins = q("INSERT INTO sources (url, story_id, data) VALUES (?,?,?)");
      tx(() => {
        for (const s of sources) {
          if (has.get(str(s.url))) continue;
          ins.run(str(s.url), String(storyId), JSON.stringify({ ...s, story_id: storyId, added_at: new Date().toISOString() }));
        }
      });
    },
    async listStories({ status, region, regionIn, topic, kind, breaking, authorId, limit = 50, offset = 0 }) {
      const where = ["status = ?"];
      const args = [status];
      if (authorId) { where.push("author_id = ?"); args.push(authorId); }
      if (breaking) where.push("is_breaking = 1");
      if (region) { where.push("region = ?"); args.push(region); }
      if (regionIn) {
        if (regionIn.length) { where.push(`region IN (${regionIn.map(() => "?").join(",")})`); args.push(...regionIn); } else where.push("0");
      }
      if (topic) { where.push("topic = ?"); args.push(topic); }
      if (kind) { where.push("COALESCE(NULLIF(kind, ''), 'brief') = ?"); args.push(kind); }
      return parse(q(`SELECT data FROM stories WHERE ${where.join(" AND ")} ORDER BY ${orderFor(status)} LIMIT ? OFFSET ?`).all(...args, limit, offset)).map(attach);
    },
    async searchStories(query, { status = "approved", authorId, limit = 30 } = {}) {
      const words = cleanSearch(query).toLowerCase().split(" ").filter(Boolean);
      if (!words.length) return [];
      const rows = authorId
        ? q(`SELECT headline, summary, body, headline_bn, summary_bn, data FROM stories WHERE status = ? AND author_id = ? ORDER BY ${orderFor(status)}`).all(status, authorId)
        : q(`SELECT headline, summary, body, headline_bn, summary_bn, data FROM stories WHERE status = ? ORDER BY ${orderFor(status)}`).all(status);
      const out = [];
      for (const r of rows) {
        // The original joins the story's own fields (a missing field reads as "undefined"/"null" there, which a real word never matches).
        const text = `${r.headline} ${r.summary} ${r.body || ""} ${r.headline_bn || ""} ${r.summary_bn || ""}`.toLowerCase();
        if (words.every((w) => text.includes(w))) {
          out.push(attach(JSON.parse(r.data)));
          if (out.length >= limit) break;
        }
      }
      return out;
    },
    async getStory(id) {
      const story = findStory(id);
      return story ? attach(story) : null;
    },
    async getStoryByCode(code) {
      return (await this.listStories({ status: "approved", limit: 1000 })).find((st) => st.slug.endsWith(`-${code}`)) || null;
    },
    async getStoryBySlug(slug) {
      const row = q("SELECT data FROM stories WHERE slug = ? ORDER BY rowid LIMIT 1").get(String(slug));
      if (row) return attach(JSON.parse(row.data));
      // Stories saved without a slug get one made from their headline.
      for (const r of q("SELECT data FROM stories WHERE slug IS NULL OR slug = '' ORDER BY rowid").all()) {
        const s = JSON.parse(r.data);
        if (makeSlug(s.headline, s.id) === slug) return attach(s);
      }
      return null;
    },
    async latestPublishedAt() {
      return (await this.listStories({ status: "approved", limit: 1 }))[0]?.published_at || null;
    },
    async allPublishedSlugs(limit = 1000) {
      return (await this.listStories({ status: "approved", limit })).map(({ slug, updated_at, summary_bn }) => ({ slug, updated_at, summary_bn }));
    },
    async updateStory(id, fields) {
      const story = findStory(id);
      if (story) saveStory(Object.assign(story, fields, { updated_at: new Date().toISOString() }));
    },
    async setLead(id) {
      q("UPDATE stories SET is_lead = (id = ?), data = json_set(data, '$.is_lead', CASE WHEN id = ? THEN json('true') ELSE json('false') END)").run(String(id), String(id));
    },
    async pinnedStories(limit = MAX_PINNED) {
      return parse(q("SELECT data FROM stories WHERE status = 'approved' AND pinned_at IS NOT NULL AND pinned_at <> '' ORDER BY pinned_at DESC, rowid LIMIT ?").all(limit)).map(attach);
    },
    async setPinned(id, on) {
      tx(() => {
        const story = findStory(id);
        if (story) saveStory(Object.assign(story, { pinned_at: on ? new Date().toISOString() : null }));
        const pins = q("SELECT data FROM stories WHERE pinned_at IS NOT NULL AND pinned_at <> '' ORDER BY pinned_at DESC, rowid").all();
        for (const r of pins.slice(MAX_PINNED)) saveStory(Object.assign(JSON.parse(r.data), { pinned_at: null }));
      });
    },
    // Photos are saved in the server's media folder (or data/uploads on a local computer) and shown by /api/media or /api/uploads.
    async uploadImage(bytes, contentType, fileName) {
      const ext = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
      const name = fileName || `${crypto.randomUUID()}.${ext}`;
      const media = mediaDir();
      const dir = media || path.join(path.dirname(file), "uploads");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, name), Buffer.from(bytes));
      return media ? `/api/media/${name}` : `/api/uploads/${name}`;
    },
    async countView(id) {
      tx(() => {
        const views = getDoc("views", {});
        const day = istDay();
        views[id] = views[id] || {};
        views[id][day] = (views[id][day] || 0) + 1;
        setDoc("views", views);
      });
    },
    async viewTotals() {
      const today = istDay();
      let all = 0;
      let todayCount = 0;
      for (const days of Object.values(getDoc("views", {}))) {
        for (const [day, n] of Object.entries(days)) {
          all += n;
          if (day === today) todayCount += n;
        }
      }
      return { today: todayCount, all };
    },
    async mostRead(days = 1, limit = 5) {
      const views = getDoc("views", {});
      const since = new Date(Date.now() - (days - 1) * 86400000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
      const total = (id) => Object.entries(views[id] || {}).reduce((n, [d, v]) => (d >= since ? n + v : n), 0);
      const ids = Object.keys(views).filter((id) => total(id) > 0);
      const rows = [];
      for (let i = 0; i < ids.length; i += 400) {
        const chunk = ids.slice(i, i + 400);
        rows.push(...q(`SELECT rowid AS rid, data FROM stories WHERE status = 'approved' AND id IN (${chunk.map(() => "?").join(",")})`).all(...chunk));
      }
      return rows
        .sort((a, b) => a.rid - b.rid)
        .map((r) => JSON.parse(r.data))
        .sort((a, b) => total(b.id) - total(a.id))
        .slice(0, limit)
        .map(attach);
    },
    async listPolls(limit = 30) {
      return [...getDoc("polls", [])].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit);
    },
    async getPoll(id) {
      return getDoc("polls", []).find((p) => p.id === id) || null;
    },
    async openPoll() {
      return (await this.listPolls()).find((p) => p.is_open) || null;
    },
    async createPoll(poll) {
      tx(() => setDoc("polls", [...getDoc("polls", []), { id: crypto.randomUUID(), is_open: true, created_at: new Date().toISOString(), ...poll }]));
    },
    async updatePoll(id, fields) {
      tx(() => {
        const polls = getDoc("polls", []);
        Object.assign(polls.find((p) => p.id === id) || {}, fields);
        setDoc("polls", polls);
      });
    },
    async deletePoll(id) {
      tx(() => {
        setDoc("polls", getDoc("polls", []).filter((p) => p.id !== id));
        setDoc("pollVotes", getDoc("pollVotes", []).filter((v) => v.poll_id !== id));
      });
    },
    async votePoll(id, choice, voter) {
      return tx(() => {
        const votes = getDoc("pollVotes", []);
        if (votes.some((v) => v.poll_id === id && v.voter === voter)) return false;
        votes.push({ poll_id: id, choice, voter, voted_at: new Date().toISOString() });
        setDoc("pollVotes", votes);
        return true;
      });
    },
    async pollCounts(id, optionCount) {
      const counts = Array(optionCount).fill(0);
      for (const v of getDoc("pollVotes", [])) if (v.poll_id === id && v.choice < optionCount) counts[v.choice]++;
      return counts;
    },
    async savePushSubscription(sub) {
      tx(() => setDoc("push", getDoc("push", []).filter((p) => p.endpoint !== sub.endpoint).concat({ ...sub, created_at: new Date().toISOString() })));
    },
    async deletePushSubscription(endpoint) {
      tx(() => setDoc("push", getDoc("push", []).filter((p) => p.endpoint !== endpoint)));
    },
    async listPushSubscriptions() {
      return getDoc("push", []);
    },
    async getSubscriber({ email, token }) {
      return getDoc("subscribers", []).find((r) => (email ? r.email === email : r.token === token)) || null;
    },
    async addSubscriber(row) {
      tx(() => setDoc("subscribers", [...getDoc("subscribers", []), { confirmed: false, created_at: new Date().toISOString(), ...row }]));
    },
    async updateSubscriber(email, fields) {
      tx(() => {
        const rows = getDoc("subscribers", []);
        Object.assign(rows.find((r) => r.email === email) || {}, fields);
        setDoc("subscribers", rows);
      });
    },
    async deleteSubscriber(email) {
      tx(() => setDoc("subscribers", getDoc("subscribers", []).filter((r) => r.email !== email)));
    },
    async listSubscribers({ confirmed } = {}) {
      return getDoc("subscribers", []).filter((r) => confirmed === undefined || r.confirmed === confirmed);
    },
    async logNewsletter(row) {
      tx(() => setDoc("newsletters", [{ sent_at: new Date().toISOString(), ...row }, ...getDoc("newsletters", [])].slice(0, 100)));
    },
    async lastNewsletters(limit = 10) {
      return getDoc("newsletters", []).slice(0, limit);
    },
    async listEditors() {
      return parse(q("SELECT data FROM editors ORDER BY rowid").all());
    },
    async storyAuthors() {
      return q("SELECT author_id, author FROM stories WHERE status = 'approved' AND kind = 'original' ORDER BY rowid").all().map((r) => ({ author_id: r.author_id || null, author: r.author }));
    },
    async getEditor(id) {
      const row = q("SELECT data FROM editors WHERE id = ?").get(String(id));
      return row ? JSON.parse(row.data) : null;
    },
    async createEditor(row) {
      q("INSERT INTO editors VALUES (?,?,?,?,?,?,?)").run(...editorCols({ id: crypto.randomUUID(), active: true, created_at: new Date().toISOString(), ...row }));
    },
    async updateEditor(id, fields) {
      tx(() => {
        const row = q("SELECT data FROM editors WHERE id = ?").get(String(id));
        if (!row) return;
        const e = Object.assign(JSON.parse(row.data), fields);
        q("UPDATE editors SET id=?, name=?, role=?, active=?, password_hash=?, created_at=?, data=? WHERE id = ?").run(...editorCols(e), String(id));
      });
    },
    async deleteEditor(id) {
      q("DELETE FROM editors WHERE id = ?").run(String(id));
    },
    async getSetting(key) {
      return getDoc("settings", {})[key] ?? null;
    },
    async setSetting(key, value) {
      tx(() => setDoc("settings", { ...getDoc("settings", {}), [key]: value }));
    },
    async logRun(run) {
      tx(() => setDoc("runs", [run, ...getDoc("runs", [])].slice(0, 50)));
    },
    async lastRun() {
      return getDoc("runs", [])[0] || null;
    },
  };
}
