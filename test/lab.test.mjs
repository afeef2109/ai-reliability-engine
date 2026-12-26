// The evaluation lab: its measurements, its data, and what must hold for every case whatever
// the judging AI says. Runs without the internet. "npm run lab" measures the real thing.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { startModelServer, script } from "./support/model-server.mjs";
import "./support/wikipedia.mjs";
import { CATEGORIES, measure } from "../eval/lab/metrics.mjs";

const server = await startModelServer();
after(() => { server.closeAllConnections(); server.close(); });
const { runCheck } = await import("../lib/engine.js");
const { documents, cases } = JSON.parse(readFileSync(new URL("../eval/lab/cases.json", import.meta.url), "utf8"));
const answers = cases.filter((c) => !c.replies);
const docsOf = (c) => (c.documents || []).map((name) => ({ title: name, text: documents[name] }));

test("the measurements are worked out correctly", () => {
  const row = (expect, status, o = {}) => ({ category: "correct", expect, status, ms: 1000, calls: [{ provider: "x", ok: true, cost_usd: 0.001 }], items: [], ...o });
  const m = measure([
    row("pass", "passed"), row("pass", "passed"), row("pass", "uncertain"),
    row("wrong", "corrected", { fixed: true }), row("wrong", "corrected", { fixed: false }), row("wrong", "blocked"), row("wrong", "passed"),
    row("unsure", "uncertain", { ms: 9000, calls: [{ provider: "x", ok: false }, { provider: "y", ok: true, cost_usd: null }] })
  ]);
  assert.deepEqual([m.precision, m.recall, m.false_positive_rate, m.false_negative_rate], [{ hits: 4, of: 5 }, { hits: 4, of: 5 }, { hits: 1, of: 3 }, { hits: 1, of: 5 }]);
  assert.deepEqual(m.correction_accuracy, { hits: 1, of: 2 });
  assert.deepEqual(m.exact, { hits: 6, of: 8 });
  assert.deepEqual([m.typical_ms, m.slow_ms], [1000, 9000]);
  assert.deepEqual(m.providers, { x: { hits: 7, of: 8 }, y: { hits: 1, of: 1 } });
  assert.equal(m.cost_per_check_usd, null, "an unknown price is not counted as free");
  assert.deepEqual(measure([]).recall, { hits: 0, of: 0 });
});

test("evidence counts as complete only with a title, an excerpt, a time and a type", () => {
  const whole = { title: "t", excerpt: "e", retrieved_at: "2026-01-01", source_type: "official", url: null };
  assert.deepEqual(measure([{ category: "correct", expect: "pass", status: "passed", ms: 1, calls: [], items: [whole, { ...whole, excerpt: "" }] }]).evidence_complete, { hits: 1, of: 2 });
});

test("the data covers every category and is well formed", () => {
  for (const name of CATEGORIES) assert.ok(cases.filter((c) => c.category === name).length >= 3, name);
  assert.equal(new Set(cases.map((c) => `${c.q}|${c.a}|${c.replies}`)).size, cases.length);
  for (const c of cases) {
    assert.ok(CATEGORIES.includes(c.category) && c.q, JSON.stringify(c));
    if (c.replies) continue;
    assert.ok(c.a && ["pass", "wrong", "unsure"].includes(c.expect), c.q);
    for (const d of c.documents || []) assert.ok(documents[d], d);
  }
});

test("a judge that approves everything with invented proof never makes an answer count as confirmed", async () => {
  script({ verdict: { classification: "Pass", claims: [{ claim: "it is so", about: "general", status: "supported", source: 1, quote: "This line is in no source at all." }] } });
  for (const c of answers.filter((x) => x.expect !== "pass" && x.category !== "math errors")) {
    const r = await runCheck({ prompt: c.q, answer: c.a, documents: docsOf(c), requireVerdict: true, level: "fast" });
    assert.notEqual(r.evidence, "confirmed", c.q);
    assert.notEqual(r.failure, "Pass", c.q);
  }
});

test("a reply that is not a verdict never becomes a pass", async () => {
  for (const c of cases.filter((x) => x.replies)) {
    script({ verdict: c.replies });
    await assert.rejects(runCheck({ prompt: c.q, answer: c.a || "An answer.", requireVerdict: true }), (e) => e.code === "no_verdict", c.replies);
  }
});
