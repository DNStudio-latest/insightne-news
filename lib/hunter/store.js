// Where the News Hunter keeps what it found and the drafts it wrote.
// Online: Supabase tables hunter_pages, hunter_items, hunter_drafts, hunter_runs (supabase/hunter.sql).
// Practice mode (no Supabase settings): data/hunter-db.json on this computer.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { hunterServerFile } from "../media-store.js";
import { isRemote, remoteStore } from "../agent-store.js";

// On MilesWeb the Hunter keeps its data in the store folder; on GitHub (AGENT_STORE_URL set) it saves on MilesWeb.
const usingSupabase = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY) && !isRemote() && (process.env.USE_SUPABASE === "1" || !hunterServerFile());

function supabaseStore() {
  const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  const check = ({ data, error }) => {
    if (error) throw new Error(`Database error: ${error.message}`);
    return data;
  };
  return {
    async getPage(url) {
      return check(await sb.from("hunter_pages").select("*").eq("url", url).maybeSingle());
    },
    async savePage(row) {
      check(await sb.from("hunter_pages").upsert(row, { onConflict: "url" }));
    },
    async listPages() {
      return check(await sb.from("hunter_pages").select("*").order("url"));
    },
    async knownUrls(urls) {
      const known = new Set();
      for (let i = 0; i < urls.length; i += 25) {
        check(await sb.from("hunter_items").select("url").in("url", urls.slice(i, i + 25))).forEach((r) => known.add(r.url));
      }
      return known;
    },
    // Which of these titles (as titleKey) were already saved for this source, whatever their link was.
    async knownTitles(sourceName, titles) {
      const known = new Set();
      const unique = [...new Set(titles.filter(Boolean))];
      for (let i = 0; i < unique.length; i += 25) {
        check(await sb.from("hunter_items").select("title").eq("source_name", sourceName).in("title", unique.slice(i, i + 25))).forEach((r) => known.add(String(r.title || "").replace(/\s+/g, " ").trim().toLowerCase()));
      }
      return known;
    },
    async addItems(rows) {
      if (rows.length) check(await sb.from("hunter_items").upsert(rows, { onConflict: "url", ignoreDuplicates: true }));
    },
    async fingerprintSeen(fingerprint, exceptId) {
      const rows = check(await sb.from("hunter_items").select("id").eq("fingerprint", fingerprint).neq("id", exceptId).limit(1));
      return rows.length > 0;
    },
    async itemsWithStatus(status, limit = 50) {
      return check(await sb.from("hunter_items").select("*").eq("status", status).order("found_at", { ascending: true }).limit(limit));
    },
    async updateItem(id, fields) {
      check(await sb.from("hunter_items").update(fields).eq("id", id));
    },
    async createDraft(draft) {
      const id = crypto.randomUUID();
      check(await sb.from("hunter_drafts").insert({ id, ...draft }));
      return id;
    },
    async getDraft(id) {
      return check(await sb.from("hunter_drafts").select("*").eq("id", id).maybeSingle());
    },
    async updateDraft(id, fields) {
      check(await sb.from("hunter_drafts").update({ ...fields, updated_at: new Date().toISOString() }).eq("id", id));
    },
    async listDrafts({ status, limit = 300 }) {
      return check(await sb.from("hunter_drafts").select("*").eq("status", status).order("event_at", { ascending: false }).limit(limit));
    },
    async recentDrafts(days) {
      const since = new Date(Date.now() - days * 86400000).toISOString();
      return check(await sb.from("hunter_drafts").select("id, event, headline, state, sources, status").gte("created_at", since));
    },
    async recentRejected(days, limit = 20) {
      const since = new Date(Date.now() - days * 86400000).toISOString();
      return check(await sb.from("hunter_drafts").select("event, headline").eq("status", "rejected").gte("updated_at", since).limit(limit));
    },
    async logRun(run) {
      check(await sb.from("hunter_runs").insert(run));
    },
    async lastRun() {
      return check(await sb.from("hunter_runs").select("*").order("started_at", { ascending: false }).limit(1).maybeSingle());
    },
    async saveProof(bytes, contentType) {
      const name = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.webp`;
      check(await sb.storage.from("hunter-proof").upload(name, bytes, { contentType, upsert: false }));
      return name;
    },
    async readProof(name) {
      const blob = check(await sb.storage.from("hunter-proof").download(name));
      return new Uint8Array(await blob.arrayBuffer());
    },
  };
}

function localStore(file = hunterServerFile() || path.join(process.cwd(), "data", "hunter-db.json")) {
  const load = () => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : { pages: [], items: [], drafts: [], runs: [] });
  const save = (db) => (fs.mkdirSync(path.dirname(file), { recursive: true }), fs.writeFileSync(file, JSON.stringify(db, null, 1)));
  const change = (fn) => {
    const db = load();
    const result = fn(db);
    save(db);
    return result;
  };
  const newest = (key) => (a, b) => String(b[key]).localeCompare(String(a[key]));
  return {
    async getPage(url) {
      return load().pages.find((p) => p.url === url) || null;
    },
    async savePage(row) {
      change((db) => {
        const i = db.pages.findIndex((p) => p.url === row.url);
        db.pages[i < 0 ? db.pages.length : i] = { ...db.pages[i], ...row };
      });
    },
    async listPages() {
      return load().pages;
    },
    async knownUrls(urls) {
      const all = new Set(load().items.map((i) => i.url));
      return new Set(urls.filter((u) => all.has(u)));
    },
    async knownTitles(sourceName, titles) {
      const want = new Set(titles.map((t) => String(t || "").replace(/\s+/g, " ").trim().toLowerCase()));
      return new Set(load().items.filter((i) => i.source_name === sourceName).map((i) => String(i.title || "").replace(/\s+/g, " ").trim().toLowerCase()).filter((t) => want.has(t)));
    },
    async addItems(rows) {
      change((db) => {
        const all = new Set(db.items.map((i) => i.url));
        for (const r of rows) if (!all.has(r.url)) db.items.push({ id: crypto.randomUUID(), found_at: new Date().toISOString(), ...r });
      });
    },
    async fingerprintSeen(fingerprint, exceptId) {
      return load().items.some((i) => i.fingerprint === fingerprint && i.id !== exceptId);
    },
    async itemsWithStatus(status, limit = 50) {
      return load().items.filter((i) => i.status === status).slice(0, limit);
    },
    async updateItem(id, fields) {
      change((db) => Object.assign(db.items.find((i) => i.id === id) || {}, fields));
    },
    async createDraft(draft) {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      change((db) => db.drafts.push({ id, created_at: now, updated_at: now, status: "pending", ...draft }));
      return id;
    },
    async getDraft(id) {
      return load().drafts.find((d) => d.id === id) || null;
    },
    async updateDraft(id, fields) {
      change((db) => Object.assign(db.drafts.find((d) => d.id === id) || {}, fields, { updated_at: new Date().toISOString() }));
    },
    async listDrafts({ status, limit = 300 }) {
      return load().drafts.filter((d) => d.status === status).sort(newest("event_at")).slice(0, limit);
    },
    async recentDrafts(days) {
      const since = new Date(Date.now() - days * 86400000).toISOString();
      return load().drafts.filter((d) => d.created_at >= since);
    },
    async recentRejected(days, limit = 20) {
      const since = new Date(Date.now() - days * 86400000).toISOString();
      return load().drafts.filter((d) => d.status === "rejected" && d.updated_at >= since).slice(0, limit);
    },
    async logRun(run) {
      change((db) => db.runs.push(run));
    },
    async lastRun() {
      return load().runs.sort(newest("started_at"))[0] || null;
    },
    async saveProof(bytes) {
      const name = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.webp`;
      const full = path.join(path.dirname(file), "hunter-proof", name);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, Buffer.from(bytes));
      return name;
    },
    async readProof(name) {
      return new Uint8Array(fs.readFileSync(path.join(path.dirname(file), "hunter-proof", name)));
    },
  };
}

export const hunterStore = isRemote() ? remoteStore("hunter") : usingSupabase ? supabaseStore() : localStore();
export { localStore as createLocalHunterStore };
