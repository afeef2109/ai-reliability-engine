import { bad, created, endpoint, needAdmin } from "../../../../lib/api.js";
import { audit, createWebhook, listWebhooks } from "../../../../lib/store.js";
import { EVENTS, WEBHOOK_EVENTS } from "../../../../lib/events.js";
import { readUrl, secretFor } from "../../../../lib/webhooks.js";

/*
  GET  /api/v1/webhooks   the workspace's webhooks, and the events they can listen to
  POST /api/v1/webhooks   { "url": "https://...", "events": ["answer.incorrect"] }
                          the reply holds the signing secret. Without "events" it gets wrong answers
*/

const MAX = 5;

export function readEvents(list) {
  if (!Array.isArray(list) || !list.length || new Set(list).size !== list.length || list.some((e) => !WEBHOOK_EVENTS.includes(e))) {
    throw bad(`"events" must be a list with one or more of: ${WEBHOOK_EVENTS.join(", ")}.`);
  }
  return list;
}

export default endpoint("/api/v1/webhooks", {
  GET: async (_req, _res, who) => {
    needAdmin(who);
    return { webhooks: await listWebhooks(who.orgId), events: WEBHOOK_EVENTS, about: EVENTS };
  },
  POST: async (req, _res, who) => {
    needAdmin(who);
    const { url, error } = readUrl(req.body?.url);
    if (error) throw bad(error);
    const events = req.body.events === undefined ? null : readEvents(req.body.events);
    const now = await listWebhooks(who.orgId);
    if (now.length >= MAX) throw bad(`A workspace can have ${MAX} webhooks. Delete one first.`, "too_many_webhooks");
    if (now.some((h) => h.url === url)) throw bad("That address is already on the list.", "duplicate");
    const hook = await createWebhook(who.orgId, url, events);
    await audit(who.orgId, who.userId, "webhook.created", new URL(url).host);
    return created({ ...hook, secret: secretFor(hook.id) });
  }
}, { keys: false });
