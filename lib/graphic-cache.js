// Keeps the finished news graphics (/poster/<story>?variant=web) as files on the server. Drawing one takes many seconds,
// so each is drawn once, one at a time, in the background; until it is ready the reader gets the plain illustration.
import { mkdir, readFile, writeFile, rename, readdir, stat, unlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const KEEP = 1500; // files (about 60 KB each); the oldest go first
const folder = () => process.env.GRAPHIC_CACHE_DIR || path.join(os.tmpdir(), "insightne-graphics");
const fileOf = (key) => path.join(folder(), `${key.replace(/[^a-zA-Z0-9-]/g, "_")}.webp`);

export const savedGraphic = (key) => readFile(fileOf(key)).catch(() => null);

const waiting = new Set();
let line = Promise.resolve();

// Puts one graphic in the line (never the same one twice). `draw` gives the finished picture, or null if it could not.
export function drawLater(key, draw) {
  if (waiting.has(key) || waiting.size >= 80) return line;
  waiting.add(key);
  line = line.then(async () => {
    try {
      const picture = await draw();
      if (!picture) return;
      await mkdir(folder(), { recursive: true });
      const part = `${fileOf(key)}.${process.pid}.part`; // written beside, then renamed: no reader ever gets half a file
      await writeFile(part, picture);
      await rename(part, fileOf(key));
      await tidy();
    } catch (e) {
      console.error("News graphic not made:", key, e.message);
    } finally {
      waiting.delete(key);
    }
  });
  return line;
}

async function tidy() {
  const names = (await readdir(folder())).filter((n) => n.endsWith(".webp"));
  if (names.length <= KEEP) return;
  const aged = await Promise.all(names.map(async (n) => ({ n, t: (await stat(path.join(folder(), n)).catch(() => ({ mtimeMs: 0 }))).mtimeMs })));
  for (const { n } of aged.sort((a, b) => a.t - b.t).slice(0, names.length - KEEP)) await unlink(path.join(folder(), n)).catch(() => {});
}
