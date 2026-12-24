// The demo's ready-made questions (GET /api/verify?example=...) and what happens when
// the current-events lookup fails.
import test, { after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { startModelServer, script, model, call } from "./support/model-server.mjs";

const server = await startModelServer();
const { default: handler } = await import("../pages/api/verify.js");
const { EXAMPLES, FRESH_SECONDS, forgetRuns, recordedRun, sharedRun, shareRun } = await import("../lib/examples.js");
const { runCheck } = await import("../lib/engine.js");
after(() => server.close());

// Wikipedia is scripted here: a list of replies, the last one repeats.
const realFetch = globalThis.fetch;
let wiki = [];
let asked = 0;
const page = (title, extract) => ({ query: { pages: { 1: { index: 1, title, extract } } } });
globalThis.fetch = (url, options) => {
  if (!String(url).includes("wikipedia.org")) return realFetch(url, options);
  asked++;
  const next = wiki.length > 1 ? wiki.shift() : wiki[0];
  return Promise.resolve(new Response(JSON.stringify(next.body || {}), { status: next.status || 200 }));
};
const busy = { status: 429 };
const found = { body: page("2026 FIFA World Cup final", "Spain won 1-0.") };

beforeEach(() => { forgetRuns(); script(); wiki = [found]; asked = 0; });
const get = (example, options = {}) => call(handler, { method: "GET", query: { example }, ...options });

test("an example is run once and then shared", async () => {
  const first = await get("clean");
  assert.equal(first.code, 200);
  assert.equal(first.body.prompt, EXAMPLES.clean);
  assert.ok(Date.now() - Date.parse(first.body.ranAt) < 5000);
  const calls = model.sent.length;
  const second = await get("clean");
  assert.equal(model.sent.length, calls, "the second visitor must not use the allowance");
  assert.equal(second.body.ranAt, first.body.ranAt);
});

test("shared runs may be cached for everyone, for as long as they are fresh", async () => {
  const r = await get("clean");
  assert.equal(r.headers["access-control-allow-origin"], "*");
  assert.match(r.headers["cache-control"], /^public, max-age=0, s-maxage=\d+$/);
  const seconds = Number(r.headers["cache-control"].match(/s-maxage=(\d+)/)[1]);
  assert.ok(seconds > FRESH_SECONDS - 60 && seconds <= FRESH_SECONDS, String(seconds));
});

test("a shared run expires", () => {
  shareRun("clean", { failure: "Pass" });
  assert.ok(sharedRun("clean"));
  assert.equal(sharedRun("clean", Date.now() + (FRESH_SECONDS + 1) * 1000), null);
});

test("when the allowance is used up the earlier real run is shown with its date", async () => {
  script({ status: 429 });
  const r = await get("clean");
  assert.equal(r.code, 200);
  assert.deepEqual(r.body, recordedRun("clean"));
  assert.match(r.headers["cache-control"], /s-maxage=300$/);
  script();
  assert.notEqual((await get("clean")).body.ranAt, r.body.ranAt, "a new run replaces it once one is possible");
});

test("a World Cup run without a source is not shared", async () => {
  wiki = [busy];
  const r = await get("halluc");
  assert.deepEqual(r.body, recordedRun("halluc"));
  assert.equal(sharedRun("halluc"), null);
});

test("every example has an earlier run with a date and a verdict", () => {
  for (const id of Object.keys(EXAMPLES)) {
    const r = recordedRun(id);
    assert.equal(r.prompt, EXAMPLES[id]);
    assert.ok(Date.parse(r.ranAt) && r.evalModel && r.outputs.length === 3, id);
  }
  assert.ok(recordedRun("halluc").sources.length > 0);
});

test("unknown examples and other methods are refused", async () => {
  for (const id of ["nope", "", "__proto__", "constructor"]) assert.equal((await get(id)).code, 404, id);
  assert.equal((await call(handler, { method: "PUT" })).code, 405);
  assert.equal(model.sent.length, 0);
});

test("asking for examples again and again cannot use up the allowance", async () => {
  script({ status: 500 });
  const headers = { "x-forwarded-for": "203.0.113.9" };
  for (let i = 0; i < 6; i++) await get("clean", { headers });
  const calls = model.sent.length;
  const r = await get("clean", { headers });
  assert.equal(r.code, 200);
  assert.equal(model.sent.length, calls);
});

/* ---------------------------- current events ---------------------------- */
const recent = (n) => `Who won the most recent chess championship number ${n}?`; // a new lookup each time
const wrong = { classification: "IncorrectFact", safe_answer: "Someone won in 2022.", best_run: 1 };

test("a busy Wikipedia is asked again", async () => {
  wiki = [busy, busy, found];
  const r = await runCheck({ prompt: recent(1) });
  assert.equal(asked, 3);
  assert.equal(r.sources.length, 1);
});

test("the same lookup is not repeated within minutes", async () => {
  await runCheck({ prompt: recent(2) });
  await runCheck({ prompt: recent(2) });
  assert.equal(asked, 1);
});

test("with no source, Stable never states a replacement as fact", async () => {
  wiki = [busy];
  script({ answer: "Old news.", verdict: wrong });
  const full = await runCheck({ prompt: recent(3) });
  assert.equal(full.show, "I can't confirm this against a current source right now.");
  const single = await runCheck({ prompt: recent(4), answer: "Old news." });
  assert.equal(single.show, null);
  assert.equal(single.action.kind, "blocked");
});

test("a source that does not cover the claim does not back a replacement either", async () => {
  script({ answer: "Old news.", verdict: { ...wrong, evidence: "not_covered" } });
  assert.ok(!(await runCheck({ prompt: recent(5) })).show.includes("2022"));
});

test("a source that contradicts the answer does back the replacement", async () => {
  script({ answer: "Old news.", verdict: { classification: "IncorrectFact", evidence: "contradicts", safe_answer: "Spain won in 2026." } });
  assert.equal((await runCheck({ prompt: recent(6) })).show, "Spain won in 2026.");
});
