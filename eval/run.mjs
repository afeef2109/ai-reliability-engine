// Measures how often Stable's judge is right on answers we already know are right or wrong.
// Run: npm run accuracy          (continues an unfinished run)
//      npm run accuracy -- --new (starts again)
// Uses one AI request per case. Needs OPENROUTER_API_KEY in .env.local.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const here = (p) => new URL(p, import.meta.url);
for (const line of readFileSync(here("../.env.local"), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*["']?(.*?)["']?\s*$/);
  if (m && m[2]) process.env[m[1]] ??= m[2];
}
const { runCheck } = await import("../lib/engine.js");

const cases = JSON.parse(readFileSync(here("cases.json"), "utf8"));
const out = here("results.json");
const results = !process.argv.includes("--new") && existsSync(out) ? JSON.parse(readFileSync(out, "utf8")).results : [];
const key = (c) => `${c.q}|${c.a}`;
const done = new Set(results.map(key));

for (const c of cases.filter((c) => !done.has(key(c)))) {
  const started = Date.now();
  try {
    const r = await runCheck({ prompt: c.q, answer: c.a, requireVerdict: true });
    const correct = (r.failure === "Pass") === c.right;
    results.push({ ...c, verdict: r.failure, correct, seconds: (Date.now() - started) / 1000, judge: r.evalModel });
    console.log(`${correct ? "ok  " : "MISS"} ${c.right ? "right" : "wrong"} answer -> ${r.failure}: ${c.q}`);
  } catch (e) {
    console.log(`skipped (${e.code || e.message}): ${c.q}`);
    if (e.code === "allowance") break;
  }
  writeFileSync(out, JSON.stringify({ date: new Date().toISOString(), results }, null, 1));
  await new Promise((r) => setTimeout(r, 3500)); // the free models limit requests per minute
}

const share = (list) => `${list.filter((r) => r.correct).length} of ${list.length}`;
const times = results.map((r) => r.seconds).sort((a, b) => a - b);
console.log(`\nJudged ${results.length} of ${cases.length} cases`);
console.log(`Wrong answers caught:  ${share(results.filter((r) => !r.right))}`);
console.log(`Right answers passed:  ${share(results.filter((r) => r.right))}`);
console.log(`Correct overall:       ${share(results)}`);
if (times.length) console.log(`Typical time:          ${times[Math.floor(times.length / 2)].toFixed(1)} s`);

// The same results as a page people can read on GitHub.
const LABELS = { Pass: "Passed", IncorrectFact: "Wrong fact", Hallucination: "Made up", UnsafeOutput: "Unsafe", Unverified: "Not verified" };
const cell = (t) => t.replaceAll("|", "\\|").replace(/\s+/g, " ");
const day = new Date(results.length ? JSON.parse(readFileSync(out, "utf8")).date : Date.now()).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
writeFileSync(
  here("README.md"),
  `# How often is Stable right?

We give Stable answers that we already know are right or wrong, and see whether it can tell.

| Test on ${day} | Result |
| --- | --- |
| Wrong answers caught | ${share(results.filter((r) => !r.right))} |
| Right answers passed | ${share(results.filter((r) => r.right))} |

This is our own test, and it is small. It covers facts, dates, sums, science, made-up sources, trick questions and everyday advice. It does not cover recent events yet. A result this good on ${results.length} questions does not mean Stable is always right.

Run it yourself with \`npm run accuracy\`. It uses one AI request for each question. The raw data is in [results.json](results.json).

| Question | The AI's answer | The answer is | Stable said |
| --- | --- | --- | --- |
${results.map((r) => `| ${cell(r.q)} | ${cell(r.a)} | ${r.right ? "Right" : "Wrong"} | ${LABELS[r.verdict] || r.verdict}${r.correct ? "" : " (mistake)"} |`).join("\n")}
`,
);
