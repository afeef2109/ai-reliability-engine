import { sendAlert } from "./alerts.js";
import { addNotification, limits, listWebhooks, once, setAlert, usedOf, verdictsOf } from "./store.js";
import { provider } from "./providers.js";
import { COMPARE_DAYS, isAudit, rising } from "./trend.js";
import { deliver } from "./webhooks.js";

/*
  Tells a company what happened: on the dashboard, by webhook and, for wrong answers, by
  email. Runs after the customer has their reply, so nothing here can slow a check down.

  Each workspace chooses the events it sees on the dashboard, and each webhook has its own
  list. Only "answer.incorrect" carries the question and the answer (with personal data taken
  out), because the apps that use it today need them. The others carry ids and results.
*/

export const EVENTS = {
  "answer.incorrect": "An answer was wrong, made up or unsafe",
  "answer.corrected": "Stable supplied a corrected answer",
  "answer.blocked": "An answer was blocked",
  "answer.uncertain": "Stable could not confirm an answer",
  "check.failed": "A check could not be finished",
  "provider.failed": "An AI service failed",
  "webhook.failed": "A webhook could not be delivered",
  "usage.high": "Four fifths of a daily limit is used",
  "mistakes.rising": "An app's mistakes are rising"
};
// A webhook that does not work cannot be told so.
export const WEBHOOK_EVENTS = Object.keys(EVENTS).filter((e) => e !== "webhook.failed");
export const WRONG = ["IncorrectFact", "Hallucination", "UnsafeOutput"];
const BY_STATUS = { corrected: "answer.corrected", blocked: "answer.blocked", uncertain: "answer.uncertain" };

const seen = (settings, event) => settings.dashboard_alerts && settings.alert_events.includes(event);

async function send(who, settings, hooks, event, checkId, data) {
  await Promise.all(hooks.filter((h) => h.events.includes(event)).map(async (hook) => {
    const { ok } = await deliver({ hook, orgId: who.orgId, event, checkId, data });
    if (!ok) await raise({ who, settings, event: "webhook.failed", detail: new URL(hook.url).host });
  }));
}

/** Something that is not about one answer. Told once an hour for the same detail, or once a day. */
export async function raise({ who, settings, event, detail = null, per = "hour" }) {
  const hooks = event === "webhook.failed" ? [] : (await listWebhooks(who.orgId)).filter((h) => h.events.includes(event));
  if (!hooks.length && !seen(settings, event)) return;
  const at = per === "hour" ? `:${new Date().getUTCHours()}` : "";
  if (!(await once(`${who.orgId}:${event}:${detail || ""}${at}`))) return;
  await Promise.all([
    seen(settings, event) ? addNotification(who.orgId, { event, detail }) : null,
    send(who, settings, hooks, event, null, { detail })
  ]);
}

/** One finished check. "check" is the reply the customer got. */
export async function checkDone({ who, settings, check }) {
  if (isAudit(check.application_id)) return; // the person is looking at the report
  const wrong = WRONG.includes(check.issue);
  const events = [wrong && "answer.incorrect", BY_STATUS[check.status]].filter(Boolean);
  if (!events.length) return;
  const id = check.verification_id;
  const { verification_id, status, issue, confidence, application_id, model, created_at } = check;
  const brief = { verification: { verification_id, status, issue, confidence, application_id, model, created_at } };
  const hooks = await listWebhooks(who.orgId);
  await Promise.all([
    ...events.map((event) => (seen(settings, event) ? addNotification(who.orgId, { checkId: id, event, issue }) : null)),
    ...events.map((event) => send(who, settings, hooks, event, id, event === "answer.incorrect" ? { verification: check } : brief)),
    wrong && settings.email_alerts ? sendAlert({ orgId: who.orgId, userId: who.userId, checkId: id, app: who.app }).then((alert) => setAlert(id, alert)) : null
  ]);
}

/** After a mistake, whether that app now makes clearly more of them than in the week before. */
export async function trendDone({ who, settings, check }) {
  const app = check.application_id;
  if (!app || isAudit(app) || !["corrected", "blocked"].includes(check.verdict)) return;
  const wanted = seen(settings, "mistakes.rising") || (await listWebhooks(who.orgId)).some((h) => h.events.includes("mistakes.rising"));
  if (!wanted) return;
  if (rising(await verdictsOf(who.orgId, app, COMPARE_DAYS))) await raise({ who, settings, event: "mistakes.rising", detail: app, per: "day" });
}

/** AI services that failed during a check, and whether the check itself did. */
export async function callsDone({ who, settings, calls, failed = null }) {
  const bad = [...new Set(calls.filter((c) => !c.ok && c.kind !== "refused").map((c) => c.provider))];
  await Promise.all([
    ...bad.map((id) => raise({ who, settings, event: "provider.failed", detail: provider(id).name })),
    failed ? raise({ who, settings, event: "check.failed", detail: failed }) : null
  ]);
}

/** Warns before the daily limit stops the company's app. */
export async function usageDone({ who, settings, kind }) {
  const limit = limits()[kind];
  if ((await usedOf(`${who.orgId}:${kind}`)) >= limit * 0.8) {
    await raise({ who, settings, event: "usage.high", detail: `${kind === "answer" ? "Answer checks" : "Full checks"}: 80% of ${limit} a day`, per: "day" });
  }
}
