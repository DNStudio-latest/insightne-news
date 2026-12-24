"use client";
// Small pieces that run in the reader's browser.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Analytics } from "@vercel/analytics/next";
import { LANGUAGES } from "../lib/languages.js";

// Copies any text (e.g. the Top 5 message) so it can be pasted into your WhatsApp channel.
export function CopyTextButton({ text, label, className }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 4000);
        } catch {
          window.prompt("Copy this text:", text);
        }
      }}
    >
      {copied ? "✓ Copied — now paste it in your channel" : label}
    </button>
  );
}

export function CopyLinkButton({ url }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          window.prompt("Copy this link:", url);
        }
      }}
    >
      {copied ? "✓ Copied" : "Copy link"}
    </button>
  );
}

// The main menu. "Northeast ▾" opens a row with all eight states (a row, not a pop-up, so it works well on phones).
export function NavBar({ current, generalRegion, states, items, stateLinks, labels = {}, homeHref = "/" }) {
  const inRegion = current === generalRegion || states.includes(current);
  const [open, setOpen] = useState(inRegion);
  return (
    <nav className="navbar" aria-label="Sections">
      <div className="container nav">
        <a href={homeHref} aria-current={!current ? "page" : undefined}>{labels.home || "Home"}</a>
        <button type="button" className={`nav-drop${inRegion ? " active" : ""}`} aria-expanded={open} aria-controls="states-menu" onClick={() => setOpen(!open)}>
          {labels.region || generalRegion} <span aria-hidden="true">{open ? "▴" : "▾"}</span>
        </button>
        {items.map(([label, href, text]) => (
          <a key={href} href={href} aria-current={current === label ? "page" : undefined}>{text || label}</a>
        ))}
      </div>
      {open && (
        <div id="states-menu" className="subnav">
          <div className="container nav">
            {stateLinks.map(([label, href, text]) => (
              <a key={href} href={href} aria-current={current === label ? "page" : undefined}>
                {label === generalRegion ? labels.all || `All ${generalRegion}` : text || label}
              </a>
            ))}
          </div>
        </div>
      )}
    </nav>
  );
}

// Checks every minute for newly published stories and offers a button to show them.
export function LiveUpdates({ since }) {
  const [hasNew, setHasNew] = useState(false);
  useEffect(() => {
    if (!since) return;
    const check = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch("/api/latest", { cache: "no-store" });
        const { latest } = await res.json();
        if (latest && new Date(latest) > new Date(since)) setHasNew(true);
      } catch {}
    };
    const timer = setInterval(check, 180000); // every 3 minutes (was 1): fewer server calls, "New stories" still shows
    return () => clearInterval(timer);
  }, [since]);
  if (!hasNew) return null;
  return (
    <button className="new-stories" type="button" onClick={() => window.location.reload()}>
      ↑ New stories — tap to see
    </button>
  );
}

// Counts visitors with Vercel Web Analytics (no cookies). Your own approval pages are not counted.

export function SiteAnalytics() {
  return <Analytics beforeSend={(event) => (new URL(event.url).pathname.startsWith("/admin") ? null : event)} />;
}

// Language menu (English, বাংলা, हिन्दी, অসমীয়া, नेपाली). Sends the reader back to the same page after switching.
export function LangSwitch({ current, label = "Language" }) {
  return (
    <label className="lang-switch">
      <span className="sr-only">{label}</span>
      <span aria-hidden="true">🌐</span>
      <select
        value={current}
        onChange={(e) => {
          window.location.href = `/lang/${e.target.value}?back=${encodeURIComponent(window.location.pathname + window.location.search)}`;
        }}
      >
        {LANGUAGES.map((l) => (
          <option key={l.code} value={l.code} lang={l.html || l.code}>{l.name}</option>
        ))}
      </select>
    </label>
  );
}

// Counts one read per story per visit (kept only in this browser tab, no cookies).
export function ViewCounter({ id }) {
  useEffect(() => {
    try {
      const key = `viewed-${id}`;
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {}
    fetch("/api/view", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }), keepalive: true }).catch(() => {});
  }, [id]);
  return null;
}

