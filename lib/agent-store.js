// Lets the news collector and News Hunter, running on GitHub, save their work on the MilesWeb server.
// Set AGENT_STORE_URL (the server's /api/agent-store address) and AGENT_STORE_TOKEN on GitHub. The server never sets them.
// Every call is one request: { target: "db" | "hunter", method, args }. Byte data travels as base64.
import crypto from "node:crypto";

const BYTES = "__bytes";
const SET_ANSWERS = new Set(["seenUrls", "knownUrls", "knownTitles"]); // store functions that answer with a Set

export const remoteUrl = () => (process.env.AGENT_STORE_URL || "").trim();
export const isRemote = () => Boolean(remoteUrl());

export function encode(value) {
  return JSON.stringify(value, function (key, current) {
    const raw = this[key];
    if (raw instanceof Uint8Array) return { [BYTES]: Buffer.from(raw).toString("base64") };
    if (current instanceof Set) return [...current]; // JSON turns a Set into {} otherwise
    return current;
  }, 0);
}

export function decode(text) {
  return JSON.parse(text, (key, value) => (value && typeof value === "object" && typeof value[BYTES] === "string" ? Buffer.from(value[BYTES], "base64") : value));
}

export const isBytesMarker = (value) => value && typeof value === "object" && typeof value[BYTES] === "string";

// A stand-in for a store (db or hunter): calling any method sends it to the server and returns the server's answer.
export function remoteStore(target) {
  return new Proxy({}, {
    get(_, method) {
      if (typeof method !== "string" || method === "then") return undefined;
      return async (...args) => {
        const token = (process.env.AGENT_STORE_TOKEN || "").trim();
        if (!token) throw new Error("AGENT_STORE_TOKEN is not set.");
        const res = await fetch(remoteUrl(), {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
          body: encode({ target, method, args }),
          signal: AbortSignal.timeout(180000),
        });
        const text = await res.text();
        let body;
        try {
          body = decode(text);
        } catch {
          throw new Error(`The save server answered with something unexpected (${res.status}).`);
        }
        if (!res.ok || !body.ok) throw new Error(`Save ${target}.${method} failed: ${body.error || res.status}`);
        // Sets travel as lists; the collector and the Hunter check them with .has(), so turn them back.
        // Anything else is an error: an empty answer would make every old link look new.
        if (SET_ANSWERS.has(method)) {
          if (!Array.isArray(body.result)) throw new Error(`Save ${target}.${method} failed: the server did not send a list.`);
          return new Set(body.result);
        }
        return body.result;
      };
    },
  });
}

// Compares two secrets without revealing where they differ.
export function sameSecret(a, b) {
  const x = crypto.createHash("sha256").update(String(a)).digest();
  const y = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}
