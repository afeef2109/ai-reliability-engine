import { cors } from "../../../lib/cors.js";
import { redact } from "../../../lib/engine.js";
import { createKey, isId, revokeKey, userFromToken } from "../../../lib/store.js";

/*
  POST   /api/v1/keys  { "name": "my-bot" }  makes a key. It is shown only in this reply.
  DELETE /api/v1/keys?id=...                 switches a key off.
  Signed-in people only: a customer key cannot make or remove keys.
*/

const fail = (res, status, code, error) => res.status(status).json({ error, code });

export default async function handler(req, res) {
  if (cors(req, res, "POST, DELETE")) return;
  if (!["POST", "DELETE"].includes(req.method)) return fail(res, 405, "method", "Use POST or DELETE.");
  try {
    const userId = await userFromToken((req.headers.authorization || "").match(/^Bearer\s+(\S+)$/i)?.[1]);
    if (!userId) return fail(res, 401, "unauthorized", "Sign in first.");

    if (req.method === "DELETE") {
      const id = req.query.id;
      if (!isId(id)) return fail(res, 400, "bad_request", "Key id is missing or not valid.");
      return (await revokeKey(userId, id)) ? res.status(200).json({ ok: true }) : fail(res, 404, "not_found", "No active key with that id.");
    }

    const name = typeof req.body?.name === "string" ? redact(req.body.name).clean.trim() : "";
    if (!name || name.length > 60) return fail(res, 400, "bad_request", "Give the key a name of up to 60 characters.");
    const key = await createKey(userId, name);
    return key ? res.status(201).json(key) : fail(res, 400, "too_many_keys", "You have 10 active keys. Switch one off first.");
  } catch (e) {
    console.error("keys: failed", { message: e?.message });
    return fail(res, 503, "unavailable", "Stable is not available right now. Try again in a moment.");
  }
}
