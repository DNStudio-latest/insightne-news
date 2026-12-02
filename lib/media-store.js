// Where photos and the site's data are kept on the MilesWeb server: "media" and "store" folders next to the "deploys"
// folder, so they survive every new deploy. Set MEDIA_DIR or LOCAL_DB_FILE to override. On your own computer (no deploys
// folder) these are null, so photos and stories go to Supabase as before.
import fs from "node:fs";
import path from "node:path";

const serverRoot = () => {
  const m = process.cwd().match(/^(.*)[\/]deploys[\/][^\/]+$/);
  return m ? m[1] : null;
};

export function mediaDir() {
  if (process.env.MEDIA_DIR) return process.env.MEDIA_DIR;
  const root = serverRoot();
  return root ? path.join(root, "media") : null;
}

// The stories data file on the server, when it has been put there (see the store folder), otherwise null.
export function storeFile() {
  if (process.env.LOCAL_DB_FILE) return process.env.LOCAL_DB_FILE;
  const root = serverRoot();
  const file = root ? path.join(root, "store", "local-db.json") : null;
  return file && fs.existsSync(file) ? file : null;
}

// The store folder on the server (outside the deploys folder), or null on your own computer.
export function serverStoreFolder() {
  const root = serverRoot();
  return root ? path.join(root, "store") : null;
}

// The News Hunter's own data file on the server (store folder), or null on your own computer.
export function hunterServerFile() {
  if (process.env.HUNTER_DB_FILE) return process.env.HUNTER_DB_FILE;
  const root = serverRoot();
  return root ? path.join(root, "store", "hunter-db.json") : null;
}
