import { runCheck, CheckError } from "../../lib/engine.js";
import { cors } from "../../lib/cors.js";
import { EXAMPLES, POLICIES, isExample, recordedRun, shareRun, sharedRun } from "../../lib/examples.js";
import { background } from "../../lib/background.js";
import { countryOf, leaveOut } from "../../lib/region.js";
import { UNITS, addModelCalls, configured, limits, release, reserve } from "../../lib/store.js";

/*
  The public demo on the website. No sign-in, short prompts, nothing is saved.

  POST { "prompt": "..." }   a new run
  POST { "prompt": "...", "answer": "...", "policy": "..." }
                             checks an answer against the visitor's own text
  GET  ?example=halluc       a recent shared run of a ready-made question
*/

export const config = { maxDuration: 60 };

const MAX_PROMPT = 400;
const MAX_ANSWER = 600;
const MAX_POLICY = 4000;

/* ----------------------------- rate limit ----------------------------- */
// Best effort: per server instance, 6 requests per IP per minute.
const hits = new Map();
function rateLimited(req) {
  const ip = (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket?.remoteAddress || "unknown";
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > 6;
}

/* -------------------------------- runs -------------------------------- */
// The demo shares the daily AI budget with customers and has its own limit in it.
// If the database is missing or down, the demo still runs.
async function demoRun(input, country) {
  const units = input.answer ? UNITS.answer : UNITS.full;
  let reserved = false;
  const beforeModels = async () => {
    if (!configured()) return;
    const max = limits();
    const place = await reserve("demo", max.demo, units, max.total).catch((e) => {
      console.error("verify: usage not counted", { message: e?.message });
      return null;
    });
    reserved = place === "ok";
    if (place === "user_limit" || place === "total_limit") throw new CheckError(503, "allowance", "used up");
  };
  try {
    const { calls, ...run } = await runCheck({ ...input, beforeModels, leaveOut: leaveOut(country) });
    if (configured()) background(() => addModelCalls(null, calls));
    return run;
  } catch (e) {
    if (configured() && e?.calls?.length) background(() => addModelCalls(null, e.calls));
    if (reserved) await release("demo", units);
    throw e;
  }
}

async function example(req, res) {
  const id = String(req.query?.example ?? "");
  // Anyone may read these, and one copy serves every site and visitor.
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (!isExample(id)) return res.status(404).json({ error: "There is no example with that name." });
  const send = (result, seconds) => {
    res.setHeader("Cache-Control", `public, max-age=0, s-maxage=${seconds}`);
    return res.status(200).json(result);
  };

  const shared = sharedRun(id);
  if (shared) return send(shared.result, shared.seconds);
  if (!rateLimited(req)) {
    try {
      const run = await demoRun({ prompt: EXAMPLES[id], ...(POLICIES[id] && readPolicy(POLICIES[id])) }, null); // no country: this copy is shown everywhere
      // Without a source, a question about recent events shows nothing useful.
      const complete = run.evalModel && (run.sources.length > 0 || !recordedRun(id)?.sources.length);
      if (complete) {
        const result = shareRun(id, run);
        return send(result, sharedRun(id).seconds);
      }
    } catch (e) {
      if (!(e instanceof CheckError)) throw e;
    }
  }
  if (recordedRun(id)) return send(recordedRun(id), 300);
  res.setHeader("Cache-Control", "no-store");
  return res.status(503).json({ error: "The free AI is busy. Try again in a minute." });
}

/** The visitor's own answer and policy, {} for a plain question, or the reason it cannot be used. */
function readPolicy(body) {
  if (body?.answer === undefined && body?.policy === undefined) return {};
  const [answer, policy] = [body.answer, body.policy].map((v) => (typeof v === "string" ? v.trim() : ""));
  if (!policy) return { error: "Paste a policy first." };
  if (!answer) return { error: "Write the AI's answer first." };
  if (answer.length > MAX_ANSWER) return { error: `Keep the answer under ${MAX_ANSWER} characters.` };
  if (policy.length > MAX_POLICY) return { error: `Keep the policy under ${MAX_POLICY} characters.` };
  return { answer, documents: [{ title: "Your policy", text: policy }], requireVerdict: true };
}

/* ------------------------------ handler ------------------------------- */
export default async function handler(req, res) {
  if (req.method === "GET") return example(req, res);
  if (cors(req, res, "GET, POST")) return;
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });

  const raw = typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
  if (!raw) return res.status(400).json({ error: "Write a prompt first." });
  if (raw.length > MAX_PROMPT) return res.status(400).json({ error: `Keep the prompt under ${MAX_PROMPT} characters.` });
  const { error: unusable, ...own } = readPolicy(req.body);
  if (unusable) return res.status(400).json({ error: unusable });
  if (rateLimited(req)) return res.status(429).json({ error: "Too many runs. Wait a minute and try again." });

  try {
    return res.status(200).json(await demoRun({ prompt: raw, ...own }, countryOf(req)));
  } catch (e) {
    if (!(e instanceof CheckError)) throw e;
    const error =
      e.code === "allowance"
        ? "The live demo has reached its AI limit for new questions. Try again in a few minutes, or tomorrow. The ready-made examples above still work."
        : e.message;
    return res.status(e.status).json({ error });
  }
}
