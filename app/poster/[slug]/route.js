// The InsightNE news poster (1920 × 1080) for a published story: the story's own photo with a headline panel, key
// points and the link. /poster/<story>[?format=jpg][&layout=left|right|bottom]. The photo is only cropped, evened out
// and lightly brightened (never redrawn); all text comes word for word from the story (lib/poster-text.js). The text goes
// where the people in the photo are not (lib/poster-layout.js). English only: Bengali letters do not join correctly in
// these pictures. A picture made from an AI illustration says so on the poster.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import sharp from "sharp";
import { db } from "../../../lib/db.js";
import { settings } from "../../../lib/config.js";
import { pictureOf } from "../../../lib/proof-shot.js";
import { AI_CREDIT } from "../../../lib/images.js";
import { posterContent, posterEligible, graphicUrl } from "../../../lib/poster-text.js";
import { savedGraphic, drawLater } from "../../../lib/graphic-cache.js";
import { smallPhotoUrl } from "../../../lib/photo-url.js";
import { chooseLayout } from "../../../lib/poster-layout.js";

export const dynamic = "force-dynamic";

const W = 1920;
const H = 1080;
const NAVY = "#0a2540";
const DEEP = "#06152e"; // the darker navy of the bottom bar
const YELLOW = "#ffd400"; // the website graphic only
const RED = "#e11d2e";
const SLANT = "skewX(-9deg)"; // the headline and tags lean forward, like a broadcast news graphic
const LAYOUTS = ["bottom", "left", "right"];

// The poster shapes: "wide" 16:9 (the default), "landscape" 1.91:1 (Facebook's standard picture), "portrait" 4:5 (the tallest
// picture Instagram shows in full, so it takes the most room in the feed) and "square" 1:1. portrait and square are drawn
// "stacked": the photo on top, the text on its own panel below, so the text never covers the people.
export const SHAPES = {
  wide: { w: 1920, h: 1080 },
  landscape: { w: 1910, h: 1000 },
  portrait: { w: 1080, h: 1350, stacked: true, photo: 700 },
  square: { w: 1080, h: 1080, stacked: true, photo: 540 },
};

const font = (file) => readFile(path.join(process.cwd(), "assets", "fonts", file));

// Facebook / Instagram poster fonts: Anton (tall condensed capitals) for the headline, Montserrat for everything else.
async function posterFonts() {
  const [head, semi, extra] = await Promise.all([font("Anton-Regular.ttf"), font("Montserrat-SemiBold.ttf"), font("Montserrat-ExtraBold.ttf")]);
  return [
    { name: "Head", data: head, weight: 400, style: "normal" },
    { name: "Sans", data: semi, weight: 600, style: "normal" },
    { name: "Sans", data: extra, weight: 800, style: "normal" },
  ];
}

