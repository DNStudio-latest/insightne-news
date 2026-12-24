import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtemp } from "node:fs/promises";

process.env.GRAPHIC_CACHE_DIR = await mkdtemp(path.join(os.tmpdir(), "graphics-test-"));
const { savedGraphic, drawLater, graphicFolder } = await import("../lib/graphic-cache.js");

test("a graphic is drawn once, kept, and a failed one does not stop the next", async () => {
  let drawn = 0;
  const draw = async () => (drawn++, Buffer.from("picture"));
  assert.equal(await savedGraphic("a-card-1"), null);
  drawLater("a-card-1", draw);
  drawLater("a-card-1", draw);
  drawLater("bad-card-1", async () => { throw new Error("no photo"); });
  await drawLater("b-card-1", draw);
  assert.equal(drawn, 2);
  assert.equal(String(await savedGraphic("a-card-1")), "picture");
  assert.equal(await savedGraphic("bad-card-1"), null);
  assert.equal(String(await savedGraphic("b-card-1")), "picture");
});

test("a key can never point outside the folder", async () => {
  await drawLater("../../outside", async () => Buffer.from("x"));
  assert.equal(String(await savedGraphic("../../outside")), "x");
});

test("on the live server the pictures are kept outside the version's folder", () => {
  const given = process.env.GRAPHIC_CACHE_DIR;
  delete process.env.GRAPHIC_CACHE_DIR;
  assert.equal(graphicFolder(path.join("site", "deploys", "abc123")), path.join("site", "insightne-graphics"));
  assert.equal(graphicFolder(path.join("home", "website")), path.join(os.tmpdir(), "insightne-graphics"));
  process.env.GRAPHIC_CACHE_DIR = given;
});
