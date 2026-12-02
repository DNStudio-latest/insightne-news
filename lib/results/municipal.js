// Reads the Tripura civic polls (urban local bodies) from the State Election Commission portal: every ward of every
// municipality, with its candidates, votes and whether the result is declared. The file is turned into the standard
// form (lib/results/model.js) so the same panel, checks and social posts apply.
import { normaliseResults } from "./model.js";

// Returns the file's districts, each municipality's wards given the candidate list the standard reader expects.
export function municipalToResults(json) {
  const districts = json?.data?.districts;
  if (!Array.isArray(districts)) throw new Error("The municipal results file has no districts.");
  return districts.map((d) => ({
    ...d,
    municipalities: (d.municipalities || []).map((m) => ({
      ...m,
      wards: (m.wards || []).map((w) => ({
        constituency_code: w.constituency_id,
        constituency_no_name: w.ward_name || w.ward_no,
        is_declared: w.is_declared,
        is_verified: w.is_verified,
        candidate_data: w.candidates || [],
      })),
    })),
  }));
}

export function snapshotFromMunicipal(json, { slug, updatedLabel = "", now = new Date().toISOString() } = {}) {
  return normaliseResults(municipalToResults(json), null, { slug, updatedLabel, now });
}
