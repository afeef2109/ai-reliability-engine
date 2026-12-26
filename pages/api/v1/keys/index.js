import { ApiError, bad, created, endpoint, needAdmin, needId } from "../../../../lib/api.js";
import { redact } from "../../../../lib/engine.js";
import { audit, createKey, listKeys, revokeKey } from "../../../../lib/store.js";

/*
  GET    /api/v1/keys                        the workspace's keys, without the keys themselves
  POST   /api/v1/keys  { "name": "my-bot" }  makes a key. It is shown only in this reply.
  DELETE /api/v1/keys/{id}                   switches a key off (also /api/v1/keys?id=...).
  Signed-in owners and admins only: a key cannot make or remove keys.
*/

export async function remove(req, _res, who) {
  needAdmin(who);
  const id = needId(req.query.id, "Key");
  if (!(await revokeKey(who.orgId, id))) throw new ApiError(404, "not_found", "No active key with that id.");
  await audit(who.orgId, who.userId, "key.revoked", id);
  return { ok: true };
}

export default endpoint("/api/v1/keys", {
  GET: async (_req, _res, who) => ({ keys: await listKeys(who.orgId) }),
  POST: async (req, _res, who) => {
    needAdmin(who);
    const name = typeof req.body?.name === "string" ? redact(req.body.name).clean.trim() : "";
    if (!name || name.length > 60) throw bad("Give the key a name of up to 60 characters.");
    const key = await createKey(who.orgId, who.userId, name);
    if (!key) throw bad("This workspace has 10 active keys. Switch one off first.", "too_many_keys");
    await audit(who.orgId, who.userId, "key.created", name);
    return created(key);
  },
  DELETE: remove
}, { keys: false });
