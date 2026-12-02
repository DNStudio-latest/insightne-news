// Serves the photos kept on the server's disk (see lib/media-store.js).
import fs from "node:fs";
import path from "node:path";
import { mediaDir } from "../../../../lib/media-store.js";

const TYPES = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

export async function GET(_request, { params }) {
  const { name } = await params;
  const dir = mediaDir();
  if (!dir || !/^[a-f0-9-]+(\.w\d+)?\.(jpg|png|webp)$/.test(name)) return new Response("Not found", { status: 404 });
  try {
    const bytes = fs.readFileSync(path.join(dir, name));
    return new Response(bytes, { headers: { "Content-Type": TYPES[name.split(".").pop()], "Cache-Control": "public, max-age=31536000, immutable" } });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