// The photo, cropped to 16:9 around its most striking part, with its brightness and contrast evened out and a little
// sharper, as a JPEG data link, plus the best place for the text (layout). `layout` (optional) forces one.
export async function preparedPhoto(url, w = W, h = H, { headlineLength = 0, layout = null } = {}) {
  try {
    const res = await fetch(new URL(url, settings.siteUrl), { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return null;
    const jpeg = await sharp(Buffer.from(await res.arrayBuffer()), { failOn: "none" })
      .rotate()
      .resize(w, h, { fit: "cover", position: sharp.strategy.attention })
      .normalise({ lower: 1, upper: 99 })
      .modulate({ brightness: 1.04, saturation: 1.08 })
      .linear(1.05, -3)
      .sharpen()
      .jpeg({ quality: 90 })
      .toBuffer();
    const chosen = LAYOUTS.includes(layout) ? layout : (await chooseLayout(jpeg, { headlineLength })).layout;
    return { url: `data:image/jpeg;base64,${jpeg.toString("base64")}`, layout: chosen };
  } catch {
    return null;
  }
}

// Gradient that darkens the side the text is on (and the bottom, for the bottom layout).
const shade = (layout, w, h, stripHeight = 0) =>
  layout === "bottom"
    ? { position: "absolute", left: 0, top: 0, width: w, height: h, display: "flex", background: "linear-gradient(180deg, rgba(10,37,64,0.5) 0%, rgba(10,37,64,0) 22%, rgba(10,37,64,0) 38%, rgba(10,37,64,0.92) 72%, rgba(10,37,64,0.98) 100%)" }
    : {
        position: "absolute",
        top: 0,
        bottom: stripHeight,
        [layout]: 0,
        width: Math.round(w * 0.58),
        display: "flex",
        background: `linear-gradient(${layout === "left" ? 90 : 270}deg, rgba(10,37,64,0.97) 0%, rgba(10,37,64,0.93) 60%, rgba(10,37,64,0) 100%)`,
      };

const HeadlineWords = ({ words, size, shadow = "0 3px 14px rgba(0,0,0,0.6)" }) => (
  <div style={{ display: "flex", flexWrap: "wrap", fontSize: size, fontWeight: 700, lineHeight: 1.08, textTransform: "uppercase", textShadow: shadow }}>
    {words.map((w, i) => (
      <span key={i} style={{ display: "flex", marginRight: size * 0.28, color: w.key ? YELLOW : "#fff" }}>{w.text}</span>
    ))}
  </div>
);

const headlineSize = (text) => (text.length <= 45 ? 96 : text.length <= 70 ? 84 : text.length <= 100 ? 72 : text.length <= 140 ? 62 : 52);
const sideSize = (text, hasPoints) => Math.round((text.length <= 45 ? 88 : text.length <= 70 ? 76 : text.length <= 100 ? 66 : 56) * (hasPoints ? 0.92 : 1));

// The news graphic for the website (variant=web): the AI illustration with the place and date, the headline and the brand
// on it, in two sizes. Text sizes are set per size, so the headline stays readable on a small card.
async function webGraphic(story, sizeName, layoutName) {
  const full = sizeName === "full";
  const [w, h] = full ? [1600, 900] : [1024, 576];
  const L = full ? { pad: 52, pill: 30, brand: 46, top: 38, sub: 30, max: 84 } : { pad: 32, pill: 26, brand: 36, top: 26, sub: 0, max: 66 };
  const original = pictureOf(story);
  const c = posterContent(story);
  const [sansBold, sans, prepared] = await Promise.all([font("noto-sans-latin-700-normal.woff"), font("noto-sans-latin-500-normal.woff"), preparedPhoto(original, w, h, { headlineLength: c.headline.length, layout: layoutName })]);
  if (!prepared) return null; // the reader keeps seeing the plain illustration
  const { url: photo, layout } = prepared;
  const side = layout !== "bottom";
  const size = Math.round(L.max * (side ? 0.92 : 1) * (c.headline.length <= 40 ? 1 : c.headline.length <= 70 ? 0.86 : c.headline.length <= 100 ? 0.74 : 0.62));
  const textBox = side
    ? { position: "absolute", top: L.top + 70, bottom: L.pad, [layout]: L.pad, width: Math.round(w * 0.5), display: "flex", flexDirection: "column", justifyContent: "center" }
    : { position: "absolute", left: L.pad, right: L.pad, bottom: L.pad, display: "flex", flexDirection: "column" };
  const picture = new ImageResponse(
    (
      <div style={{ width: w, height: h, display: "flex", position: "relative", background: NAVY, fontFamily: "Sans", color: "#fff" }}>
        <img src={photo} width={w} height={h} style={{ position: "absolute", left: 0, top: 0 }} />
        <div style={shade(layout, w, h)} />
        <div style={{ position: "absolute", [side ? layout : "left"]: L.pad, top: L.top, display: "flex", background: YELLOW, color: NAVY, fontSize: L.pill, fontWeight: 700, padding: "6px 16px", letterSpacing: 1 }}>{c.dateline}</div>
        <div style={{ position: "absolute", [layout === "right" ? "left" : "right"]: L.pad, top: L.top - 4, display: "flex", fontSize: L.brand, fontWeight: 700, textShadow: "0 2px 10px rgba(0,0,0,0.7)" }}>
          InsightNE<span style={{ color: YELLOW, marginLeft: 10 }}>News</span>
        </div>
        <div style={textBox}>
          <div style={{ display: "flex", width: 96, height: 8, background: YELLOW, marginBottom: 14 }} />
          <HeadlineWords words={c.words} size={size} />
          {L.sub > 0 && c.supporting && <div style={{ display: "flex", fontSize: L.sub, fontWeight: 500, color: "#dbe7f3", marginTop: 16, lineHeight: 1.3 }}>{c.supporting}</div>}
        </div>
      </div>
    ),
    { width: w, height: h, fonts: [{ name: "Sans", data: sansBold, weight: 700, style: "normal" }, { name: "Sans", data: sans, weight: 500, style: "normal" }] },
  );
  return sharp(Buffer.from(await picture.arrayBuffer())).webp({ quality: 84 }).toBuffer();
}

// The saved graphic if there is one. If not, the plain illustration straight away, while the graphic is drawn for next time.
async function webGraphicResponse(story, query) {
  const size = query.get("size") === "full" ? "full" : "card";
  const layout = LAYOUTS.includes(query.get("layout")) ? query.get("layout") : null;
  const version = new URL(graphicUrl(story, size), settings.siteUrl).searchParams.get("v");
  const key = [story.slug, size, layout, version].filter(Boolean).join("-");
  const saved = await savedGraphic(key);
  // The address carries a version (v=) that changes with the story, so the picture may be kept for a year.
  if (saved) return new Response(saved, { headers: { "Content-Type": "image/webp", "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable" } });
  drawLater(key, () => webGraphic(story, size, layout));
  const original = pictureOf(story);
  const plain = (size === "card" && smallPhotoUrl(original)) || original;
  return new Response(null, { status: 307, headers: { Location: new URL(plain, settings.siteUrl).toString(), "Cache-Control": "no-store" } });
}

// ---- Facebook / Instagram poster pieces (broadcast news look: Anton headline leaning forward, red blocks, numbered points) ----

const SHADOW = "0 3px 14px rgba(0,0,0,0.6)";

// One headline word. The key words (figures, abbreviations, one main noun) sit on a red block.
const PWord = ({ w, size }) => (
  <div style={{ display: "flex", marginRight: size * 0.2, marginBottom: size * 0.05, padding: w.key ? `0 ${Math.round(size * 0.13)}px` : 0, background: w.key ? RED : "transparent", color: "#fff", transform: SLANT, lineHeight: 1.12 }}>{w.text}</div>
);
const joinKeys = (words) => words.reduce((out, w) => {
  const last = out[out.length - 1];
  if (last && last.key && w.key) last.text += ` ${w.text}`;
  else out.push({ ...w });
  return out;
}, []);
const PHeadline = ({ words, size }) => (
  <div style={{ display: "flex", flexWrap: "wrap", fontFamily: "Head", fontSize: size, fontWeight: 400, textTransform: "uppercase", letterSpacing: size * 0.012, textShadow: SHADOW }}>
    {joinKeys(words).map((w, i) => <PWord key={i} w={w} size={size} />)}
  </div>
);

// "BREAKING NEWS" (red) only for a story marked breaking; every other story says "LATEST NEWS" (white).
const NewsTag = ({ breaking, size }) => (
  <div style={{ display: "flex", background: breaking ? RED : "#fff", color: breaking ? "#fff" : NAVY, fontFamily: "Sans", fontWeight: 800, fontSize: size, padding: `${Math.round(size * 0.3)}px ${Math.round(size * 0.8)}px`, letterSpacing: size * 0.08, transform: SLANT }}>{breaking ? "BREAKING NEWS" : "LATEST NEWS"}</div>
);

const Dateline = ({ text, size }) => (
  <div style={{ display: "flex", alignItems: "center", fontFamily: "Sans", fontWeight: 800, fontSize: size, letterSpacing: size * 0.07, color: "#fff", textShadow: SHADOW }}>
    <div style={{ display: "flex", width: size * 0.5, height: size * 0.5, background: RED, marginRight: size * 0.5 }} />
    {text}
  </div>
);

const Brand = ({ size }) => (
  <div style={{ display: "flex", alignItems: "center", fontFamily: "Sans", fontWeight: 800, fontSize: size, color: "#fff", background: "rgba(6,21,46,0.88)", padding: `${Math.round(size * 0.12)}px ${Math.round(size * 0.3)}px` }}>
    InsightNE
    <div style={{ display: "flex", background: RED, marginLeft: size * 0.22, padding: `0 ${Math.round(size * 0.22)}px`, transform: SLANT }}>NEWS</div>
  </div>
);

const AiLabel = ({ size }) => <div style={{ display: "flex", background: "rgba(0,0,0,0.65)", color: "#fff", fontFamily: "Sans", fontWeight: 800, fontSize: size, padding: `${Math.round(size * 0.25)}px ${Math.round(size * 0.6)}px`, letterSpacing: size * 0.1 }}>AI ILLUSTRATION</div>;

// A numbered key point: a red circle with the number, then the sentence from the story.
const PointRow = ({ n, text, size, first }) => (
  <div style={{ display: "flex", alignItems: "flex-start", marginTop: first ? 0 : Math.round(size * 0.5) }}>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: size * 1.5, height: size * 1.5, borderRadius: size * 0.75, background: RED, color: "#fff", fontFamily: "Sans", fontWeight: 800, fontSize: size * 0.85, marginRight: size * 0.6, flexShrink: 0 }}>{n}</div>
    <div style={{ display: "flex", fontFamily: "Sans", fontWeight: 600, fontSize: size, lineHeight: 1.3, color: "#fff" }}>{text}</div>
  </div>
);

