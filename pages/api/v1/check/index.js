import { createHash, randomUUID } from "node:crypto";
import { runCheck, cleanDeep, isTimeSensitive, redact, CheckError } from "../../../../lib/engine.js";
import { MAX_DOCUMENTS, MAX_DOCUMENT_CHARS } from "../../../../lib/evidence.js";
import { ApiError, bad, endpoint, secondsToReset } from "../../../../lib/api.js";
import { background } from "../../../../lib/background.js";
import { callsDone, checkDone, trendDone, usageDone } from "../../../../lib/events.js";
import { searchService } from "../../../../lib/lookup.js";
import { freeProviders } from "../../../../lib/providers.js";
import { toReply } from "../../../../lib/result.js";
import { ready, seedRouter } from "../../../../lib/router.js";
import { countryOf, leaveOut } from "../../../../lib/region.js";
import { UNITS, addModelCalls, documentsFor, limits, release, reserve, routerStats, sameCheck, saveCheck, settingsFor, tidy } from "../../../../lib/store.js";

/*
  POST /api/v1/check
  {
    "question": "...",                 (or "prompt")
    "answer": "...",
    "model": "gpt-6-luna",             optional: the model that wrote the answer
    "context": "..." or [{ "role": "user", "content": "..." }],   optional: earlier messages
    "documents": [{ "title": "...", "text": "..." }],             optional
    "verification_policy": { "on_wrong": "correct|block", "on_uncertain": "warn|block" },
    "verification_level": "fast|standard|deep",                   optional
    "application_id": "...",           optional: your own name for the app, to filter by later
    "allow_free_ai": true,             optional: lets this request's documents go to free AI services
    "organization_id": "..."           optional: refused when the key belongs to another one
  }
  Authorization: Bearer <Stable key, or a signed-in person's session>

  With "answer", Stable judges that answer, claim by claim, against "documents" and the
  workspace's saved documents, or Wikipedia when there are none. Without it, Stable writes
  three answers and compares them. The result is saved to the workspace's history.
*/

export const config = { maxDuration: 60 };

const MAX_TEXT = 4000;
const LEVELS = ["fast", "standard", "deep"];
const RULES = "2026-12-26b"; // change this when the checking rules change, so old results are not reused

// The documents sent with a request.
function readDocuments(list) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list) || list.length > MAX_DOCUMENTS) throw bad(`"documents" must be a list of up to ${MAX_DOCUMENTS}.`);
  const docs = list.map((d) => ({ title: d?.title ?? "Document", text: d?.text }));
  if (docs.some((d) => typeof d.title !== "string" || typeof d.text !== "string" || !d.text.trim())) {
    throw bad("Each document needs a \"text\", and may have a \"title\".");
  }
  if (docs.reduce((n, d) => n + d.text.length, 0) > MAX_DOCUMENT_CHARS) {
    throw bad(`Keep the documents in one request under ${MAX_DOCUMENT_CHARS} characters together.`);
  }
  return docs.map((d) => ({ title: d.title.trim().slice(0, 120) || "Document", text: d.text }));
}

function readContext(v) {
  if (v === undefined || v === null) return "";
  const text = typeof v === "string" ? v
    : Array.isArray(v) && v.length <= 50 && v.every((m) => typeof m?.content === "string" && typeof m?.role === "string")
    ? v.map((m) => `${m.role.slice(0, 20)}: ${m.content}`).join("\n")
    : null;
  if (text === null) throw bad("\"context\" must be text, or a list of messages with a \"role\" and \"content\".");
  if (text.length > MAX_TEXT) throw bad(`Keep the context under ${MAX_TEXT} characters.`, "too_long");
  return text.trim();
}

function readPolicy(v) {
  if (v === undefined || v === null) return {};
  const allowed = { on_wrong: ["correct", "block"], on_uncertain: ["warn", "block"] };
  const out = {};
  for (const [k, x] of Object.entries(typeof v === "object" && !Array.isArray(v) ? v : { "": v })) {
    if (!Object.hasOwn(allowed, k) || !allowed[k].includes(x)) throw bad("\"verification_policy\" can hold \"on_wrong\" (correct or block) and \"on_uncertain\" (warn or block).");
    out[k] = x;
  }
  return out;
}

