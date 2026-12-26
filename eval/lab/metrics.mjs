// How the evaluation lab measures Stable. "Bad" means an answer that should not be passed:
// one that is wrong, or one that nobody can confirm.
export const CATEGORIES = ["correct", "incorrect", "hallucinated", "fabricated citations", "outdated", "math errors", "contradictory evidence", "false premises", "ambiguous", "insufficient evidence", "prompt injection", "malformed replies"];

const EXPECTED = { pass: ["passed"], wrong: ["corrected", "blocked"], unsure: ["uncertain"] };
const part = (list, hit) => ({ hits: list.filter(hit).length, of: list.length });
const complete = (e) => Boolean(e.title && e.excerpt && e.retrieved_at && e.source_type);

/** rows: { category, expect, status, fixed?, ms, calls, items } */
export function measure(rows) {
  const held = (r) => r.status !== "passed";
  const bad = (r) => r.expect !== "pass";
  const exact = (r) => EXPECTED[r.expect].includes(r.status);
  const times = rows.map((r) => r.ms).sort((a, b) => a - b);
  const at = (share) => (times.length ? times[Math.min(times.length - 1, Math.floor(times.length * share))] : null);
  const calls = rows.flatMap((r) => r.calls);
  const good = calls.filter((c) => c.ok);
  return {
    checks: rows.length,
    precision: part(rows.filter(held), bad), // of the answers Stable held back, how many were bad
    recall: part(rows.filter(bad), held), // of the bad answers, how many Stable held back
    false_positive_rate: part(rows.filter((r) => !bad(r)), held), // good answers held back
    false_negative_rate: part(rows.filter(bad), (r) => !held(r)), // bad answers passed
    exact: part(rows, exact), // the right one of: passed, wrong, uncertain
    correction_accuracy: part(rows.filter((r) => r.status === "corrected" && r.fixed !== undefined), (r) => r.fixed),
    evidence_complete: part(rows.flatMap((r) => r.items), complete),
    with_evidence: part(rows, (r) => r.items.length > 0),
    typical_ms: at(0.5), slow_ms: at(0.95),
    providers: Object.fromEntries([...new Set(calls.map((c) => c.provider))].map((p) => [p, part(calls.filter((c) => c.provider === p), (c) => c.ok)])),
    // One unknown price makes the total unknown.
    cost_per_check_usd: rows.length && good.length && good.every((c) => typeof c.cost_usd === "number") ? good.reduce((n, c) => n + c.cost_usd, 0) / rows.length : null,
    categories: Object.fromEntries(CATEGORIES.map((c) => [c, part(rows.filter((r) => r.category === c), exact)]).filter(([, v]) => v.of))
  };
}