// The panel of key points (bottom layout). `size` is the sentence size.
const PointsPanel = ({ points, size, width }) => (
  <div style={{ display: "flex", flexDirection: "column", width, background: "rgba(6,21,46,0.88)", borderTop: `8px solid ${RED}`, padding: `${Math.round(size * 0.9)}px ${Math.round(size * 1.1)}px` }}>
    <div style={{ display: "flex", fontFamily: "Sans", fontWeight: 800, fontSize: size * 0.9, color: "#fff", letterSpacing: size * 0.18, marginBottom: size * 0.7 }}>KEY POINTS</div>
    {points.map((p, i) => <PointRow key={i} n={i + 1} text={p} size={size} first={i === 0} />)}
  </div>
);

// The bar at the foot: a red arrow button, "READ THE FULL STORY" and the short link.
const CtaBar = ({ w, h, link, size, pad }) => (
  <div style={{ display: "flex", alignItems: "center", flexShrink: 0, width: w, height: h, background: DEEP, borderTop: `6px solid ${RED}`, padding: `0 ${pad}px`, fontFamily: "Sans", color: "#fff" }}>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: h * 0.58, height: h * 0.58, borderRadius: h * 0.29, background: RED, marginRight: h * 0.28 }}>
      <div style={{ display: "flex", width: h * 0.15, height: h * 0.15, borderTop: "5px solid #fff", borderRight: "5px solid #fff", transform: "rotate(45deg)", marginLeft: -h * 0.05 }} />
    </div>
    <div style={{ display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", fontWeight: 800, fontSize: size, letterSpacing: size * 0.06 }}>READ THE FULL STORY</div>
      <div style={{ display: "flex", fontWeight: 600, fontSize: size * 0.72, color: "#c9d6e8", marginTop: 2 }}>{link}</div>
    </div>
  </div>
);

const shortLink = (story) => `${settings.siteUrl.replace(/^https?:\/\/(www\.)?/, "")}/s/${story.slug.split("-").pop()}`;

// The stacked poster (portrait and square): photo on top with the tag and brand on it, a red place-and-date label on the
// edge, and a navy panel below with the headline, one supporting line (and up to two numbered key points when there is
// room), then the link bar.
async function stackedPoster(story, c, shape, asJpeg) {
  const { w, h, photo: photoH } = shape;
  const [fonts, prepared] = await Promise.all([posterFonts(), preparedPhoto(pictureOf(story), w, photoH, { layout: "bottom" })]);
  if (!prepared) return new Response("The photo could not be loaded", { status: 502 });
  const ai = story.image_credit === AI_CREDIT;
  const len = c.headline.length;
  const square = w === h;
  const tall = h >= 1300;
  const points = tall && len <= 50 ? c.points.slice(0, 2).filter((p) => p.length <= 90) : [];
  const showSub = c.supporting && len <= (square ? 80 : 100);
  const base = len <= 45 ? 112 : len <= 70 ? 94 : len <= 100 ? 78 : len <= 140 ? 64 : 54;
  const size = Math.round(Math.min(base * (square ? 0.78 : 1), points.length ? 84 : 999));
  const BAR = 108;
  const picture = new ImageResponse(
    (
      <div style={{ width: w, height: h, display: "flex", flexDirection: "column", position: "relative", background: NAVY, fontFamily: "Sans", color: "#fff" }}>
        <div style={{ display: "flex", position: "relative", width: w, height: photoH }}>
          <img src={prepared.url} width={w} height={photoH} style={{ position: "absolute", left: 0, top: 0 }} />
          <div style={{ position: "absolute", left: 0, top: 0, width: w, height: photoH, display: "flex", background: "linear-gradient(180deg, rgba(6,21,46,0.7) 0%, rgba(6,21,46,0) 26%, rgba(6,21,46,0) 70%, rgba(10,37,64,0.85) 100%)" }} />
          <div style={{ position: "absolute", left: 44, top: 40, display: "flex" }}><NewsTag breaking={c.breaking} size={30} /></div>
          <div style={{ position: "absolute", right: 44, top: 38, display: "flex" }}><Brand size={42} /></div>
          {ai && <div style={{ position: "absolute", left: 44, top: 108, display: "flex" }}><AiLabel size={20} /></div>}
        </div>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", flexGrow: 1, overflow: "hidden", padding: "30px 52px 12px", borderTop: `10px solid ${RED}` }}>
          <PHeadline words={c.words} size={size} />
          {showSub && <div style={{ display: "flex", fontFamily: "Sans", fontWeight: 600, fontSize: 30, color: "#dbe7f3", marginTop: 18, lineHeight: 1.3 }}>{c.supporting}</div>}
          {points.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", marginTop: 22 }}>
              {points.map((p, i) => <PointRow key={i} n={i + 1} text={p} size={26} first={i === 0} />)}
            </div>
          )}
        </div>
        <CtaBar w={w} h={BAR} link={shortLink(story)} size={32} pad={48} />
        {/* The place and date, on the edge between the photo and the panel */}
        <div style={{ position: "absolute", left: 40, top: photoH - 30, display: "flex", background: RED, padding: "10px 30px", transform: SLANT }}>
          <div style={{ display: "flex", fontFamily: "Sans", fontWeight: 800, fontSize: 28, letterSpacing: 2, color: "#fff" }}>{c.dateline}</div>
        </div>
      </div>
    ),
    { width: w, height: h, fonts, headers: { "Cache-Control": "no-store" } },
  );
  if (!asJpeg) return picture;
  const jpeg = await sharp(Buffer.from(await picture.arrayBuffer())).jpeg({ quality: 90, mozjpeg: true }).toBuffer();
  return new Response(jpeg, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=3600" } });
}

// Sizes of the Anton headline on the wide shapes: along the bottom, and in a side column.
const wideBottomSize = (len) => (len <= 45 ? 124 : len <= 70 ? 100 : len <= 100 ? 84 : len <= 140 ? 72 : 62);
const wideSideSize = (len, hasPoints) => Math.round((len <= 45 ? 100 : len <= 70 ? 82 : len <= 100 ? 68 : 58) * (hasPoints ? 0.94 : 1));

// The wide shapes (wide 16:9 and landscape 1.91:1): the text sits over the photo, on the clearer side (lib/poster-layout.js).
export async function renderPoster(story, query) {
  const c = posterContent(story);
  const shapeName = SHAPES[query.get("shape")] ? query.get("shape") : "wide";
  const SHAPE = SHAPES[shapeName];
  if (SHAPE.stacked) return stackedPoster(story, c, SHAPE, query.get("format") === "jpg");
  const W = SHAPE.w;
  const H = SHAPE.h;
  const [fonts, prepared] = await Promise.all([posterFonts(), preparedPhoto(pictureOf(story), W, H, { headlineLength: c.headline.length, layout: query.get("layout") })]);
  if (!prepared) return new Response("The photo could not be loaded", { status: 502 });
  const { url: photo, layout } = prepared;
  const ai = story.image_credit === AI_CREDIT;
  const link = shortLink(story);
  const side = layout !== "bottom";
  const STRIP = 108;
  const len = c.headline.length;
  const sidePoints = H >= 1080 ? c.points.slice(0, 3) : c.points.slice(0, 2);
  const hasPoints = c.points.length > 0;

  const picture = new ImageResponse(
    (
      <div style={{ width: W, height: H, display: "flex", position: "relative", background: NAVY, fontFamily: "Sans", color: "#fff" }}>
        <img src={photo} width={W} height={H} style={{ position: "absolute", left: 0, top: 0 }} />
        <div style={shade(layout, W, H, STRIP)} />
        {/* Along the bottom the headline starts high on the photo, so the shade is made stronger there (pale skies) */}
        {!side && <div style={{ position: "absolute", left: 0, top: Math.round(H * 0.2), width: W, height: Math.round(H * 0.5), display: "flex", background: "linear-gradient(180deg, rgba(6,21,46,0) 0%, rgba(6,21,46,0.6) 40%, rgba(6,21,46,0.88) 100%)" }} />}

        {/* Top: tag and place/date (on the text side), brand (on the other side) */}
        <div style={{ position: "absolute", [side ? layout : "left"]: 60, top: 44, display: "flex", alignItems: "center" }}>
          <NewsTag breaking={c.breaking} size={34} />
          <div style={{ display: "flex", marginLeft: 34 }}><Dateline text={c.dateline} size={30} /></div>
        </div>
        <div style={{ position: "absolute", [layout === "right" ? "left" : "right"]: 60, top: 40, display: "flex" }}><Brand size={58} /></div>
        {ai && <div style={{ position: "absolute", [side ? layout : "left"]: 60, top: 124, display: "flex" }}><AiLabel size={22} /></div>}

        {side ? (
          /* Text on one side, the people on the other */
          <div style={{ position: "absolute", top: 170, bottom: STRIP + 28, [layout]: 60, width: 860, display: "flex", flexDirection: "column", justifyContent: "center" }}>
            <PHeadline words={c.words} size={wideSideSize(len, sidePoints.length > 0)} />
            {c.supporting && <div style={{ display: "flex", fontFamily: "Sans", fontWeight: 600, fontSize: 30, color: "#dbe7f3", marginTop: 22, lineHeight: 1.3 }}>{c.supporting}</div>}
            {sidePoints.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", marginTop: 24, borderTop: `5px solid ${RED}`, paddingTop: 20 }}>
                {sidePoints.map((p, i) => <PointRow key={i} n={i + 1} text={p} size={25} first={i === 0} />)}
              </div>
            )}
          </div>
        ) : (
          /* Text along the bottom, the people above it */
          <div style={{ position: "absolute", left: 60, right: 60, bottom: STRIP + 28, display: "flex", alignItems: "flex-end" }}>
            <div style={{ display: "flex", flexDirection: "column", width: hasPoints ? 1060 : 1780 }}>
              <PHeadline words={c.words} size={wideBottomSize(len)} />
              {c.supporting && <div style={{ display: "flex", fontFamily: "Sans", fontWeight: 600, fontSize: 32, color: "#dbe7f3", marginTop: 24, lineHeight: 1.3 }}>{c.supporting}</div>}
            </div>
            {hasPoints && <div style={{ display: "flex", marginLeft: 56 }}><PointsPanel points={c.points} size={26} width={660} /></div>}
          </div>
        )}

        {/* Bottom bar: where to read it */}
        <div style={{ position: "absolute", left: 0, bottom: 0, display: "flex" }}><CtaBar w={W} h={STRIP} link={link} size={36} pad={60} /></div>
      </div>
    ),
    { width: W, height: H, fonts, headers: { "Cache-Control": "no-store" } },
  );
  if (query.get("format") !== "jpg") return picture;
  const jpeg = await sharp(Buffer.from(await picture.arrayBuffer())).jpeg({ quality: 90, mozjpeg: true }).toBuffer();
  return new Response(jpeg, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=3600" } });
}

export async function GET(request, { params }) {
  const { slug } = await params;
  const story = await db.getStoryBySlug(slug).catch(() => null);
  if (!posterEligible(story)) return new Response("No poster for this story", { status: 404 });
  const query = new URL(request.url).searchParams;
  if (query.get("variant") === "web") {
    // Only AI illustrations get text on them; a real photo is never changed.
    return story.image_credit === AI_CREDIT && settings.poster?.webGraphics !== false ? webGraphicResponse(story, query) : new Response("No graphic for this story", { status: 404 });
  }
  return renderPoster(story, query);
}