// The front-page poll. Remembers in this browser that you voted, then shows the results.
export function PollBox({ poll, initialCounts, labels }) {
  const key = `poll-${poll.id}`;
  const [mine, setMine] = useState(null);
  const [counts, setCounts] = useState(initialCounts);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(key);
      if (saved !== null) setMine(Number(saved));
    } catch {}
  }, [key]);

  const vote = async (choice) => {
    setBusy(true);
    setFailed(false);
    try {
      let reader = localStorage.getItem("reader-code");
      if (!reader) localStorage.setItem("reader-code", (reader = crypto.randomUUID()));
      const res = await fetch("/api/poll", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: poll.id, choice, reader }) });
      if (!res.ok) throw new Error();
      const data = await res.json();
      setCounts(data.counts);
      localStorage.setItem(key, String(choice));
      setMine(choice);
    } catch {
      setFailed(true);
    }
    setBusy(false);
  };

  const total = counts.reduce((a, b) => a + b, 0);
  return (
    <section className="poll" aria-label={labels.title}>
      <p className="poll-label">📊 {labels.title}</p>
      <h2 className="poll-question">{poll.question}</h2>
      {mine === null ? (
        <div className="poll-options">
          {poll.options.map((o, i) => (
            <button key={i} type="button" disabled={busy} onClick={() => vote(i)}>{o}</button>
          ))}
        </div>
      ) : (
        <ul className="poll-bars">
          {poll.options.map((o, i) => {
            const pct = total ? Math.round((counts[i] / total) * 100) : 0;
            return (
              <li key={i} className={i === mine ? "mine" : undefined}>
                <span className="poll-bar" style={{ width: `${pct}%` }} />
                <span className="poll-text">{o}{i === mine && " ✓"}</span>
                <b>{pct}%</b>
              </li>
            );
          })}
        </ul>
      )}
      {failed && <p className="poll-note">{labels.failed}</p>}
      <p className="poll-note">{mine === null ? labels.note : `${total} ${labels.votes} · ${labels.note}`}</p>
    </section>
  );
}

// "🔔 Alerts" button: asks the browser for permission and signs this phone up for breaking-news alerts.
const toKey = (base64) => {
  const raw = atob((base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

export function AlertsButton({ publicKey, lang, labels }) {
  const [state, setState] = useState("hidden"); // hidden | off | on | busy | blocked | iphone
  useEffect(() => {
    if (!publicKey) return;
    const iphone = /iPhone|iPad/.test(navigator.userAgent) && !window.matchMedia("(display-mode: standalone)").matches;
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return setState(iphone ? "iphone" : "hidden");
    if (Notification.permission === "denied") return setState("blocked");
    navigator.serviceWorker.register("/sw.js").then(async (reg) => setState((await reg.pushManager.getSubscription()) ? "on" : "off")).catch(() => {});
  }, [publicKey]);

  const toggle = async () => {
    if (state === "iphone") return alert(labels.iphone);
    if (state === "blocked") return alert(labels.blocked);
    setState("busy");
    try {
      const reg = await navigator.serviceWorker.ready;
      const current = await reg.pushManager.getSubscription();
      if (current) {
        await fetch("/api/push", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: current.endpoint }) });
        await current.unsubscribe();
        return setState("off");
      }
      if ((await Notification.requestPermission()) !== "granted") return setState("blocked");
      const subscription = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(publicKey) });
      const res = await fetch("/api/push", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ subscription, lang }) });
      if (!res.ok) throw new Error();
      setState("on");
    } catch {
      setState("off");
      alert(labels.failed);
    }
  };

  if (state === "hidden") return null;
  return (
    <button type="button" className={`alerts-btn${state === "on" ? " on" : ""}`} onClick={toggle} disabled={state === "busy"} title={state === "on" ? labels.stop : labels.start}>
      {state === "on" ? `🔔 ${labels.on}` : `🔕 ${labels.start}`}
    </button>
  );
}

