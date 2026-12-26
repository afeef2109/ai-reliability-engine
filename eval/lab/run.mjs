// The evaluation lab: runs the cases through the real engine and AI services, and measures it.
//   npm run lab                          12 cases, spread over the categories
//   npm run lab -- --all                 every case
//   npm run lab -- --category=outdated   one category
//   npm run lab -- --level=deep          fast, standard (the default) or deep
// Uses 1 to 3 AI requests for each case, from the same daily allowance as everything else.
// Needs at least one AI key in .env.local. For our own use: never quote the numbers in
// marketing without the date, the number of cases and the models.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { CATEGORIES, measure } from "./metrics.mjs";

const here = (p) => new URL(p, import.meta.url);
if (existsSync(here("../../.env.local"))) {
  for (const line of readFileSync(here("../../.env.local"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*["']?(.*?)["']?\s*$/);
    if (m && m[2]) process.env[m[1]] ??= m[2];
  }
}
const { runCheck } = await import("../../lib/engine.js");
const { toReply } = await import("../../lib/result.js");
const { verdictOf } = await import("../../pages/api/v1/check/index.js");

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")).map(([k, v = true]) => [k, v]));
const level = args.level || "standard";
const data = JSON.parse(readFileSync(here("cases.json"), "utf8"));
const usable = data.cases.filter((c) => !c.replies && (!args.category || c.category === args.category));
const turns = [0, 1, 2, 3].flatMap((n) => CATEGORIES.map((k) => usable.filter((c) => c.category === k)[n]).filter(Boolean));
const cases = args.all || args.category ? turns : turns.slice(0, 12);

const rows = [];
let missed = 0;
// Started a few seconds apart, because free AI services limit the requests in a minute.
await Promise.all(cases.map(async (c, i) => {
  await new Promise((r) => setTimeout(r, i * 3500));
  try {
    const documents = (c.documents || []).map((title) => ({ title, text: data.documents[title] }));
    const r = await runCheck({ prompt: c.q, answer: c.a, documents, level, requireVerdict: true });
    const reply = toReply({
      outputs: r.outputs, verdict: verdictOf(r), show: r.show, claims: r.claims, evidence: r.evidence, sources: r.sources, issue: r.failure,
      correction_from: r.correctionFrom, correction_checked: r.correctionChecked, details: { complete: r.complete, calls: r.calls, checked_against: r.checkedAgainst }
    });
    const fixed = c.fix && reply.status === "corrected" ? new RegExp(c.fix, "i").test(r.show) : undefined;
    rows.push({ category: c.category, q: c.q, a: c.a, expect: c.expect, status: reply.status, verified: reply.verified, issue: r.failure, show: r.show, fixed, ms: r.totalMs, calls: r.calls, items: reply.evidence_items, claims: r.claims, checked_against: r.checkedAgainst });
    console.log(`${c.expect.padEnd(6)} -> ${reply.status.padEnd(9)} ${(r.totalMs / 1000).toFixed(1).padStart(5)} s  ${c.category}: ${c.a.slice(0, 70)}`);
  } catch (e) {
    missed++;
    console.log(`not judged (${e.code || e.message}): ${c.q}`);
  }
}));

const m = measure(rows);
const share = ({ hits, of }) => (of ? `${hits} of ${of} (${Math.round((hits / of) * 100)}%)` : "nothing to measure");
const seconds = (ms) => (ms === null ? "nothing to measure" : `${(ms / 1000).toFixed(1)} s`);
const lines = [
  ["Precision: held-back answers that were bad", share(m.precision)],
  ["Recall: bad answers held back", share(m.recall)],
  ["False positive rate: good answers held back", share(m.false_positive_rate)],
  ["False negative rate: bad answers passed", share(m.false_negative_rate)],
  ["Exactly the expected result", share(m.exact)],
  ["Correction accuracy", share(m.correction_accuracy)],
  ["Checks with evidence", share(m.with_evidence)],
  ["Evidence with all its details", share(m.evidence_complete)],
  ["Typical time", seconds(m.typical_ms)], ["Slow time (95%)", seconds(m.slow_ms)],
  ...Object.entries(m.providers).map(([p, v]) => [`Requests that worked: ${p}`, share(v)]),
  ["Estimated cost of a check", m.cost_per_check_usd === null ? "not known for these models" : `$${m.cost_per_check_usd.toFixed(6)}`]
];
console.log(`\nJudged ${rows.length} of ${cases.length}, level ${level}${missed ? `. ${missed} could not be judged and are not in the numbers` : ""}`);
for (const [name, value] of lines) console.log(`${name.padEnd(46)} ${value}`);
if (!rows.length) process.exit(1);

const date = new Date().toISOString();
const models = [...new Set(rows.flatMap((r) => r.calls.filter((c) => c.ok).map((c) => `${c.provider}/${c.model}`)))];
writeFileSync(here("results.json"), `${JSON.stringify({ date, level, missed, models, measurements: m, rows }, null, 1)}\n`);
writeFileSync(here("RESULTS.md"), `# Evaluation lab: last run

${date.slice(0, 10)}, level ${level}, ${rows.length} cases judged${missed ? `, ${missed} not judged` : ""}. Models: ${models.join(", ")}.

| Measurement | Result |
| --- | --- |
${lines.map(([a, b]) => `| ${a} | ${b} |`).join("\n")}

| Category | Expected result |
| --- | --- |
${Object.entries(m.categories).map(([k, v]) => `| ${k} | ${share(v)} |`).join("\n")}

A small set that we wrote ourselves. It shows where Stable goes wrong and whether a change made
it better or worse. It does not show how accurate Stable is on anyone's real traffic.
`);
