// Weekly copy of the news data that lives on the MilesWeb server (the store file and the Hunter file).
// It asks the server for everything, locks it with the backup passphrase, checks it can be unlocked, and writes one file.
//   node scripts/backup-from-server.js --out <folder> --passphrase-file <file>
// Needs AGENT_STORE_URL and AGENT_STORE_TOKEN (same values as the save service). Nothing secret is printed.
import fs from "node:fs";
import path from "node:path";
import { encryptBackup, decryptBackup } from "../lib/backup.js";

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};

const out = arg("out") || "backups";
const passFile = arg("passphrase-file");
const passphrase = (passFile ? fs.readFileSync(passFile, "utf8") : process.env.BACKUP_PASSPHRASE || "").trim();
const url = (process.env.AGENT_STORE_URL || "").trim();
const token = (process.env.AGENT_STORE_TOKEN || "").trim();
if (!url || !token) throw new Error("AGENT_STORE_URL and AGENT_STORE_TOKEN are needed.");

const res = await fetch(url, {
  method: "POST",
  headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
  body: JSON.stringify({ target: "backup" }),
  signal: AbortSignal.timeout(180000),
});
const body = JSON.parse(await res.text());
if (!res.ok || !body.ok) throw new Error(`The save service did not answer (${res.status}).`);
const data = body.result;
if (!data.store) throw new Error("The server has no story file to back up.");

const file = encryptBackup(Buffer.from(JSON.stringify(data)), passphrase);
// Unlock it again to be sure it can be read back, and check the story count.
const back = JSON.parse(decryptBackup(file, passphrase).toString("utf8"));
const stories = (back.store.stories || []).length;
if (stories !== (data.store.stories || []).length) throw new Error("Backup check failed: story count differs.");
fs.mkdirSync(out, { recursive: true });
const name = `insightne-store-${data.exported_at.slice(0, 10)}.json.enc`;
fs.writeFileSync(path.join(out, name), file);
console.log(`Backup written: ${path.join(out, name)} (${(file.length / 1048576).toFixed(2)} MB, ${stories} stories). Checked: it unlocks.`);