// "Get the daily email" box: sends the address; the reader then confirms from their inbox.
export function NewsletterSignup({ lang = "en" }) {
  const bn = lang === "bn";
  const [state, setState] = useState("idle"); // idle | busy | sent | already | bad | failed
  const submit = async (e) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setState("busy");
    try {
      const res = await fetch("/api/newsletter", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: form.get("email"), website: form.get("website"), lang }),
      });
      const data = await res.json().catch(() => ({}));
      setState(res.ok ? (data.already ? "already" : "sent") : res.status === 400 ? "bad" : "failed");
    } catch {
      setState("failed");
    }
  };
  const messages = bn
    ? { sent: "✓ প্রায় হয়ে গেছে! আপনার ইনবক্সে আমাদের ইমেলের লিংকে চাপুন।", already: "✓ আপনি ইতিমধ্যে সাইন আপ করেছেন।", bad: "সঠিক ইমেল ঠিকানা লিখুন।", failed: "কিছু ভুল হয়েছে। আবার চেষ্টা করুন।" }
    : { sent: "✓ Almost done! Check your inbox and tap the link in our email.", already: "✓ You are already signed up.", bad: "Please type a correct email address.", failed: "Something went wrong. Please try again." };
  if (state === "sent" || state === "already") return <p className="nl-done">{messages[state]}</p>;
  return (
    <form className="nl-form" onSubmit={submit}>
      <strong>{bn ? "প্রতিদিনের সেরা ৫টি খবর, আপনার ইমেলে" : "Top 5 stories every day, in your inbox"}</strong>
      <div className="nl-row">
        <input name="email" type="email" required aria-label="Email address" placeholder={bn ? "আপনার ইমেল" : "Your email"} autoComplete="email" />
        <input name="website" tabIndex={-1} autoComplete="off" className="nl-trap" aria-hidden="true" />
        <button type="submit" disabled={state === "busy"}>{bn ? "সাইন আপ" : "Sign up"}</button>
      </div>
      {messages[state] && <span className="nl-error">{messages[state]}</span>}
      <span className="nl-small">{bn ? "বিনামূল্যে। যেকোনো সময় বন্ধ করা যায়।" : "Free. Unsubscribe any time."}</span>
    </form>
  );
}

// Buttons that open the listen player, the question box or the language list. They sit in the bar at the bottom of
// phones and in the top bar on computers, so nothing has to float over the news.
export function ToolButton({ event, className, children }) {
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new Event(event))}>
      {children}
    </button>
  );
}

const BAR_ICONS = {
  home: <path d="M3 11l9-8 9 8v10h-6v-6H9v6H3z" />,
  top: <path d="M4 6h16M4 12h16M4 18h10" />,
  listen: <path d="M4 14v-2a8 8 0 0116 0v2M4 14h3v6H4zM17 14h3v6h-3z" />,
  ask: <path d="M4 5h16v11H9l-5 4z" />,
  lang: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /></>,
};
const BarIcon = ({ name }) => <svg viewBox="0 0 24 24" aria-hidden="true">{BAR_ICONS[name]}</svg>;

// Phones only: Home, Top 5, Listen, Ask and Language within reach of the thumb.
export function BottomBar({ homeHref, topHref, labels, chat }) {
  const [path, setPath] = useState("");
  useEffect(() => setPath(window.location.pathname), []);
  const here = (href) => (path === href ? "page" : undefined);
  return (
    <nav className={`bottom-bar${chat ? "" : " no-chat"}`} aria-label="Quick links">
      <a href={homeHref} aria-current={here(homeHref)}><BarIcon name="home" />{labels.home}</a>
      <a href={topHref} aria-current={here(topHref)}><BarIcon name="top" />{labels.top}</a>
      <ToolButton event="insightne:listen" className="js-listen"><BarIcon name="listen" />{labels.listen}</ToolButton>
      {chat && <ToolButton event="insightne:chat"><BarIcon name="ask" />{labels.ask}</ToolButton>}
      <ToolButton event="insightne:lang"><BarIcon name="lang" />{labels.lang}</ToolButton>
    </nav>
  );
}

