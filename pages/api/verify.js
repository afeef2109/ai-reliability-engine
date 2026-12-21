import { runCheck, CheckError } from "../../lib/engine.js";
import { cors } from "../../lib/cors.js";
import { UNITS, configured, limits, release, reserve } from "../../lib/store.js";

// The public demo on the website. No sign-in, short prompts, nothing is saved.

export const config = { maxDuration: 60 };

const MAX_PROMPT = 400;

/* ----------------------------- rate limit ----------------------------- */
// Best effort: per server instance, 6 requests per IP per minute.
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > 6;
}

/* ------------------------------ handler ------------------------------- */
export default async function handler(req, res) {
  if (cors(req, res, "POST")) return;
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });

  const raw = typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
  if (!raw) return res.status(400).json({ error: "Write a prompt first." });
  if (raw.length > MAX_PROMPT) return res.status(400).json({ error: `Keep the prompt under ${MAX_PROMPT} characters.` });
  const ip = (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket?.remoteAddress || "unknown";
  if (rateLimited(ip)) return res.status(429).json({ error: "Too many runs. Wait a minute and try again." });

  // The demo shares the daily AI budget with customers and has its own limit in it.
  // If the database is missing or down, the demo still runs.
  let reserved = false;
  const beforeModels = async () => {
    if (!configured()) return;
    const max = limits();
    const place = await reserve("demo", max.demo, UNITS.full, max.total).catch((e) => {
      console.error("verify: usage not counted", { message: e?.message });
      return null;
    });
    reserved = place === "ok";
    if (place === "user_limit" || place === "total_limit") throw new CheckError(503, "allowance", "used up");
  };

  try {
    return res.status(200).json(await runCheck({ prompt: raw, beforeModels }));
  } catch (e) {
    if (reserved) await release("demo", UNITS.full);
    if (!(e instanceof CheckError)) throw e;
    const error =
      e.code === "allowance"
        ? "The live demo has used today's AI allowance. It resets daily, so please try again later. Prompt injection, Unsafe request and Agent delegation still work now, because they are stopped by rules before any model call."
        : e.message;
    return res.status(e.status).json({ error });
  }
}
