// A test we did not write: HaluEval, made by researchers at Renmin University (MIT licence).
// Each row has a text, a question, a right answer and a believable wrong one. Stable gets the
// text as the company's document and has to tell the two answers apart.
//   Paper: https://arxiv.org/abs/2305.11747   Data: https://github.com/RUCAIBox/HaluEval
//
// Run: npm run accuracy:independent            (continues an unfinished run)
//      npm run accuracy:independent -- --new   (starts again)
//
// The rows are spread evenly over all 10,000, so nobody can pick the easy ones, and a question
// is never asked again because of its verdict. Only row numbers and verdicts are saved here.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const ROWS = Number(process.env.ROWS || 20);
const TOTAL = 10_000;
const here = (p) => new URL(p, import.meta.url);
for (const line of readFileSync(here("../.env.local"), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*["']?(.*?)["']?\s*$/);
  if (m && m[2]) process.env[m[1]] ??= m[2];
}
const { runCheck } = await import("../lib/engine.js");

const out = here("independent-results.json");
const results = !process.argv.includes("--new") && existsSync(out) ? JSON.parse(readFileSync(out, "utf8")).results : [];
const done = new Set(results.map((r) => `${r.row} ${r.right}`));
const save = () => {
  results.sort((a, b) => a.row - b.row || Number(b.right) - Number(a.right));
  writeFileSync(out, `${JSON.stringify({ date: new Date().toISOString(), rows: ROWS, results }, null, 1)}\n`);
};

const rows = Array.from({ length: ROWS }, (_, i) => Math.floor((i * TOTAL) / ROWS));
const jobs = rows.flatMap((row) => [true, false].map((right) => ({ row, right }))).filter((j) => !done.has(`${j.row} ${j.right}`));
const read = new Map();
const rowOf = (row) => {
  if (!read.has(row)) read.set(row, fetch(`https://datasets-server.huggingface.co/rows?dataset=pminervini%2FHaluEval&config=qa&split=data&offset=${row}&length=1`, { signal: AbortSignal.timeout(20_000) })
    .then(async (r) => { if (!r.ok) throw new Error(`data ${r.status}`); return (await r.json()).rows[0].row; }));
  return read.get(row);
};

console.error = () => {};
await Promise.all(jobs.map(async ({ row, right }, i) => {
  await new Promise((r) => setTimeout(r, i * 3200)); // the free models limit requests per minute
  try {
    const d = await rowOf(row);
    const r = await runCheck({ prompt: d.question, answer: right ? d.right_answer : d.hallucinated_answer, documents: [{ title: "Document", text: d.knowledge }], requireVerdict: true, onWrong: "block" });
    const verdict = r.failure === "Pass" ? "passed" : r.failure === "Unverified" ? "warning" : "blocked";
    results.push({ row, right, verdict, evidence: r.evidence, seconds: r.totalMs / 1000, judge: r.evalModel });
    console.log(`${row} ${right ? "right" : "wrong"} -> ${verdict}`);
    save();
  } catch (e) {
    console.log(`${row} ${right ? "right" : "wrong"} skipped (${e.code || e.message})`);
  }
}));

const count = (right, verdict) => results.filter((r) => r.right === right && r.verdict === verdict).length;
console.log(`\nJudged ${results.length} of ${ROWS * 2}`);
for (const right of [false, true]) console.log(`${right ? "Right" : "Wrong"} answers: ${count(right, "passed")} passed, ${count(right, "warning")} warning, ${count(right, "blocked")} blocked`);
