// What a check does when the AI services are busy: it tries again, and says what really happened.
import test, { after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import "./support/wikipedia.mjs";

let busy = 0; // how many times Gemini says "busy" before it answers
let busyWith = 503;
let backup = 429; // the backup's allowance is used up, as on a normal free day
let asked = 0;
const server = http.createServer(async (req, res) => {
  let body = "";
  for await (const c of req) body += c;
  const send = (code, v) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(v)); };
  if (!req.url.startsWith("/gemini/")) return send(backup, { error: { message: "no" } });
  asked++;
  if (busy > 0) { busy--; return send(busyWith, { error: { message: "no" } }); }
  const text = body.includes("independent reliability evaluator") ? JSON.stringify({ classification: "Pass" }) : "Canberra.";
  send(200, { modelVersion: "gemini-3.5-flash-lite", candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }], usageMetadata: {} });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
Object.assign(process.env, { GEMINI_BASE_URL: `${base}/gemini`, GEMINI_API_KEY: "test", OPENROUTER_BASE_URL: `${base}/router`, OPENROUTER_API_KEY: "test" });
const { runCheck, CheckError } = await import("../lib/engine.js");
const { candidates, createRouter, resetRouter } = await import("../lib/router.js");

const quiet = console.error;
beforeEach(() => { console.error = () => {}; busy = 0; busyWith = 503; backup = 429; asked = 0; resetRouter(); });
after(() => { console.error = quiet; server.closeAllConnections(); server.close(); });

const Q = "What is the capital of Australia?";
const check = (o) => runCheck({ prompt: Q, requireVerdict: true, ...o });
const failsWith = (code, text) => (e) => {
  assert.ok(e instanceof CheckError, e?.message);
  assert.equal(e.code, code);
  assert.match(e.message, text);
  return true;
};

test("a judge that is busy three times in a row is asked again until it answers", async () => {
  busy = 3;
  assert.equal((await check({ answer: "Canberra." })).failure, "Pass");
  assert.equal(asked, 4);
});

test("answers survive a busy moment too", async () => {
  busy = 5;
  assert.equal((await check({})).show, "Canberra.");
});

test("a service that stays busy is called busy, not used up", async () => {
  busy = Infinity;
  await assert.rejects(check({ answer: "Canberra." }), failsWith("busy", /busy.*Try again/));
});

test("a used-up allowance is not tried again and again", async () => {
  busy = Infinity;
  busyWith = 429;
  await assert.rejects(check({ answer: "Canberra." }), failsWith("allowance", /limit/));
  assert.ok(asked <= 2, `asked ${asked} times`);
});

test("the router reports the busy service, not the backup that is used up", async () => {
  busy = 1;
  await assert.rejects(createRouter().ask({ system: "s", user: "u", maxTokens: 10 }), { status: 503 });
});

test("a busy service is left alone for seconds, not a minute, and stays ahead of a used-up backup", async () => {
  busy = 3;
  for (let i = 0; i < 3; i++) await createRouter().ask({ system: "s", user: "u", maxTokens: 10 }).catch(() => {});
  const [first] = candidates({});
  assert.equal(first.provider, "gemini");
  assert.ok(first.restUntil - Date.now() < 5_000);
});
