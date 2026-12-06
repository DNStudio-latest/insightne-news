// Saves the news collector's and News Hunter's work on this server (see lib/agent-store.js for the other side).
// Only a request with the secret token (AGENT_STORE_TOKEN) is answered. Requests run one at a time, so two saves never
// write the store file together. Only the store's own functions can be called.
import { NextResponse } from "next/server";
import { createLocalDb, sqliteFile } from "../../../lib/db.js";
import { exportJsonStore, importJsonStore } from "../../../lib/sqlite-db.js";
import { createLocalHunterStore } from "../../../lib/hunter/store.js";
import fs from "node:fs";
import path from "node:path";
import { decode, encode, isRemote, sameSecret } from "../../../lib/agent-store.js";
import { hunterServerFile, serverStoreFolder, storeFile } from "../../../lib/media-store.js";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

let queue = Promise.resolve();
const oneAtATime = (task) => {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
};

const reply = (status, body) => new NextResponse(encode(body), { status, headers: { "content-type": "application/json", "Cache-Control": "no-store" } });

function storeFor(target) {
  if (target === "db") return createLocalDb();
  if (target === "hunter") return createLocalHunterStore();
  return null;
}

// Everything the store keeps, read as the store would read it (the file may be split into parts).
function readAll() {
  const join = (file) => {
    if (!file || !fs.existsSync(file)) return null;
    let text = fs.readFileSync(file, "utf8");
    for (let i = 2; fs.existsSync(`${file}.part${i}`); i++) text += fs.readFileSync(`${file}.part${i}`, "utf8");
    return JSON.parse(text);
  };
  const sqlite = sqliteFile();
  return { exported_at: new Date().toISOString(), store: sqlite ? exportJsonStore(sqlite) : join(storeFile()), hunter: join(hunterServerFile()) };
}

// The token: the AGENT_STORE_TOKEN setting, or else the file store/agent-token.txt in the server's store folder
// (that folder survives new deploys, and the MilesWeb panel has no place for settings).
function serverToken() {
  if (process.env.AGENT_STORE_TOKEN) return process.env.AGENT_STORE_TOKEN.trim();
  const folder = serverStoreFolder();
  const file = folder ? path.join(folder, "agent-token.txt") : null;
  return file && fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim() : "";
}

export async function POST(request) {
  const token = serverToken();
  if (!token || isRemote()) return reply(503, { ok: false, error: "The save service is not set up on this server." });
  const auth = request.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ") || !sameSecret(auth.slice(7).trim(), token)) return reply(403, { ok: false, error: "Not allowed." });

  let body;
  try {
    body = decode(await request.text());
  } catch {
    return reply(400, { ok: false, error: "Bad request." });
  }
  const { target, method, args } = body || {};
  if (target === "backup") return reply(200, { ok: true, result: readAll() });
  // One-time move of the stories file into SQLite, and the switch itself (see lib/sqlite-db.js). Never overwrites anything.
  if (target === "sqlite") {
    try {
      const json = storeFile();
      if (!json) return reply(400, { ok: false, error: "No store file." });
      const sqlite = json.replace(/\.json$/, ".sqlite");
      const flag = path.join(path.dirname(json), "use-sqlite");
      const result = await oneAtATime(() => {
        if (method === "status") return { sqlite_exists: fs.existsSync(sqlite), flag: fs.existsSync(flag), active: Boolean(sqliteFile()) };
        if (method === "migrate") {
          if (fs.existsSync(sqlite)) throw new Error("The SQLite file already exists.");
          const j = JSON.parse(fs.readFileSync(json, "utf8")); // (a split copy is not expected here)
          importJsonStore(j, sqlite);
          const x = exportJsonStore(sqlite);
          return { json_stories: j.stories.length, sqlite_stories: x.stories.length, json_sources: j.sources.length, sqlite_sources: x.sources.length, json_editors: (j.editors || []).length, sqlite_editors: x.editors.length };
        }
        if (method === "on") { if (!fs.existsSync(sqlite)) throw new Error("No SQLite file yet."); fs.writeFileSync(flag, "on\n"); return { active: Boolean(sqliteFile()) }; }
        if (method === "off") { fs.rmSync(flag, { force: true }); return { active: Boolean(sqliteFile()) }; }
        throw new Error("Unknown step.");
      });
      return reply(200, { ok: true, result });
    } catch (err) {
      return reply(500, { ok: false, error: String(err?.message || err).slice(0, 300) });
    }
  }
  const store = storeFor(target);
  if (!store || typeof method !== "string" || method.startsWith("_") || typeof store[method] !== "function") {
    return reply(400, { ok: false, error: "Unknown save." });
  }
  try {
    const result = await oneAtATime(() => store[method](...(Array.isArray(args) ? args : [])));
    return reply(200, { ok: true, result: result === undefined ? null : result });
  } catch (err) {
    return reply(500, { ok: false, error: String(err?.message || err).slice(0, 300) });
  }
}
