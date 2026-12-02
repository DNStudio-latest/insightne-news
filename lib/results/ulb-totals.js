// Reads the public totals of the Tripura civic (urban local body) polls from the State Election Commission portal:
// how many seats are in all, how many are declared and how many are in final counting. The portal's public page does
// not publish seat-by-seat results, so the panel shows the totals only.
const UA = "Mozilla/5.0 (compatible; InsightNE-Results/1.0; +https://www.insightnenews.in)";

export async function fetchUlbTotals(source, { fetchFn = fetch, timeoutMs = 40000 } = {}) {
  if (!source.base || !source.api) throw new Error("The results source is not set up (address missing).");
  const res = await fetchFn(`${source.base.replace(/\/$/, "")}${source.api}`, {
    headers: { "User-Agent": UA, Accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`The results portal answered ${res.status}.`);
  const json = await res.json();
  const rows = Array.isArray(json?.data) ? json.data : [];
  const row = rows.find((r) => r.constituencyType === (source.constituencyType || "ULB")) || rows[0];
  if (!json?.success || !row) throw new Error("The results portal has no totals yet.");
  return { seats: Number(row.consti) || 0, declared: Number(row.isDeclared) || 0, counting: Number(row.finalCounting) || 0 };
}

// The same shape the panel reads for seat results, with one unit holding the totals.
export function snapshotFromUlbTotals(t, { slug, now = new Date().toISOString() } = {}) {
  const unit = { id: "ulb-all", name: "Urban local bodies", path: "Tripura", total: t.seats, declared: Math.min(t.declared, t.seats), seats: [] };
  return { slug, source: { updatedLabel: `${t.counting} in final counting`, fetchedAt: now }, parties: [], units: [unit], totals: { seats: t.seats, declared: unit.declared, verified: 0 } };
}