// First visit: a small card at the bottom of the screen that tells readers the site is in 5 languages.
// Shown once per browser (until the reader picks a language or closes it). It never covers the whole page, and it waits
// for a page opened after the cookie choice, so a new reader never sees two boxes at once.
const WELCOME = {
  en: "Read InsightNE News in your language",
  bn: "আপনার ভাষায় ইনসাইটএনই নিউজ পড়ুন",
  hi: "इनसाइटएनई न्यूज़ अपनी भाषा में पढ़ें",
  as: "আপোনাৰ ভাষাত ইনছাইটএনই নিউজ পঢ়ক",
  ne: "इनसाइटएनई न्युज आफ्नै भाषामा पढ्नुहोस्",
};

export function LanguageWelcome({ current }) {
  const [show, setShow] = useState(false);
  const [suggested, setSuggested] = useState(null);
  useEffect(() => {
    const open = () => setShow(true);
    window.addEventListener("insightne:lang", open);
    return () => window.removeEventListener("insightne:lang", open);
  }, []);
  useEffect(() => {
    try {
      if (!localStorage.getItem("cookie-choice")) return;
      if (localStorage.getItem("lang-asked") || /(^|;\s*)lang=/.test(document.cookie)) return;
    } catch {
      return;
    }
    // Suggest the language the phone or computer is set to, if we have it.
    const codes = LANGUAGES.map((l) => l.code);
    const fromBrowser = (navigator.languages || [navigator.language]).map((l) => String(l).slice(0, 2).toLowerCase()).find((c) => codes.includes(c) && c !== "en");
    setSuggested(fromBrowser || null);
    const timer = setTimeout(() => setShow(true), 1200);
    return () => clearTimeout(timer);
  }, []);

  const remember = () => {
    try {
      localStorage.setItem("lang-asked", "1");
    } catch {}
  };
  const choose = (code) => {
    remember();
    if (code === current) return setShow(false);
    window.location.href = `/lang/${code}?back=${encodeURIComponent(window.location.pathname + window.location.search)}`;
  };
  if (!show) return null;
  const order = suggested ? [suggested, ...LANGUAGES.map((l) => l.code).filter((c) => c !== suggested)] : LANGUAGES.map((l) => l.code);

  return (
    <div className="lang-welcome" role="dialog" aria-label="Choose your language">
      <button type="button" className="lang-welcome-close" aria-label="Close" onClick={() => (remember(), setShow(false))}>✕</button>
      <p className="lang-welcome-title">🌐 {WELCOME[suggested || current] || WELCOME.en}</p>
      {(suggested || current) !== "en" && <p className="lang-welcome-sub">{WELCOME.en}</p>}
      <div className="lang-welcome-options">
        {order.map((code) => {
          const l = LANGUAGES.find((x) => x.code === code);
          return (
            <button key={code} type="button" lang={l.html || code} className={code === (suggested || current) ? "on" : undefined} onClick={() => choose(code)}>
              {l.name}
            </button>
          );
        })}
      </div>
      <p className="lang-welcome-note">You can change this any time with the 🌐 button.</p>
    </div>
  );
}

// "Listen to today's top news": the phone or computer reads the top stories aloud with its own voice (free, no audio files).
// items: [{ headline, summary, headline_en, summary_en }]; texts: { intro, outro, intro_en, outro_en, listen, pause, resume, stop, noSound }.
const VOICE_LANGS = { en: ["en-IN", "en"], bn: ["bn-IN", "bn"], hi: ["hi-IN", "hi"], as: ["as-IN", "as", "bn-IN", "bn"], ne: ["ne-NP", "ne", "hi-IN", "hi"], trpb: ["bn-IN", "bn"] };

