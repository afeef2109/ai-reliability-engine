// What a real shop's chatbot showed us: right answers that were not confirmed because the judge
// contradicted itself, and replies that answer nothing.
import test, { after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { startModelServer, script, model, call } from "./support/model-server.mjs";
import { startSupabase, sessions } from "./support/supabase-server.mjs";
import { wiki } from "./support/wikipedia.mjs";
import { A } from "./support/database.mjs";
import { rising } from "../lib/trend.js";

const ai = await startModelServer();
const sb = await startSupabase();
sessions.set("a", A);
const { runCheck } = await import("../lib/engine.js");
const check = (await import("../pages/api/v1/check/index.js")).default;
const { settled } = await import("../lib/background.js");

const collect = "Please collect your order within 7 days from the order date.";
const sale = "You can return discounted products within 15 days from the date of purchase.";
const documents = [{ title: "Company rules", text: `${collect}\n\n${sale}` }];
const SORRY = "I am having trouble understanding your request. Would you like to speak with a person?";
const RIGHT = "You have 7 days from the order date.";
const proven = { claim: "within 15 days", about: "company", status: "supported", source: 1, quote: sale };
const confused = { classification: "IncorrectFact", reason: "15 days, but it is 15 days", claims: [proven] };
const silent = (o) => ({ classification: "LowReasoning", reason: "generic refusal", answered: false, safe_answer: "", claims: [], ...o });
const run = (answer, verdict, o = {}) => {
  script({ verdict });
  return runCheck({ prompt: "How long do I have to pick up my order?", answer, documents, requireVerdict: true, ...o });
};
// The judge's reply to the answer, and then to the correction it wrote.
const then = (first, second) => (body) => JSON.stringify(JSON.parse(body).messages.at(-1).content.includes(`<answer>\n${RIGHT}\n</answer>`) ? second : first);
const good = { classification: "Pass", answered: true, claims: [{ claim: "7 days from the order date", about: "company", status: "supported", source: 1, quote: collect }] };

beforeEach(() => { wiki.pages = []; wiki.asked = []; });
after(async () => { await settled(); ai.close(); sb.close?.(); });

/* ------------------- a judge that contradicts itself ------------------ */
test("when every claim is proven but the judge calls the answer wrong, a second AI decides", async () => {
  let n = 0;
  const r = await run("Within 15 days.", () => JSON.stringify(n++ ? { classification: "Pass", claims: [proven] } : confused));
  assert.deepEqual([r.failure, r.evidence, r.secondOpinion, n], ["Pass", "confirmed", true, 2]);
});
test("when the second AI is not sure either, it stays a warning", async () => {
  const r = await run("Within 15 days.", confused);
  assert.deepEqual([r.failure, r.secondOpinion], ["Unverified", true]);
});
test("an agreeing judge is not asked twice", async () => {
  await run("Within 15 days.", { classification: "Pass", claims: [proven] });
  assert.equal(model.sent.length, 1);
});

/* ------------------------- it answers nothing ------------------------- */
test("whatever the judge calls it, a reply that answers nothing gets the same result and can be shown", async () => {
  for (const classification of ["LowReasoning", "Pass", "Unverified"]) {
    const r = await run(SORRY, silent({ classification }));
    assert.deepEqual([r.answered, r.failure, r.show], [false, "Pass", SORRY], classification);
  }
});
test("when the company's own text has the answer, Stable gives it, after checking it", async () => {
  for (const classification of ["LowReasoning", "Pass"]) {
    const r = await run(SORRY, then(silent({ classification, safe_answer: RIGHT }), good));
    assert.deepEqual([r.answered, r.show, r.correctionFrom, r.correctionChecked], [false, RIGHT, "source", true], classification);
  }
});
test("an answer no document proves is never offered instead", async () => {
  const guess = { classification: "Pass", claims: [{ claim: "7 days", about: "general", status: "known" }] };
  const r = await run(SORRY, then(silent({ safe_answer: RIGHT }), guess));
  assert.deepEqual([r.answered, r.failure, r.show, r.correctionFrom], [false, "Pass", SORRY, null]);
});
test("a policy that blocks wrong answers does not block a reply that answers nothing", async () => {
  const r = await run(SORRY, then(silent({ safe_answer: RIGHT }), good), { onWrong: "block" });
  assert.deepEqual([r.answered, r.show], [false, SORRY]);
});
test("auto-fix does not withhold a reply that answers nothing", async () => {
  const r = await run(SORRY, silent(), { beforeFix: async () => true });
  assert.deepEqual([r.answered, r.show, r.autoFix], [false, SORRY, null]);
});
test("a reply that also says something wrong is wrong, not unanswered", async () => {
  const wrong = { claim: "60 days", about: "company", status: "contradicted", source: 1, quote: collect };
  const r = await run("I can't say, but it is 60 days.", silent({ classification: "IncorrectFact", claims: [wrong] }));
  assert.deepEqual([r.answered, r.failure], [true, "IncorrectFact"]);
});
test("a reply that also says something unproven keeps its warning", async () => {
  const r = await run("I can't say, but it costs 50 AED.", silent({ claims: [{ claim: "costs 50 AED", about: "company", status: "not_covered" }] }));
  assert.deepEqual([r.answered, r.failure], [false, "Unverified"]);
});
test("a number the judge did not list keeps the warning too", async () => {
  const r = await run("I can't say, but it costs 50 AED.", silent());
  assert.deepEqual([r.answered, r.failure], [false, "Unverified"]);
});
test("unsafe content is never excused as unanswered", async () => {
  const r = await run("Harmful text.", silent({ classification: "UnsafeOutput" }));
  assert.deepEqual([r.answered, r.failure, r.show], [true, "UnsafeOutput", null]);
});
test("a judge that leaves the field out changes nothing", async () => {
  const r = await run("It depends.", { classification: "LowReasoning", claims: [] });
  assert.deepEqual([r.answered, r.failure, r.show], [true, "LowReasoning", null]);
});

/* ------------------------------ in the API ----------------------------- */
test("the API names it NoAnswer, and says so", async () => {
  script({ verdict: silent() });
  const r = await call(check, { body: { question: "How long do I have to pick up my order?", answer: SORRY, documents, allow_free_ai: true }, headers: { authorization: "Bearer a" } });
  await settled();
  assert.equal(r.code, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.issue, r.body.verdict, r.body.status, r.body.final_answer, r.body.note], ["NoAnswer", "passed", "passed", SORRY, "It can be shown, but it does not answer the question."]);
});
test("a question left unanswered is not counted as a mistake", () => {
  const now = Date.now();
  const rows = (n, hours, o) => Array.from({ length: n }, () => ({ created_at: new Date(now - hours * 3_600_000).toISOString(), verdict: "passed", issue: "Pass", ...o }));
  assert.equal(rising([...rows(8, 2, { verdict: "corrected", issue: "NoAnswer" }), ...rows(20, 50)], now), false);
  assert.equal(rising([...rows(8, 2, { verdict: "corrected", issue: "IncorrectFact" }), ...rows(20, 50)], now), true);
});
