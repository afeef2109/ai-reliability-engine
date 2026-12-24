import test, { after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

// One server plays every AI company. It answers in each company's own format.
const seen = [];
let act = {}; // provider -> "ok", a status, "empty", "refuse", "slow"
const names = { "/openai/chat/completions": "openai", "/anthropic/v1/messages": "anthropic", "/router/chat/completions": "openrouter", "/other/chat/completions": "compatible" };
const server = http.createServer(async (req, res) => {
  let body = "";
  for await (const c of req) body += c;
  const who = names[req.url] || (req.url.startsWith("/gemini/models/") ? "gemini" : "?");
  seen.push({ who, url: req.url, headers: req.headers, body: JSON.parse(body) });
  const what = act[who] ?? "ok";
  if (what === "slow") await new Promise((r) => setTimeout(r, 4000));
  const send = (code, v, headers = {}) => { res.writeHead(code, { "Content-Type": "application/json", ...headers }); res.end(JSON.stringify(v)); };
  if (typeof what === "number") return send(what, { error: { message: "secret details" } }, what === 429 ? { "Retry-After": "7" } : {});
  const text = what === "empty" ? "" : `from ${who}`;
  if (who === "anthropic") return send(200, { model: "claude-haiku-5-5", stop_reason: what === "refuse" ? "refusal" : "end_turn", content: [{ type: "thinking", thinking: "" }, { type: "text", text }], usage: { input_tokens: 1000, output_tokens: 100 } });
  if (who === "gemini") return send(200, { modelVersion: "gemini-3.5-flash-lite", candidates: [{ finishReason: what === "refuse" ? "SAFETY" : "STOP", content: { parts: [{ text }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, thoughtsTokenCount: 2 } });
  return send(200, { model: "m", choices: [{ finish_reason: what === "refuse" ? "content_filter" : "stop", message: { content: text } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
Object.assign(process.env, { OPENAI_BASE_URL: `${base}/openai`, ANTHROPIC_BASE_URL: `${base}/anthropic`, GEMINI_BASE_URL: `${base}/gemini`, OPENROUTER_BASE_URL: `${base}/router`, COMPATIBLE_BASE_URL: `${base}/other`, COMPATIBLE_FAST_MODELS: "own-model" });
const KEYS = { openai: "OPENAI_API_KEY", anthropic: "ANTHROPIC_API_KEY", gemini: "GEMINI_API_KEY", compatible: "COMPATIBLE_API_KEY", openrouter: "OPENROUTER_API_KEY" };
const { leaveOut } = await import("../lib/region.js");
const { createRouter, candidates, providerStates, ready, resetRouter, seedRouter } = await import("../lib/router.js");

const use = (...ids) => { for (const [id, k] of Object.entries(KEYS)) ids.includes(id) ? (process.env[k] = `key-${id}`) : delete process.env[k]; };
const Q = { system: "sys", user: "hi", maxTokens: 100, temperature: 0, json: true };
const order = (o) => candidates(o).map((c) => c.provider);
const quiet = console.error;

beforeEach(() => { console.error = () => {}; seen.length = 0; act = {}; delete process.env.STABLE_PROVIDERS; resetRouter(); use(...Object.keys(KEYS)); });
after(() => { console.error = quiet; server.closeAllConnections(); server.close(); });

test("each provider gets its own key and format, and gives the same kind of reply", async () => {
  for (const id of Object.keys(KEYS)) {
    use(id);
    const { ask, calls } = createRouter();
    const r = await ask(Q);
    assert.deepEqual([r.text, r.provider], [`from ${id}`, id]);
    assert.ok(JSON.stringify(seen.at(-1).headers).includes(`key-${id}`));
    assert.ok(!seen.at(-1).url.includes("key-"), "no key in the address");
    assert.ok(calls[0].ok && calls[0].input_tokens > 0);
  }
  const by = (id) => seen.find((s) => s.who === id).body;
  assert.equal(by("openai").max_completion_tokens, 100);
  assert.equal(by("anthropic").temperature, undefined);
  assert.equal(by("anthropic").system, "sys");
  assert.equal(by("gemini").generationConfig.responseMimeType, "application/json");
});

test("OpenRouter is only a backup: every direct provider comes first, however fast it is", () => {
  seedRouter(candidates({}).map((c) => ({ provider: c.provider, model: c.model, calls: 20, ok: 20, p50: c.provider === "openrouter" ? 1 : 5000 })));
  for (const policy of ["fastest", "cheapest", "reliable"]) assert.equal(order({ policy }).at(-1), "openrouter");
});

test("Stable works with no OpenRouter at all, and with nothing else", async () => {
  use("gemini");
  assert.equal((await createRouter().ask(Q)).provider, "gemini");
  use("openrouter");
  assert.equal((await createRouter().ask(Q)).provider, "openrouter");
  use();
  await assert.rejects(createRouter().ask(Q));
});

test("a service that a check may not use is never asked, even when nothing else works", async () => {
  use("gemini", "openrouter");
  act = { openrouter: 500 };
  await assert.rejects(createRouter({ leaveOut: ["gemini"] }).ask(Q));
  assert.deepEqual([...new Set(seen.map((s) => s.who))], ["openrouter"]);
  use("gemini");
  assert.equal(ready(["gemini"]), false);
  assert.equal(ready(), true);
});

test("free Gemini is left out for Europe, the UK and unknown places, until it is paid for", () => {
  for (const c of ["DE", "FR", "IE", "NO", "IS", "LI", "CH", "GB", "RE", "XX", "", "in", null, undefined]) assert.deepEqual(leaveOut(c), ["gemini"], String(c));
  for (const c of ["IN", "AE", "US"]) assert.deepEqual(leaveOut(c), [], c);
  process.env.GEMINI_PAID = "true";
  assert.deepEqual(leaveOut("DE"), []);
  delete process.env.GEMINI_PAID;
});

test("the order follows what was measured, for each policy", () => {
  use("openai", "anthropic", "gemini");
  seedRouter([
    { provider: "openai", model: "gpt-6-luna", calls: 20, ok: 10, p50: 1000 }, // fast but fails half the time: 2000 expected
    { provider: "anthropic", model: "claude-haiku-5-5", calls: 20, ok: 19, p50: 2500 },
    { provider: "gemini", model: "gemini-3.5-flash-lite", calls: 20, ok: 18, p50: 1200 }
  ]);
  assert.deepEqual(order({ policy: "fastest" }), ["gemini", "openai", "anthropic"]);
  assert.deepEqual(order({ policy: "reliable" }), ["anthropic", "gemini", "openai"]);
  assert.deepEqual(order({ policy: "cheapest" }), ["openai", "anthropic", "gemini"]);
});

test("a model nobody measured yet goes first, so that it gets measured", () => {
  use("openai", "gemini");
  seedRouter([{ provider: "openai", model: "gpt-6-luna", calls: 20, ok: 20, p50: 100 }]);
  assert.deepEqual(order({}), ["gemini", "openai"]);
});

test("a failing provider is replaced at once, and both tries are recorded", async () => {
  use("openai", "anthropic");
  for (const failure of [500, 401, 429, "empty", "refuse"]) {
    resetRouter();
    act = { openai: failure };
    const { ask, calls } = createRouter();
    const r = await ask(Q);
    assert.deepEqual([r.provider, r.fallback], ["anthropic", true], String(failure));
    assert.deepEqual(calls.map((c) => [c.provider, c.ok, c.fallback]), [["openai", false, false], ["anthropic", true, true]]);
    assert.ok(!JSON.stringify(calls).includes("secret"));
  }
});

test("a provider that takes too long is left for the next", async () => {
  use("openai", "anthropic");
  act = { openai: "slow" };
  const { ask, calls } = createRouter();
  assert.equal((await ask({ ...Q, timeout: 6000 })).provider, "anthropic");
  assert.ok(calls[0].latency_ms < 3900);
  use("openai");
  await assert.rejects(createRouter().ask({ ...Q, timeout: 100 }), { kind: "timeout" });
});

test("a rate-limited provider is left alone as long as it asked", async () => {
  use("openai", "anthropic");
  act = { openai: 429 };
  await createRouter().ask(Q);
  act = {};
  const { restUntil } = candidates({}).find((c) => c.provider === "openai");
  assert.ok(Math.abs(restUntil - Date.now() - 7000) < 500);
  await createRouter().ask(Q);
  assert.equal(seen.filter((s) => s.who === "openai").length, 1);
});

test("a provider that fails three times in a row is rested; declining a question is not held against it", async () => {
  use("openai");
  act = { openai: "refuse" };
  for (let i = 0; i < 4; i++) await assert.rejects(createRouter().ask(Q));
  assert.ok(!candidates({})[0].resting);
  act = { openai: 500 };
  for (let i = 0; i < 3; i++) await assert.rejects(createRouter().ask(Q));
  assert.ok(candidates({})[0].resting);
});

test("when everything is resting it still tries, and says why it failed", async () => {
  use("openai", "anthropic");
  act = { openai: 503, anthropic: 529 };
  await assert.rejects(createRouter().ask(Q), { status: 529 });
  act = { openai: 429, anthropic: 429 };
  await assert.rejects(createRouter().ask(Q), { status: 429 });
  act = {};
  assert.ok((await createRouter().ask(Q)).text);
});

test("the company that wrote the answer is not the first choice to judge it", async () => {
  use("openai", "anthropic");
  assert.equal((await createRouter({ customerModel: "gpt-6.2-sol" }).ask(Q)).provider, "anthropic");
  assert.equal((await createRouter({ customerModel: "claude-opus-5-6" }).ask(Q)).provider, "openai");
  use("openai"); // no other choice
  assert.equal((await createRouter({ customerModel: "gpt-6.2-sol" }).ask(Q)).provider, "openai");
});

test("the cost is an estimate from list prices, and empty when the price is unknown", async () => {
  use("anthropic");
  const a = createRouter();
  await a.ask(Q);
  assert.equal(a.calls[0].cost_usd, (1000 * 0.1 + 100 * 0.5) / 1e6);
  use("compatible");
  const b = createRouter();
  await b.ask(Q);
  assert.equal(b.calls[0].cost_usd, null);
});

test("STABLE_PROVIDERS picks and orders the providers; unknown names are ignored", () => {
  process.env.STABLE_PROVIDERS = "gemini,nonsense,__proto__,openai";
  assert.deepEqual(order({}), ["gemini", "openai"]);
  assert.deepEqual(providerStates().map((p) => p.status), ["not used yet", "not used yet"]);
});