function findVoice(code) {
  const voices = window.speechSynthesis.getVoices();
  for (const want of VOICE_LANGS[code] || VOICE_LANGS.en) {
    const voice = voices.find((v) => v.lang.replace("_", "-").toLowerCase() === want.toLowerCase()) || voices.find((v) => v.lang.toLowerCase().startsWith(`${want.toLowerCase()}-`));
    if (voice) return voice;
  }
  return null;
}

// Two sentences at most, split into short pieces (Chrome stops reading long texts after about 15 seconds).
const sentences = (text, max = 2) =>
  String(text || "")
    .split(/(?<=[.!?।])\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, max);

const saveTo = (kind, key, value) => {
  try {
    window[kind].setItem(key, value);
  } catch {}
};

export function ListenBriefing({ items, lang = "en", texts }) {
  const [supported, setSupported] = useState(false);
  const [state, setState] = useState("idle"); // idle | playing | paused
  const [current, setCurrent] = useState(-1);
  const [tip, setTip] = useState(false);
  const [mini, setMini] = useState(false);
  // Where the reader moved the tab, as a share of the free space ({ fx: 0 = left edge … 1 = right edge, fy }); null = default spot.
  const [spot, setSpot] = useState(null);
  const boxRef = useRef(null);
  const run = useRef({ token: 0, pieces: [], index: 0, voice: null, english: null, langCode: "en-IN", utter: null, heard: false });
  const drag = useRef(null);
  const justDragged = useRef(false);
  const audioRef = useRef(null); // the ElevenLabs audio, while it plays
  const tapRef = useRef(null); // what the Listen button in the bars does right now

  // The Listen buttons are shown only when this browser can read aloud and there is news to read.
  const ready = supported && items?.length > 0;
  useEffect(() => {
    if (!ready) return;
    document.documentElement.dataset.listen = "1";
    const onListen = () => tapRef.current?.();
    window.addEventListener("insightne:listen", onListen);
    return () => {
      delete document.documentElement.dataset.listen;
      window.removeEventListener("insightne:listen", onListen);
    };
  }, [ready]);

  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    setSupported(true);
    window.speechSynthesis.getVoices(); // starts loading the voice list
    try {
      const saved = JSON.parse(localStorage.getItem("listen-spot") || "null");
      if (typeof saved?.fx === "number" && typeof saved?.fy === "number") setSpot(saved);
      setMini(localStorage.getItem("listen-mini") === "1");
    } catch {}
    return () => {
      run.current.token += 1;
      window.speechSynthesis.cancel();
      if (audioRef.current) audioRef.current.pause();
      audioRef.current = null;
    };
  }, []);

  // Puts the tab where the reader left it (also after the screen turns or resizes).
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const place = () => {
      if (!spot) return void (el.style.left = el.style.top = el.style.right = "");
      el.style.left = `${Math.round(spot.fx * Math.max(0, window.innerWidth - el.offsetWidth))}px`;
      el.style.top = `${Math.round(spot.fy * Math.max(0, window.innerHeight - el.offsetHeight))}px`;
      el.style.right = "auto";
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  });

  if (!ready) return null;

  // One sentence at a time; the next starts when the last one ends (reliable on iPhone and Android).
  function speakFrom(n, token) {
    const r = run.current;
    if (token !== r.token) return;
    if (n >= r.pieces.length) return void (setState("idle"), setCurrent(-1), setTip(false));
    r.index = n;
    const piece = r.pieces[n];
    const u = new SpeechSynthesisUtterance(piece.text);
    // English words (the intro and closing line, when there is no translation of them) get the English voice.
    const voice = piece.en ? r.english : r.voice;
    u.lang = piece.en ? r.english?.lang || "en-IN" : r.langCode;
    if (voice) u.voice = voice;
    u.rate = 0.95;
    u.onstart = () => {
      r.heard = true;
      if (token === r.token) setCurrent(piece.item);
    };
    const next = () => {
      if (token === r.token) setTimeout(() => speakFrom(n + 1, token), r.pieces[n + 1]?.pause ? 450 : 60);
    };
    u.onend = next;
    u.onerror = (e) => e.error !== "interrupted" && e.error !== "canceled" && next();
    r.utter = u; // keeps it alive: Chrome can drop the "ended" signal of a forgotten sentence
    window.speechSynthesis.speak(u);
  }

  // Titli (ElevenLabs) first, English only. If the audio is unavailable or the daily limit is reached,
  // the device's own voice reads the same stories instead.
  function play(from = 0) {
    if (from === 0 && lang === "en") return playAudio();
    playDevice(from);
  }

  function playAudio() {
    const audio = new Audio("/api/listen/today");
    audioRef.current = audio;
    const fail = () => {
      if (audioRef.current !== audio) return;
      audioRef.current = null;
      playDevice(0);
    };
    audio.onended = () => {
      if (audioRef.current !== audio) return;
      audioRef.current = null;
      setState("idle");
    };
    audio.onerror = fail;
    setState("playing");
    audio.play().catch(fail);
  }

  function playDevice(from = 0) {
    const synth = window.speechSynthesis;
    if (synth.speaking || synth.pending) synth.cancel();
    const r = run.current;
    if (from === 0) {
      // The reader's language if the device has a voice for it; otherwise English.
      const own = lang !== "en" ? findVoice(lang) : null;
      const local = lang === "en" || Boolean(own);
      r.english = findVoice("en");
      r.voice = own || r.english;
      r.langCode = r.voice?.lang || (local ? VOICE_LANGS[lang]?.[0] : "en-IN") || "en-IN";
      const spoken = (text, english) => ({ text: local ? text : english, item: -1, en: Boolean(own) && (!local || text === english) });
      r.pieces = [{ ...spoken(texts.intro, texts.intro_en) }];
      items.forEach((s, i) => {
        r.pieces.push({ text: local ? s.headline : s.headline_en, item: i, pause: true });
        for (const line of sentences(local ? s.summary : s.summary_en)) r.pieces.push({ text: line, item: i });
      });
      r.pieces.push({ ...spoken(texts.outro, texts.outro_en), pause: true });
    }
    r.token += 1;
    r.heard = false;
    const token = r.token;
    setState("playing");
    setTip(true);
    speakFrom(from, token); // the first sentence must start inside the tap, or iPhones stay silent
    // The "no sound?" tip goes away once the voice has started.
    setTimeout(() => run.current.token === token && run.current.heard && setTip(false), 6000);
  }

  function halt() {
    run.current.token += 1;
    window.speechSynthesis.cancel();
  }
  function stop() {
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
      audioRef.current = null;
    }
    halt();
    setState("idle");
    setCurrent(-1);
    setTip(false);
  }
  const onTap = () => {
    const audio = audioRef.current;
    if (audio) {
      if (audio.paused) (audio.play().catch(() => {}), setState("playing"));
      else (audio.pause(), setState("paused"));
      return;
    }
    if (state === "idle") play();
    else if (state === "playing") (halt(), setState("paused")); // pausing restarts the sentence later (phones' own pause is unreliable)
    else play(run.current.index);
  };
  const shrink = (value) => (setMini(value), saveTo("localStorage", "listen-mini", value ? "1" : "0"));
  tapRef.current = onTap;
  // A tap that ends a drag is not a press.
  const tapped = (fn) => () => !justDragged.current && fn();

  // Dragging: move the finger more than a few pixels to move the tab; let go near a side and it sticks to that edge.
  const onPointerDown = (e) => {
    if (e.button > 0) return;
    const r = boxRef.current.getBoundingClientRect();
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, left: r.left, top: r.top, moved: false, last: null };
  };
  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved) {
      if (Math.hypot(dx, dy) < 8) return;
      d.moved = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      e.currentTarget.classList.add("is-dragging");
    }
    const el = boxRef.current;
    const maxX = Math.max(0, window.innerWidth - el.offsetWidth);
    const maxY = Math.max(0, window.innerHeight - el.offsetHeight);
    const left = Math.min(maxX, Math.max(0, d.left + dx));
    const top = Math.min(maxY, Math.max(0, d.top + dy));
    Object.assign(el.style, { left: `${left}px`, top: `${top}px`, right: "auto" });
    d.last = { left, top, maxX, maxY };
  };
  const onPointerUp = (e) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moved) return;
    e.currentTarget.classList.remove("is-dragging");
    justDragged.current = true;
    setTimeout(() => (justDragged.current = false), 50);
    if (!d.last) return;
    let { left, top, maxX, maxY } = d.last;
    if (left < 28) left = 0;
    if (maxX - left < 28) left = maxX;
    const next = { fx: maxX ? left / maxX : 1, fy: maxY ? top / maxY : 0.6 };
    setSpot(next);
    saveTo("localStorage", "listen-spot", JSON.stringify(next));
  };

  if (state === "idle") return null; // the player appears only while it is reading or paused
  const side = !spot || spot.fx >= 0.999 ? "right" : spot.fx <= 0.001 ? "left" : "free";
  const label = state === "idle" ? texts.listen : state === "playing" ? texts.pause : texts.resume;
  const icon = <span className="listen-float-icon" aria-hidden="true">{state === "playing" ? "❚❚" : "▶"}</span>;

  return (
    <div
      ref={boxRef}
      className={`listen-float side-${side}${mini ? " is-mini" : ""}${state !== "idle" ? " is-on" : ""}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {mini ? (
        <button type="button" className="listen-float-mini" onClick={tapped(() => shrink(false))} aria-label={texts.listen} title={texts.listen}>
          {icon}
        </button>
      ) : (
        <>
          <div className="listen-float-tools">
            {state !== "idle" && (
              <button type="button" onClick={tapped(stop)} aria-label={texts.stop} title={texts.stop}>■</button>
            )}
            <button type="button" onClick={tapped(() => shrink(true))} aria-label="Make smaller" title="Make smaller">–</button>
          </div>
          <button type="button" className="listen-float-tab" onClick={tapped(onTap)} aria-label={label}>
            {icon}
            <span className="listen-float-text">{state === "idle" || current < 0 ? label : `${current + 1}/${items.length} · ${label}`}</span>
          </button>
          {tip && <p className="listen-float-tip">🔊 {texts.noSound}</p>}
        </>
      )}
      <p className="sr-only" aria-live="polite">{current >= 0 ? `${current + 1}/${items.length}: ${items[current].headline}` : ""}</p>
    </div>
  );
}

// A simple cookie notice. It remembers the reader's choice in the browser so it shows only once.
// It does not block anything: the site uses only essential cookies today. When ads are switched on,
// the reader's "Decline" choice is what ad code should check before loading non-essential cookies.
const COOKIE_TEXT = {
  en: { msg: "We use cookies to run this site. You can decline non-essential ones.", ok: "Accept", no: "Decline", more: "Privacy policy" },
  bn: { msg: "এই সাইট চালাতে আমরা কুকি ব্যবহার করি। আপনি অ-আবশ্যকীয় কুকি প্রত্যাখ্যান করতে পারেন।", ok: "গ্রহণ করুন", no: "প্রত্যাখ্যান", more: "গোপনীয়তা নীতি" },
  hi: { msg: "यह साइट चलाने के लिए हम कुकीज़ का उपयोग करते हैं। आप गैर-आवश्यक कुकीज़ अस्वीकार कर सकते हैं।", ok: "स्वीकार करें", no: "अस्वीकार करें", more: "गोपनीयता नीति" },
  as: { msg: "এই ছাইট চলাবলৈ আমি কুকি ব্যৱহাৰ কৰোঁ। আপুনি অ-আৱশ্যকীয় কুকি প্ৰত্যাখ্যান কৰিব পাৰে।", ok: "গ্ৰহণ", no: "প্ৰত্যাখ্যান", more: "গোপনীয়তা নীতি" },
  ne: { msg: "यो साइट चलाउन हामी कुकिज प्रयोग गर्छौं। तपाईं गैर-आवश्यक कुकिज अस्वीकार गर्न सक्नुहुन्छ।", ok: "स्वीकार", no: "अस्वीकार", more: "गोपनीयता नीति" },
};

export function CookieNotice({ current = "en" }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    try {
      if (!localStorage.getItem("cookie-choice")) setShow(true);
    } catch {}
  }, []);
  const decide = (choice) => {
    try {
      localStorage.setItem("cookie-choice", choice);
    } catch {}
    setShow(false);
  };
  if (!show) return null;
  const t = COOKIE_TEXT[current] || COOKIE_TEXT.en;
  return (
    <div className="cookie-notice" role="dialog" aria-label="Cookie notice">
      <p className="cookie-notice-text">
        {t.msg} <a href="/privacy">{t.more}</a>
      </p>
      <div className="cookie-notice-actions">
        <button type="button" className="cookie-decline" onClick={() => decide("declined")}>{t.no}</button>
        <button type="button" className="cookie-accept" onClick={() => decide("accepted")}>{t.ok}</button>
      </div>
    </div>
  );
}

// "Ask InsightNE": the Ask button in the bars opens a small panel where readers ask questions;
// answers come from /api/chat and use only stories published on this website. Nothing is stored: the
// conversation disappears when the page is closed.
export function ReaderChat({ lang = "en", labels = {} }) {
  const t = {
    button: "Ask InsightNE",
    title: "Ask InsightNE",
    intro: "Ask about news we have published, or how to contact us, send a tip or report a mistake. Answers are written by AI from our stories and can be wrong: check the linked story.",
    placeholder: "Type your question",
    send: "Send",
    close: "Close chat",
    thinking: "Looking through our stories…",
    sources: "Read the stories:",
    ...labels,
  };
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef(null);
  const inputRef = useRef(null);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener("insightne:chat", show);
    return () => window.removeEventListener("insightne:chat", show);
  }, []);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, busy]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  async function ask(e) {
    e.preventDefault();
    const question = text.trim();
    if (!question || busy) return;
    const history = messages.filter((m) => !m.error).map((m) => ({ role: m.role, text: m.text }));
    setMessages((m) => [...m, { role: "user", text: question }]);
    setText("");
    setBusy(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, history, lang }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.answer) throw new Error(data.error || "Sorry, the chat could not answer just now.");
      setMessages((m) => [...m, { role: "assistant", text: data.answer, stories: data.stories || [] }]);
    } catch (err) {
      setMessages((m) => [...m, { role: "assistant", text: err.message, error: true }]);
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;
  return (
    <section className="chat-panel" role="dialog" aria-label={t.title}>
      <header className="chat-head">
        <strong>{t.title}</strong>
        <button type="button" onClick={() => setOpen(false)} aria-label={t.close}>✕</button>
      </header>
      <div className="chat-log" aria-live="polite">
        <p className="chat-intro">{t.intro}</p>
        {messages.map((m, i) => (
          <div key={i} className={`chat-msg ${m.role}${m.error ? " error" : ""}`}>
            <p>{m.text}</p>
            {m.stories?.length > 0 && (
              <div className="chat-sources">
                <span>{t.sources}</span>
                <ul>
                  {m.stories.map((s) => (
                    <li key={s.url}><a href={s.url}>{s.headline}</a></li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ))}
        {busy && <div className="chat-msg assistant thinking">{t.thinking}</div>}
        <div ref={endRef} />
      </div>
      <form className="chat-form" onSubmit={ask}>
        <label className="sr-only" htmlFor="chat-q">{t.placeholder}</label>
        <input id="chat-q" ref={inputRef} value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder={t.placeholder} autoComplete="off" />
        <button type="submit" disabled={busy || !text.trim()}>{t.send}</button>
      </form>
    </section>
  );
}
