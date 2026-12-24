import { bad, created, endpoint, needAdmin } from "../../../../lib/api.js";
import { audit, createWebhook, listWebhooks } from "../../../../lib/store.js";
import { readUrl, secretFor } from "../../../../lib/webhooks.js";

/* POST /api/v1/webhooks { "url": "https://..." }   the reply holds the signing secret */

const MAX = 5;

export default endpoint("/api/v1/webhooks", {
  POST: async (req, _res, who) => {
    needAdmin(who);
    const { url, error } = readUrl(req.body?.url);
    if (error) throw bad(error);
    const now = await listWebhooks(who.orgId);
    if (now.length >= MAX) throw bad(`A workspace can have ${MAX} webhooks. Delete one first.`, "too_many_webhooks");
    if (now.some((h) => h.url === url)) throw bad("That address is already on the list.", "duplicate");
    const hook = await createWebhook(who.orgId, url);
    await audit(who.orgId, who.userId, "webhook.created", new URL(url).host);
    return created({ ...hook, secret: secretFor(hook.id) });
  }
}, { keys: false });
