// The newer API: history, providers, levels, free AI services, events, and a database that
// has not had supabase/reliability.sql yet.
import test, { after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { startModelServer, script, model, call } from "./support/model-server.mjs";
import { startSupabase, sessions } from "./support/supabase-server.mjs";
import "./support/wikipedia.mjs";
import { A, B, FILES } from "./support/database.mjs";

process.env.STABLE_WEBHOOK_WAIT_MS = "1";
const ai = await startModelServer();
const sb = await startSupabase();
sessions.set("a", A);
sessions.set("b", B);
const load = async (p) => (await import(`../pages/api/v1/${p}.js`)).default;
const [check, checkId, history, providers, keys, hooks, hookId, workspace] = await Promise.all(["check/index", "check/[id]", "history", "providers", "keys/index", "webhooks/index", "webhooks/[id]", "workspace"].map(load));
const { settled } = await import("../lib/background.js");
const { transport } = await import("../lib/webhooks.js");
const { resetRouter } = await import("../lib/router.js");
const { forgetColumns } = await import("../lib/store.js");

const rows = (sql, p) => sb.run(sql, p);
const api = (h, token, method, { body, query = {}, org } = {}) => call(h, { method, body, query, headers: { authorization: `Bearer ${token}`, ...(org ? { "x-stable-workspace": org } : {}) } });
const orgA = (await rows("select id from organizations where created_by = $1", [A]))[0].id;
const makeKey = async (t = "a", name = "bot") => (await api(keys, t, "POST", { body: { name } })).body;
const set = async (settings) => { const r = await api(workspace, "a", "PATCH", { body: { settings } }); assert.equal(r.code, 200, JSON.stringify(r.body)); return r.body.settings; };
const Q = { question: "What is the capital of Australia?", answer: "Sydney." };
const WRONG = { classification: "IncorrectFact", reason: "wrong city", safe_answer: "The capital is Canberra.", claims: [{ claim: "Sydney is the capital", about: "general", status: "wrong" }] };
const UNSURE = { classification: "Pass", claims: [{ claim: "Our shop is open", about: "company", status: "not_covered" }] };
const PASS = { classification: "Pass" };
const DOC = [{ title: "Hours", text: "The shop is open every day." }];
const post = async (body = Q, t = "a") => (await api(check, t, "POST", { body })).body;
let posts = [];

beforeEach(async () => {
  await settled();
  resetRouter();
  script({ verdict: WRONG });
  posts = [];
  transport.post = async (url, body) => { posts.push(JSON.parse(body)); return 200; };
  for (const t of ["checks", "api_keys", "webhooks", "daily_usage", "rate_counters", "documents", "notifications", "model_calls", "request_logs"]) await rows(`delete from ${t}`);
  await rows("delete from organization_settings");
  await rows("insert into organization_settings (organization_id) select id from organizations");
});
const events = async () => { await settled(); return (await rows("select event from notifications order by event")).map((r) => r.event); };

/* ------------------------------ the reply ----------------------------- */
test("the reply has a plain status next to the older names", async () => {
  const cases = [[PASS, "passed"], [WRONG, "corrected"], [UNSURE, "uncertain"], [{ classification: "UnsafeOutput" }, "blocked"]];
  for (const [i, [verdict, want]] of cases.entries()) {
    script({ verdict });
    const r = await post({ ...Q, question: `Question ${i}?` });
    assert.equal(r.status, want);
  }
});

test("a wrong answer whose correction could not be confirmed is uncertain, and nothing is shown", async () => {
  script({ verdict: () => JSON.stringify(WRONG) });
  const r = await post();
  assert.deepEqual([r.status, r.decision, r.final_answer, r.corrections], ["uncertain", "do_not_show", null, []]);
  await set({ on_wrong: "block" });
  assert.equal((await post()).status, "blocked", "the company asked to block wrong answers");
});

test("a made-up answer with no confirmed replacement is blocked, also in the history", async () => {
  script({ verdict: () => JSON.stringify({ ...WRONG, classification: "Hallucination" }) });
  const r = await post();
  assert.deepEqual([r.issue, r.status, r.decision, r.final_answer], ["Hallucination", "blocked", "do_not_show", null]);
  assert.equal(r.note, "The answer looks made up, so nothing is shown.");
  const k = await makeKey();
  const count = async (status) => (await api(history, k.key, "GET", { query: { status } })).body.verifications.length;
  assert.deepEqual([await count("blocked"), await count("uncertain")], [1, 0]);
});

test("the reply says what was proven, by what, and which models were used", async () => {
  await set({ free_ai: "allow" });
  const quote = "The shop is open every day.";
  script({ verdict: { classification: "Pass", claims: [{ claim: "open every day", about: "company", status: "supported", source: 1, quote }] } });
  const r = await post({ question: "When are you open?", answer: "Every day.", documents: DOC, application_id: "shop-bot" });
  assert.deepEqual([r.verified, r.verification_level, r.application_id, r.complete], [true, "standard", "shop-bot", true]);
  assert.equal(r.latency_ms, r.time_ms);
  assert.ok(Date.parse(r.created_at));
  const [e] = r.evidence_items;
  assert.deepEqual([e.claim, e.stance, e.title, e.excerpt, e.source_type, e.confidence], ["open every day", "supports", "Hours", quote, "company_document", "high"]);
  assert.ok(Date.parse(e.retrieved_at));
  assert.deepEqual([r.model_usage[0].provider, r.model_usage[0].task], ["openrouter", "judge"]);
  assert.deepEqual(r.checked_against, { company_documents: "used", calculation: "not_used", wikipedia: "not_used", web_search: "not_configured" });
  const again = (await api(checkId, "a", "GET", { query: { id: r.id } })).body;
  for (const f of Object.keys(r).filter((k) => k !== "created_at")) assert.deepEqual(again[f], r[f], f);
});

test("a pass without proof says so", async () => {
  script({ verdict: { classification: "Pass", claims: [{ claim: "Canberra is the capital", about: "general", status: "known" }] } });
  const r = await post({ ...Q, answer: "Canberra." });
  assert.deepEqual([r.status, r.verified], ["passed", false]);
  assert.match(r.note, /no source confirms/i);
});

test("a correction says what it replaces, where it comes from and who confirmed it", async () => {
  const r = await post();
  assert.deepEqual(r.model_usage.map((c) => c.task), ["judge", "check correction"]);
  assert.deepEqual(r.corrections, [{ original: "Sydney.", corrected: "The capital is Canberra.", source: "ai", verified: true }]);
});

/* ------------------------------- levels ------------------------------- */
test("the level can be sent with a request or saved, and unknown ones are refused", async () => {
  script({ verdict: PASS });
  assert.equal((await post({ ...Q, verification_level: "FAST" })).verification_level, "fast");
  await set({ verification_level: "deep" });
  assert.equal((await post()).verification_level, "deep");
  for (const verification_level of ["best", 5, {}]) assert.equal((await api(check, "a", "POST", { body: { ...Q, verification_level } })).code, 400);
  assert.equal((await api(check, "a", "POST", { body: { question: "x", verification_level: "deep" } })).code, 400);
  for (const application_id of [5, "x".repeat(101)]) assert.equal((await api(check, "a", "POST", { body: { ...Q, application_id } })).code, 400);
});

test("a result of one level is not reused for another", async () => {
  script({ verdict: PASS });
  await post();
  assert.equal((await post()).cached, true);
  assert.equal((await post({ ...Q, verification_level: "fast" })).cached, false);
});

/* ------------------------ free AI and documents ----------------------- */
test("a company's documents go to a free AI service only when the company allowed it", async () => {
  script({ verdict: PASS });
  const body = { ...Q, documents: DOC };
  const no = await api(check, "a", "POST", { body });
  assert.deepEqual([no.code, no.body.code, model.sent.length], [403, "free_ai_not_allowed", 0]);
  assert.match(no.body.error, /under AI services/);
  assert.equal((await rows("select 1 from daily_usage")).length, 0, "nothing was counted");
  assert.equal((await api(check, "a", "POST", { body: { ...body, allow_free_ai: true } })).code, 200);
  assert.equal((await api(check, "a", "POST", { body: Q })).code, 200, "without documents nothing changes");
  await set({ free_ai: "never" });
  const same = await api(check, "a", "POST", { body: Q });
  assert.deepEqual([same.code, same.body.cached], [200, true], "a saved result needs no AI service");
  assert.equal((await api(check, "a", "POST", { body: { ...Q, question: "Something new?" } })).code, 403);
  await set({ free_ai: "allow" });
  assert.equal((await api(check, "a", "POST", { body })).code, 200);
});

/* ------------------------------- history ------------------------------ */
test("history can be paged, searched and filtered, and shows only this workspace", async () => {
  const k = await makeKey();
  await post({ ...Q, application_id: "one" }, k.key);
  script({ verdict: PASS });
  await post({ question: "100% sure, right_now?", answer: "Yes." }, k.key);
  script({ verdict: () => JSON.stringify(WRONG) });
  await post({ question: "Third?", answer: "x" }, k.key);
  await post(Q, "b");
  const get = async (query, t = k.key) => (await api(history, t, "GET", { query })).body;
  const all = await get({});
  assert.deepEqual([all.verifications.length, all.next_cursor], [3, null]);
  assert.equal(all.verifications[0].question, "Third?");
  const first = await get({ limit: "2" });
  assert.equal(first.verifications.length, 2);
  const second = await get({ limit: "2", cursor: first.next_cursor });
  assert.deepEqual([second.verifications.length, second.next_cursor], [1, null]);
  const status = async (s) => (await get({ status: s })).verifications.map((v) => v.question);
  assert.deepEqual([await status("passed"), await status("uncertain"), await status("blocked")], [["100% sure, right_now?"], ["Third?"], []]);
  assert.equal((await get({ application_id: "one" })).verifications.length, 1);
  assert.equal((await get({ q: "100% sure, right_" })).verifications.length, 1);
  assert.equal((await get({ q: "right%now" })).verifications.length, 0);
  assert.equal((await get({ from: "2020-01-01", to: "2020-02-01" })).verifications.length, 0);
  for (const query of [{ limit: "0" }, { limit: "101" }, { status: "x" }, { cursor: "x" }, { from: "yesterday" }]) assert.equal((await api(history, k.key, "GET", { query })).code, 400, JSON.stringify(query));
});

/* ------------------------------ providers ----------------------------- */
test("providers shows what is connected, how it did for this workspace, and no key", async () => {
  await post();
  await settled();
  const r = (await api(providers, "a", "GET")).body;
  const by = (id) => r.providers.find((p) => p.provider === id);
  const o = by("openrouter");
  assert.deepEqual([o.connected, o.free, o.enabled, o.requests, o.failed, o.error_rate], [true, true, true, 2, 0, 0]);
  assert.ok(o.typical_ms >= 0);
  assert.deepEqual([by("groq").connected, by("groq").needs, by("groq").requests], [false, ["GROQ_API_KEY"], 0]);
  assert.deepEqual([r.web_search, r.available], [null, true]);
  assert.ok(!JSON.stringify(r).includes("test-not-a-real-key"));
});

test("a workspace orders and switches off providers; with none left the check says so", async () => {
  assert.deepEqual((await set({ provider_order: ["gemini", "openrouter"] })).provider_order, ["gemini", "openrouter"]);
  await set({ providers_off: ["openrouter"] });
  const r = await api(check, "a", "POST", { body: Q });
  assert.deepEqual([r.code, r.body.code], [503, "no_provider"]);
  assert.equal((await api(providers, "a", "GET")).body.available, false);
  for (const s of [{ provider_order: ["nope"] }, { providers_off: "openrouter" }, { provider_order: ["gemini", "gemini"] }, { alert_events: ["x"] }, { free_ai: "yes" }]) {
    assert.equal((await api(workspace, "a", "PATCH", { body: { settings: s } })).code, 400, JSON.stringify(s));
  }
});

/* --------------------------- keys and webhooks ------------------------ */
test("keys and webhooks can be listed by an admin, without their secrets", async () => {
  const k = await makeKey();
  const h = (await api(hooks, "a", "POST", { body: { url: "https://example.com/hook", events: ["answer.blocked", "answer.uncertain"] } })).body;
  const listed = await api(keys, "a", "GET");
  assert.deepEqual(listed.body.keys.map((x) => [x.id, x.name]), [[k.id, "bot"]]);
  const web = await api(hooks, "a", "GET");
  assert.deepEqual(web.body.webhooks.map((x) => [x.id, x.events]), [[h.id, ["answer.blocked", "answer.uncertain"]]]);
  assert.ok(web.body.events.includes("provider.failed"));
  const text = JSON.stringify([listed.body, web.body]);
  assert.ok(!text.includes(k.key) && !text.includes(h.secret) && !text.includes("key_hash"));
  assert.equal((await api(keys, k.key, "GET")).code, 401);
  assert.equal((await api(hooks, "b", "GET")).body.webhooks.length, 0);
  for (const e of [[], ["nope"], "answer.blocked"]) assert.equal((await api(hooks, "a", "POST", { body: { url: "https://example.com/2", events: e } })).code, 400);
  const changed = await api(hookId, "a", "PATCH", { query: { id: h.id }, body: { events: ["check.failed"] } });
  assert.deepEqual(changed.body.events, ["check.failed"]);
});

/* -------------------------------- events ------------------------------ */
test("each result raises its own events, and a webhook gets only the ones it asked for", async () => {
  await api(hooks, "a", "POST", { body: { url: "https://example.com/hook", events: ["answer.corrected", "answer.blocked", "answer.uncertain"] } });
  await set({ alert_events: ["answer.incorrect", "answer.corrected", "answer.blocked", "answer.uncertain"] });
  await post();
  assert.deepEqual(await events(), ["answer.corrected", "answer.incorrect"]);
  script({ verdict: UNSURE });
  await post({ ...Q, question: "Is the shop open?" });
  assert.equal((await events()).at(-1), "answer.uncertain");
  script({ verdict: { classification: "UnsafeOutput" } });
  await post({ ...Q, question: "Another?" });
  await settled();
  assert.deepEqual(posts.map((p) => p.event), ["answer.corrected", "answer.uncertain", "answer.blocked"]);
});

test("the newer events carry no question and no answer", async () => {
  await api(hooks, "a", "POST", { body: { url: "https://example.com/hook", events: ["answer.corrected"] } });
  const r = await post({ ...Q, application_id: "bot-1" });
  await settled();
  assert.ok(!/Sydney|Australia|Canberra/.test(JSON.stringify(posts)));
  assert.deepEqual([posts[0].verification.verification_id, posts[0].verification.status, posts[0].verification.application_id], [r.id, "corrected", "bot-1"]);
});

test("a check that could not finish is reported once an hour, not once a request", async () => {
  script({ evalStatus: 401 });
  for (let i = 0; i < 2; i++) assert.equal((await api(check, "a", "POST", { body: { ...Q, question: `Q ${i}?` } })).code, 502);
  const seen = await events();
  assert.deepEqual(seen, ["check.failed", "provider.failed"]);
  const [n] = await rows("select detail, check_id from notifications where event = 'provider.failed'");
  assert.deepEqual([n.check_id, n.detail], [null, "OpenRouter"]);
});

test("a webhook that cannot be reached shows up as a notification", async () => {
  await api(hooks, "a", "POST", { body: { url: "https://example.com/hook" } });
  transport.post = async () => 500;
  await post();
  assert.deepEqual(await events(), ["answer.incorrect", "webhook.failed"]);
  assert.equal((await rows("select detail from notifications where event = 'webhook.failed'"))[0].detail, "example.com");
});

test("a workspace is told once a day when it nears its daily limit", async () => {
  process.env.STABLE_ANSWER_DAILY = "5";
  try {
    script({ verdict: PASS });
    for (let i = 0; i < 5; i++) { await post({ ...Q, question: `Q ${i}?` }); await settled(); }
    assert.deepEqual(await events(), ["usage.high"]);
  } finally { delete process.env.STABLE_ANSWER_DAILY; }
});

test("events that are switched off make no notification", async () => {
  await set({ alert_events: [] });
  await post();
  assert.deepEqual(await events(), []);
});

/* ------------------------- before the new SQL ------------------------- */
test("the engine works on a database that has not had reliability.sql yet", async () => {
  const now = { url: process.env.SUPABASE_URL };
  const old = await startSupabase({ files: FILES.filter((f) => f !== "reliability") });
  forgetColumns();
  try {
    const r = (await api(check, "a", "POST", { body: { ...Q, application_id: "x", documents: DOC } })).body;
    // The document says nothing about it, so no correction can be confirmed.
    assert.deepEqual([r.issue, r.status, r.saved], ["IncorrectFact", "uncertain", true]);
    await settled();
    assert.equal((await old.run("select 1 from notifications")).length, 1);
    assert.equal((await api(checkId, "a", "GET", { query: { id: r.id } })).code, 200);
    assert.equal((await api(history, "a", "GET", { query: {} })).body.verifications.length, 1);
    assert.equal((await api(history, "a", "GET", { query: { application_id: "x" } })).code, 503);
    assert.equal((await api(workspace, "a", "GET")).body.settings.verification_level, "standard");
    const p = await api(workspace, "a", "PATCH", { body: { settings: { verification_level: "deep" } } });
    assert.deepEqual([p.code, p.body.code], [503, "update_needed"]);
    assert.equal((await api(workspace, "a", "PATCH", { body: { settings: { on_wrong: "block" } } })).code, 200);
    assert.equal((await api(hooks, "a", "POST", { body: { url: "https://example.com/h" } })).code, 201);
    assert.equal((await api(hooks, "a", "GET")).body.webhooks.length, 1);
  } finally {
    await settled();
    await old.close();
    process.env.SUPABASE_URL = now.url;
    forgetColumns();
  }
});

after(async () => { await settled(); ai.closeAllConnections(); ai.close(); await sb.close(); });
