// Monitor: a warning when an app's mistakes rise, and no alerts for the answers of an audit.
import test, { after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { startModelServer, script, call } from "./support/model-server.mjs";
import { startSupabase, sessions } from "./support/supabase-server.mjs";
import "./support/wikipedia.mjs";
import { A } from "./support/database.mjs";
import { rising } from "../lib/trend.js";

const ai = await startModelServer();
const sb = await startSupabase();
sessions.set("a", A);
const load = async (p) => (await import(`../pages/api/v1/${p}.js`)).default;
const [check, workspace] = await Promise.all(["check/index", "workspace"].map(load));
const { settled } = await import("../lib/background.js");
const org = (await sb.run("select id from organizations where created_by = $1", [A]))[0].id;

const HOUR = 3_600_000;
const NOW = Date.parse("2026-12-27T12:00:00Z");
const list = (n, bad, hoursAgo) => Array.from({ length: n }, (_, i) => ({ verdict: i < bad ? (i % 2 ? "blocked" : "corrected") : "passed", created_at: new Date(NOW - hoursAgo * HOUR).toISOString() }));

test("mistakes rise when the last day is clearly worse than the week before", () => {
  assert.equal(rising([...list(10, 4, 2), ...list(20, 1, 50)], NOW), true);
});
test("a small change, too few answers or nothing to compare with is not a rise", () => {
  assert.equal(rising([...list(10, 2, 2), ...list(20, 1, 50)], NOW), false, "two mistakes can be chance");
  assert.equal(rising([...list(10, 4, 2), ...list(20, 6, 50)], NOW), false, "from 30% to 40%");
  assert.equal(rising([...list(4, 4, 2), ...list(20, 0, 50)], NOW), false, "four answers");
  assert.equal(rising(list(10, 9, 2), NOW), false, "nothing before");
  assert.equal(rising([...list(10, 4, 2), ...list(20, 0, 9 * 24)], NOW), false, "older than the week before");
});
test("answers that could not be confirmed are not mistakes", () => {
  const unsure = list(10, 0, 2).map((r) => ({ ...r, verdict: "unverified" }));
  assert.equal(rising([...unsure, ...list(20, 0, 50)], NOW), false);
});

/* ------------------------------- in the API ------------------------------ */
const WRONG = { classification: "IncorrectFact", reason: "wrong city", safe_answer: "The capital is Canberra.", claims: [{ claim: "Sydney is the capital", about: "general", status: "wrong" }] };
const api = (h, method, body) => call(h, { method, body, query: {}, headers: { authorization: "Bearer a" } });
const ask = async (application_id, n) => { const r = await api(check, "POST", { question: `What is the capital of Australia, number ${n}?`, answer: "Sydney.", application_id }); assert.equal(r.code, 200); await settled(); };
const events = async () => (await sb.run("select event, detail from notifications where event <> 'answer.incorrect' order by event")).map((r) => `${r.event}: ${r.detail}`);
const goodWeek = (app) => sb.run(
  `insert into checks (organization_id, user_id, kind, prompt, outputs, verdict, issue, source, application_id, created_at) select $1, $2, 'answer', 'q', '["a"]', 'passed', 'Pass', 'dashboard', $3, now() - interval '3 days' from generate_series(1, 10)`, [org, A, app]);

beforeEach(async () => {
  await settled();
  script({ verdict: WRONG });
  for (const t of ["checks", "notifications", "daily_usage"]) await sb.run(`delete from ${t}`);
  await sb.run("update organization_settings set alert_events = '{answer.incorrect}'");
});

test("a workspace that asked for it is told once that an app's mistakes are rising", async () => {
  const r = await api(workspace, "PATCH", { settings: { alert_events: ["mistakes.rising"] } });
  assert.equal(r.code, 200, JSON.stringify(r.body));
  await goodWeek("support-bot");
  for (let i = 0; i < 7; i++) await ask("support-bot", i);
  assert.deepEqual(await events(), ["mistakes.rising: support-bot"]);
});
test("nobody is told when they did not ask for it", async () => {
  await goodWeek("support-bot");
  for (let i = 0; i < 6; i++) await ask("support-bot", i);
  assert.deepEqual(await events(), []);
});
test("the answers of an audit set off no alerts, and are still saved", async () => {
  await ask("audit:k3f9:2:Support bot", 1);
  assert.equal((await sb.run("select 1 from notifications")).length, 0);
  assert.deepEqual((await sb.run("select application_id from checks")).map((r) => r.application_id), ["audit:k3f9:2:Support bot"]);
  await ask("support-bot", 1);
  assert.equal((await sb.run("select 1 from notifications")).length, 1);
});

after(async () => { await settled(); ai.closeAllConnections(); ai.close(); await sb.close(); });
