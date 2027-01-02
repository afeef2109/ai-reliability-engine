// POST /api/v1/questions: questions to try on a chatbot, written from the company's own text.
import test, { after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { startModelServer, script, model, call } from "./support/model-server.mjs";
import { startSupabase, sessions } from "./support/supabase-server.mjs";
import { A } from "./support/database.mjs";
import { settled } from "../lib/background.js";

const ai = await startModelServer();
const sb = await startSupabase();
after(async () => { await settled(); ai.close(); await sb.close?.(); });
sessions.set("session-a", A);
const { default: questions } = await import("../pages/api/v1/questions.js");

const text = "Unused items can be returned within 14 days of delivery. Call +971 50 123 4567.";
const list = ["How long do I have to return it?", "Can I return it after 20 days?", "Do I pay for the return?"];
const written = (qs) => JSON.stringify({ questions: qs });
const ask = (body = {}, token = "session-a") => call(questions, { headers: { authorization: `Bearer ${token}` }, body: { text, ...body } });
const used = async () => (await sb.run("select coalesce(sum(used), 0)::int n from daily_usage where scope like '%:answer'"))[0].n;

beforeEach(async () => {
  script({ answer: written(list) });
  await settled();
  for (const t of ["daily_usage", "rate_counters", "model_calls"]) await sb.run(`delete from ${t}`);
  await sb.run("update organization_settings set free_ai = 'allow'");
});

test("questions are written from the text, and count as one check", async () => {
  const r = await ask();
  assert.deepEqual([r.code, r.body], [200, { questions: list }]);
  assert.ok(model.sent[0].includes("within 14 days"));
  assert.equal(await used(), 1);
});

test("personal data in the text never reaches the AI", async () => {
  await ask();
  assert.ok(!model.sent.join().includes("123 4567"));
});

test("repeats, empty ones and more than ten are left out", async () => {
  script({ answer: written([...list, list[0].toUpperCase(), "", 7, "x".repeat(400), ...Array.from({ length: 12 }, (_, i) => `Question ${i}?`)]) });
  const { body } = await ask();
  assert.equal(body.questions.length, 10);
  assert.equal(new Set(body.questions.map((q) => q.toLowerCase())).size, 10);
  assert.ok(body.questions.every((q) => q.length <= 300));
});

test("when the AI writes no questions it says so, and the check is given back", async () => {
  for (const answer of ["Sorry, I can't.", written([]), written("no")]) {
    script({ answer });
    const r = await ask();
    assert.deepEqual([r.code, r.body.code, await used()], [502, "no_questions", 0], answer);
  }
});

test("a busy AI is an error with the check given back", async () => {
  script({ status: 429 });
  const r = await ask();
  assert.deepEqual([r.code, r.body.code, await used()], [503, "busy", 0]);
});

test("nothing is written without a login, or from a text that is empty or too long", async () => {
  assert.equal((await ask({}, "nope")).code, 401);
  for (const t of ["", "  ", 7, null, "a".repeat(20_001)]) assert.equal((await ask({ text: t })).code, 400, String(t).slice(0, 5));
  assert.equal(model.sent.length, 0);
});

test("a workspace that keeps its text from free AI is respected", async () => {
  await sb.run("update organization_settings set free_ai = 'no_documents'");
  assert.equal((await ask()).body.code, "free_ai_not_allowed");
  assert.equal(model.sent.length, 0);
  assert.equal((await ask({ allow_free_ai: true })).code, 200);
});
