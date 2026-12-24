import { sendAlert } from "./alerts.js";
import { addNotification, listWebhooks, setAlert } from "./store.js";
import { deliver } from "./webhooks.js";

/* Tells the company when its AI gave a wrong answer: on the dashboard, by webhook and by
   email. Runs after the customer has their reply. */

export const WRONG = ["IncorrectFact", "Hallucination", "UnsafeOutput"];

export async function notify({ who, settings, check }) {
  const [hooks] = await Promise.all([
    listWebhooks(who.orgId),
    settings.dashboard_alerts ? addNotification(who.orgId, check.verification_id, check.issue) : null
  ]);
  await Promise.all([
    ...hooks.map((hook) => deliver({ hook, orgId: who.orgId, event: "answer.incorrect", checkId: check.verification_id, data: { verification: check } })),
    settings.email_alerts
      ? sendAlert({ orgId: who.orgId, userId: who.userId, checkId: check.verification_id, app: who.app }).then((alert) => setAlert(check.verification_id, alert))
      : null
  ]);
}
