import { ApiError, bad, endpoint, secondsToReset } from "../../../lib/api.js";
import { background } from "../../../lib/background.js";
import { CheckError } from "../../../lib/engine.js";
import { MAX_DOCUMENT_CHARS } from "../../../lib/evidence.js";
import { writeQuestions } from "../../../lib/questions.js";
import { servicesFor } from "../../../lib/services.js";
import { UNITS, addModelCalls, limits, release, reserve, settingsFor } from "../../../lib/store.js";

/*
  POST /api/v1/questions   { "text": "...", "allow_free_ai": true }
  Up to ten questions to try on a chatbot, each with an answer in the text. Nothing is saved.
  Counts as one answer check. For signed-in people.
*/
async function write(req, _res, who) {
  const { text, allow_free_ai: allowFree } = req.body && typeof req.body === "object" ? req.body : {};
  if (typeof text !== "string" || !text.trim()) throw bad("\"text\" is required: the rules, prices or policies to ask about.");
  if (text.length > MAX_DOCUMENT_CHARS) throw bad(`Keep the text under ${MAX_DOCUMENT_CHARS} characters.`, "too_long");
  const settings = await settingsFor(who.orgId);
  const leaveOut = servicesFor(req, who, settings, { allowFree: allowFree === true }, [text]);

  const max = limits();
  const scope = `${who.orgId}:answer`;
  const place = await reserve(scope, max.answer, UNITS.answer, max.total);
  if (place === "user_limit") throw new ApiError(429, "daily_limit", `You have used today's ${max.answer} answer checks. The limit resets at midnight UTC.`, { "Retry-After": String(secondsToReset()) });
  if (place !== "ok") throw new ApiError(503, "allowance", "Stable's shared AI allowance for today is used up. It resets at midnight UTC.");
  try {
    const { questions, calls } = await writeQuestions({ text, leaveOut, prefer: settings.provider_order, routing: settings.routing });
    background(() => addModelCalls(who.orgId, calls));
    return { questions };
  } catch (e) {
    await release(scope, UNITS.answer);
    if (!(e instanceof CheckError)) throw e;
    if (e.calls.length) background(() => addModelCalls(who.orgId, e.calls));
    throw new ApiError(e.status, e.code, e.message);
  }
}

export default endpoint("/api/v1/questions", { POST: write }, { keys: false });
