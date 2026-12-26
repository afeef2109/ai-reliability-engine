import { ApiError, endpoint, needAdmin, needId } from "../../../../lib/api.js";
import { audit, changeWebhook, deleteWebhook, getWebhook } from "../../../../lib/store.js";
import { deliver, secretFor } from "../../../../lib/webhooks.js";
import { readEvents } from "./index.js";

/*
  GET    /api/v1/webhooks/{id}   the signing secret
  POST   /api/v1/webhooks/{id}   sends a test event and says how it went
  PATCH  /api/v1/webhooks/{id}   { "events": [...] } changes what it listens to
  DELETE /api/v1/webhooks/{id}
*/

export const config = { maxDuration: 60 };

async function find(req, who) {
  needAdmin(who);
  const hook = await getWebhook(who.orgId, needId(req.query.id, "Webhook"));
  if (!hook) throw new ApiError(404, "not_found", "There is no webhook with that id.");
  return hook;
}

export default endpoint("/api/v1/webhooks/{id}", {
  GET: async (req, _res, who) => ({ secret: secretFor((await find(req, who)).id) }),
  POST: async (req, _res, who) => deliver({ hook: await find(req, who), orgId: who.orgId, event: "test", data: { message: "This is a test from Stable." } }),
  PATCH: async (req, _res, who) => {
    const hook = await find(req, who);
    const events = readEvents(req.body?.events);
    const changed = await changeWebhook(who.orgId, hook.id, events);
    await audit(who.orgId, who.userId, "webhook.changed", `${new URL(hook.url).host}: ${events.join(", ")}`);
    return changed;
  },
  DELETE: async (req, _res, who) => {
    const hook = await find(req, who);
    await deleteWebhook(who.orgId, hook.id);
    await audit(who.orgId, who.userId, "webhook.deleted", new URL(hook.url).host);
    return { ok: true };
  }
}, { keys: false });
