import { randomUUID } from "node:crypto";
import { runCheck, cleanDeep, CheckError } from "../../../lib/engine.js";
import { cors } from "../../../lib/cors.js";
import { sendAlert } from "../../../lib/alerts.js";
import { KEY_PREFIX, UNITS, StoreError, limits, release, reserve, rulesFor, saveCheck, userFromKey, userFromToken } from "../../../lib/store.js";

/*
  POST /api/v1/check   { "prompt": "...", "answer": "..." }
  Authorization: Bearer <customer key, or a signed-in person's session>

  With "answer", Stable judges that answer. Without it, Stable writes three and
  compares them. The result is saved to the account's history.
*/

export const config = { maxDuration: 60 };

const MAX_TEXT = 4000;

const fail = (res, status, code, error) => res.status(status).json({ error, code });

function secondsToReset() {
  const now = new Date();
  return Math.ceil((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now) / 1000);
}

async function whoIs(req) {
  const token = (req.headers.authorization || "").match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) return null;
  if (token.startsWith(KEY_PREFIX)) return userFromKey(token);
  const userId = await userFromToken(token);
  return userId && { userId, keyId: null, app: null };
}

const verdictOf = (r) =>
  r.failure === "Unverified" ? "unverified" : { served: "passed", rerouted: "corrected" }[r.action.kind] || "blocked";

export default async function handler(req, res) {
  if (cors(req, res, "POST")) return;
  if (req.method !== "POST") return fail(res, 405, "method", "Use POST.");

  let scope = null;
  let units = 0;
  try {
    const who = await whoIs(req);
    if (!who) return fail(res, 401, "unauthorized", "Sign in, or send a valid Stable key.");

    const { prompt: p, answer: a } = req.body || {};
    const prompt = typeof p === "string" ? p.trim() : "";
    if (!prompt) return fail(res, 400, "bad_request", "\"prompt\" is required and must be text.");
    const single = a !== undefined && a !== null;
    const answer = typeof a === "string" ? a.trim() : "";
    if (single && !answer) return fail(res, 400, "bad_request", "\"answer\" must be text. Leave it out to have Stable answer.");
    if (Math.max(prompt.length, answer.length) > MAX_TEXT) {
      return fail(res, 400, "too_long", `Keep the prompt and the answer under ${MAX_TEXT} characters each.`);
    }

    const kind = single ? "answer" : "full";
    const max = limits();
    const place = await reserve(`${who.userId}:${kind}`, max[kind], UNITS[kind], max.total);
    if (place === "user_limit") {
      res.setHeader("Retry-After", String(secondsToReset()));
      return fail(res, 429, "daily_limit", `You have used today's ${max[kind]} ${single ? "answer checks" : "full checks"}. The limit resets at midnight UTC.`);
    }
    if (place !== "ok") return fail(res, 503, "allowance", "Stable's shared AI allowance for today is used up. It resets at midnight UTC.");
    scope = `${who.userId}:${kind}`;
    units = UNITS[kind];

    const rules = await rulesFor(who.userId);
    const beforeFix = () =>
      reserve(`${who.userId}:fix`, max.fix, UNITS.fix, max.total).then((x) => x === "ok", () => false);
    const r = cleanDeep(await runCheck({
      prompt,
      answer: single ? answer : null,
      requireVerdict: true,
      blockMadeUp: rules.block_made_up,
      beforeFix: rules.auto_fix ? beforeFix : undefined
    }));
    scope = null; // used, so nothing to give back
    const id = randomUUID();
    const alert = r.blockedByRule ? await sendAlert({ userId: who.userId, checkId: id, app: who.app }) : null;

    const result = {
      kind,
      verdict: verdictOf(r),
      issue: r.failure,
      show: r.show,
      reason: r.reason,
      highlight: r.highlight,
      score: r.reliability,
      label: r.reliabilityLabel,
      agreement: r.consistency,
      sources: r.sources,
      removed: r.redacted,
      time_ms: r.totalMs,
      auto_fix: r.autoFix || null,
      alert
    };
    const saved = await saveCheck({
      ...result,
      id,
      user_id: who.userId,
      api_key_id: who.keyId,
      source: who.keyId ? "api" : "dashboard",
      app: who.app,
      prompt: r.prompt,
      outputs: r.outputs,
      action: r.action.text,
      pillars: r.pillars,
      model: r.model,
      eval_model: r.evalModel
    }).catch((e) => {
      console.error("check: save failed", { message: e?.message });
      return null;
    });
    return res.status(200).json({ id: saved?.id || null, saved: Boolean(saved), safe_to_show: r.show !== null, ...result });
  } catch (e) {
    if (scope) await release(scope, units);
    // "busy" is the AI service's limit, not the customer's, so it must not look like a 429.
    if (e instanceof CheckError) return fail(res, e.status === 429 ? 503 : e.status, e.code, e.message);
    console.error("check: failed", { message: e?.message });
    if (e instanceof StoreError) return fail(res, 503, "unavailable", "Stable is not available right now. Try again in a moment.");
    return fail(res, 500, "error", "Something went wrong on our side. Try again.");
  }
}