function read(body, who) {
  const b = body && typeof body === "object" ? body : {};
  const q = b.question ?? b.prompt;
  const prompt = typeof q === "string" ? q.trim() : "";
  if (!prompt) throw bad("\"question\" is required and must be text.");
  const single = b.answer !== undefined && b.answer !== null;
  const answer = typeof b.answer === "string" ? b.answer.trim() : "";
  if (single && !answer) throw bad("\"answer\" must be text. Leave it out to have Stable answer.");
  if (Math.max(prompt.length, answer.length) > MAX_TEXT) throw bad(`Keep the question and the answer under ${MAX_TEXT} characters each.`, "too_long");
  const documents = readDocuments(b.documents);
  if (documents.length && !single) throw bad("\"documents\" are used to check an \"answer\", so send both.");
  const context = readContext(b.context);
  if (context && !single) throw bad("\"context\" is used to check an \"answer\", so send both.");
  if (b.model !== undefined && b.model !== null && (typeof b.model !== "string" || b.model.length > 100)) throw bad("\"model\" must be a name of up to 100 characters.");
  if (b.organization_id && b.organization_id !== who.orgId) throw new ApiError(403, "forbidden", "This key belongs to another organization.");
  const given = (v) => v !== undefined && v !== null;
  const level = typeof b.verification_level === "string" ? b.verification_level.toLowerCase() : b.verification_level;
  if (given(level) && !LEVELS.includes(level)) throw bad("\"verification_level\" must be fast, standard or deep.");
  if (given(level) && !single) throw bad("\"verification_level\" is about checking an \"answer\", so send both.");
  const app = b.application_id;
  if (given(app) && (typeof app !== "string" || !app.trim() || app.length > 100)) throw bad("\"application_id\" must be text of up to 100 characters.");
  if (given(b.allow_free_ai) && typeof b.allow_free_ai !== "boolean") throw bad("\"allow_free_ai\" must be true or false.");
  return { level: level || null, applicationId: given(app) ? redact(app).clean.trim() : null, allowFree: b.allow_free_ai === true, prompt, answer: single ? answer : null, documents, context, model: b.model?.trim() || null, policy: readPolicy(b.verification_policy) };
}

