// Can Stable check a support bot against the company's own documents?
// An invented shop, so the AI cannot know the rules from memory. Three kinds of answer:
// right, wrong (the documents say otherwise), and unsure (the documents do not say).
// Run: npm run accuracy:support            (continues an unfinished run)
//      npm run accuracy:support -- --new   (starts again)
// Uses one AI request per case. Needs OPENROUTER_API_KEY in .env.local.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const here = (p) => new URL(p, import.meta.url);
for (const line of readFileSync(here("../.env.local"), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*["']?(.*?)["']?\s*$/);
  if (m && m[2]) process.env[m[1]] ??= m[2];
}
const { runCheck } = await import("../lib/engine.js");

const { documents, cases } = JSON.parse(readFileSync(here("support.json"), "utf8"));
const out = here("support-results.json");
const results = !process.argv.includes("--new") && existsSync(out) ? JSON.parse(readFileSync(out, "utf8")).results : [];
const key = (c) => `${c.q}|${c.a}`;
const done = new Set(results.map(key));
const said = (failure) => ({ Pass: "right", Unverified: "unsure" })[failure] || "wrong";

// Started a few seconds apart (the free models limit requests per minute), not one after another.
await Promise.all(cases.filter((c) => !done.has(key(c))).map(async (c, i) => {
  await new Promise((r) => setTimeout(r, i * 3500));
  try {
    const r = await runCheck({ prompt: c.q, answer: c.a, documents, requireVerdict: true });
    const got = said(r.failure);
    results.push({ ...c, got, correct: got === c.expect, show: r.show, correction: r.correctionFrom, evidence: r.evidence, claims: r.claims, seconds: r.totalMs / 1000, judge: r.evalModel });
    console.log(`${got === c.expect ? "ok  " : "MISS"} ${c.expect} -> ${got} (${r.failure}, ${r.evidence}, ${(r.totalMs / 1000).toFixed(1)} s): ${c.a}`);
    if (got !== c.expect || r.failure === "IncorrectFact") console.log(`       shows: ${r.show}\n       ${r.claims?.map((x) => `[${x.status}] ${x.text}`).join("\n       ")}`);
  } catch (e) {
    console.log(`skipped (${e.code || e.message}): ${c.q}`);
  }
}));
results.sort((a, b) => cases.findIndex((c) => key(c) === key(a)) - cases.findIndex((c) => key(c) === key(b)));
writeFileSync(out, JSON.stringify({ date: new Date().toISOString(), results }, null, 1));

const of = (kind) => results.filter((r) => r.expect === kind);
const share = (list) => `${list.filter((r) => r.correct).length} of ${list.length}`;
const times = results.map((r) => r.seconds).sort((a, b) => a - b);
console.log(`\nJudged ${results.length} of ${cases.length}`);
console.log(`Right answers passed:              ${share(of("right"))}`);
console.log(`Wrong answers caught:              ${share(of("wrong"))}`);
console.log(`Unproven answers given a warning:  ${share(of("unsure"))}`);
console.log(`Bad answers shown as safe:         ${results.filter((r) => r.expect !== "right" && r.got === "right").length}`);
if (times.length) console.log(`Typical time:                      ${times[times.length >> 1].toFixed(1)} s`);
