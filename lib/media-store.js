// Where photos are kept on the MilesWeb server: a "media" folder next to the "deploys" folder, so it survives every new deploy.
// Set MEDIA_DIR to override. On your own computer (no deploys folder) this is null and photos go to Supabase as before.
import path from "node:path";

export function mediaDir() {
  if (process.env.MEDIA_DIR) return process.env.MEDIA_DIR;
  const m = process.cwd().match(/^(.*)[\/]deploys[\/][^\/]+$/);
  return m ? path.join(m[1], "media") : null;
}