// The same question, answer, rules and documents give the same result, so it is not paid
// for twice. Never for questions whose answer can change from day to day.
function cacheKeyOf(input, settings, documents) {
  if (input.answer === null || isTimeSensitive(input.prompt)) return null;
  const { on_wrong, on_uncertain, auto_fix, block_made_up, verification_level, require_evidence } = settings;
  const parts = [RULES, redact(input.prompt).clean, redact(input.answer).clean, redact(input.context).clean, documents, on_wrong, on_uncertain, auto_fix, block_made_up, verification_level, require_evidence, searchService()];
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export const verdictOf = (r) =>
  r.show === null ? "blocked" : r.failure === "Unverified" ? "unverified" : r.action.kind === "served" ? "passed" : "corrected";

// The AI services this check may use. A company's documents reach a free service only when the
// company allowed that, because free plans may learn from what they are sent.
function servicesFor(req, who, settings, input, documents) {
  const region = leaveOut(who.keyId ? null : countryOf(req));
  const closed = [...region, ...settings.providers_off];
  const free = settings.free_ai === "never" || (settings.free_ai === "no_documents" && documents.length > 0 && !input.allowFree) ? freeProviders() : [];
  if (ready(region) && !ready(closed)) throw new ApiError(503, "no_provider", "Every AI service that is connected is switched off for this workspace. Switch one on under AI services.");
  if (ready(closed) && !ready([...closed, ...free])) {
    throw new ApiError(403, "free_ai_not_allowed", settings.free_ai === "never"
      ? "Only free AI services are connected, and this workspace does not allow them."
      : "Only free AI services are connected, and they may learn from what they are sent. An admin can allow them for documents under AI services, or send \"allow_free_ai\": true.");
  }
  return [...closed, ...free];
}

let seededAt = 0;
async function learn() {
  if (Date.now() - seededAt < 300_000) return;
  seededAt = Date.now();
  await routerStats().then(seedRouter, (e) => console.error("check: no router numbers", { message: e?.message }));
}

async function check(req, res, who) {
  const started = Date.now();
  const input = read(req.body, who);
  const single = input.answer !== null;
  const [saved, own] = await Promise.all([settingsFor(who.orgId), single ? documentsFor(who.orgId) : [], learn()]);
  const settings = { ...saved, ...input.policy, verification_level: single ? input.level || saved.verification_level : "standard" };
  const documents = [...input.documents, ...own];
  const base = {
    organization_id: who.orgId, user_id: who.userId, api_key_id: who.keyId,
    source: who.keyId ? "api" : "dashboard", app: who.app, answer_model: input.model,
    application_id: input.applicationId, verification_level: settings.verification_level
  };

  const cacheKey = cacheKeyOf(input, settings, documents);
  const before = cacheKey && (await sameCheck(who.orgId, cacheKey));
  if (before) {
    const { id: _id, created_at: _at, ...old } = before;
    return finish({ ...old, ...base, id: randomUUID(), cached: true, alert: null, details: { ...old.details, calls: [] }, time_ms: Date.now() - started }, settings, who);
  }

  const closed = servicesFor(req, who, settings, input, documents);
  const kind = single ? "answer" : "full";
  const max = limits();
  const scope = `${who.orgId}:${kind}`;
  const place = await reserve(scope, max[kind], UNITS[kind], max.total);
  if (place === "user_limit") {
    throw new ApiError(429, "daily_limit", `You have used today's ${max[kind]} ${single ? "answer checks" : "full checks"}. The limit resets at midnight UTC.`, { "Retry-After": String(secondsToReset()) });
  }
  if (place !== "ok") throw new ApiError(503, "allowance", "Stable's shared AI allowance for today is used up. It resets at midnight UTC.");

  const more = (what) => () => reserve(`${who.orgId}:${what}`, max[what], UNITS[what], max.total).then((x) => x === "ok", () => false);
  let raw;
  try {
    raw = await runCheck({
      prompt: input.prompt,
      answer: input.answer,
      context: input.context,
      customerModel: input.model,
      documents,
      requireVerdict: true,
      blockMadeUp: settings.block_made_up,
      onWrong: settings.on_wrong,
      onUncertain: settings.on_uncertain,
      routing: settings.routing,
      prefer: settings.provider_order,
      leaveOut: closed,
      level: settings.verification_level,
      requireEvidence: settings.require_evidence,
      beforeExtra: more("extra"),
      beforeFix: settings.auto_fix ? more("fix") : undefined
    });
  } catch (e) {
    if (e?.calls?.length) background(() => addModelCalls(who.orgId, e.calls));
    background(() => callsDone({ who, settings, calls: e?.calls || [], failed: e instanceof CheckError ? e.message : "Something went wrong on our side." }));
    await release(scope, UNITS[kind]);
    // "busy" is the AI service's limit, not the customer's, so it must not look like a 429.
    if (e instanceof CheckError) throw new ApiError(e.status === 429 ? 503 : e.status, e.code, e.message);
    throw e;
  }
  background(() => addModelCalls(who.orgId, raw.calls));
  background(() => callsDone({ who, settings, calls: raw.calls }));
  background(() => usageDone({ who, settings, kind }));

  const r = cleanDeep({ ...raw, calls: [] });
  return finish({
    ...base,
    id: randomUUID(),
    kind,
    prompt: r.prompt,
    outputs: r.outputs,
    verdict: verdictOf(r),
    issue: r.failure,
    show: r.show,
    action: r.action.text,
    reason: r.reason,
    highlight: r.highlight,
    score: r.reliability,
    label: r.reliabilityLabel,
    agreement: r.consistency,
    pillars: r.pillars,
    sources: r.sources,
    evidence: r.evidence,
    claims: r.claims,
    correction_from: r.correctionFrom,
    correction_checked: r.correctionChecked,
    second_opinion: r.secondOpinion,
    removed: r.redacted,
    model: r.model,
    eval_model: r.evalModel,
    provider: r.provider,
    time_ms: r.totalMs,
    cached: false,
    cache_key: cacheKey,
    details: { complete: r.complete, checked_against: r.checkedAgainst, calls: raw.calls.map(({ provider, model, task, ok, latency_ms, input_tokens, output_tokens, cost_usd, fallback }) => ({ provider, model, task, ok, latency_ms, input_tokens, output_tokens, cost_usd, fallback })) },
    auto_fix: r.autoFix || null,
    alert: null
  }, settings, who);
}

async function finish(row, settings, who) {
  const done = await saveCheck(row).catch((e) => {
    console.error("check: save failed", { message: e?.message });
    return null;
  });
  const reply = toReply({ ...row, created_at: done?.created_at || new Date().toISOString() }, { saved: Boolean(done) });
  if (done) background(() => checkDone({ who, settings, check: { ...reply, question: row.prompt } }));
  if (done) background(() => trendDone({ who, settings, check: row }));
  if (done && Math.random() < 0.05) background(() => tidy(who.orgId)); // now and then is enough
  return reply;
}

export default endpoint("/api/v1/check", { POST: check });
