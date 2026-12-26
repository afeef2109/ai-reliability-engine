import { cors } from "./cors.js";
import { background } from "./background.js";
import { KEY_PREFIX, StoreError, UpdateNeeded, addRequestLog, isId, limits, takeRate, userFromKey, userFromToken, workspacesOf } from "./store.js";

/* What every address under /api/v1 shares: who is asking, for which workspace, how often,
   and what a refusal looks like: { "error": "words for a person", "code": "for_a_program" }. */

export class ApiError extends Error {
  constructor(status, code, message, headers = {}) {
    super(message);
    Object.assign(this, { status, code, headers });
  }
}
export const bad = (message, code = "bad_request") => new ApiError(400, code, message);

/** A reply for something new. */
class Created {
  constructor(body) {
    this.body = body;
  }
}
export const created = (body) => new Created(body);

export function secondsToReset() {
  const now = new Date();
  return Math.ceil((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now) / 1000);
}

// A key belongs to one workspace. A signed-in person may name one of theirs.
async function whoIs(req) {
  const token = (req.headers.authorization || "").match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) return null;
  if (token.startsWith(KEY_PREFIX)) return userFromKey(token);
  const userId = await userFromToken(token);
  if (!userId) return null;
  const mine = await workspacesOf(userId);
  const wanted = req.headers["x-stable-workspace"];
  const place = wanted ? mine.find((m) => m.organization_id === wanted) : mine[0];
  if (!place) throw new ApiError(403, "forbidden", "You are not in that workspace.");
  return { userId, orgId: place.organization_id, role: place.role, keyId: null, app: null };
}

export function needAdmin(who) {
  if (!["owner", "admin"].includes(who.role)) throw new ApiError(403, "forbidden", "Only an owner or admin of this workspace can do this.");
}
export function needId(id, what) {
  if (!isId(id)) throw bad(`${what} id is missing or not valid.`);
  return id;
}

/**
 * Makes a handler. "actions" has one function per method: (req, res, who) => reply body.
 *   keys   false: signed-in people only
 */
export function endpoint(path, actions, { keys = true } = {}) {
  const methods = Object.keys(actions);
  return async function handler(req, res) {
    if (cors(req, res, methods.join(", "))) return;
    const started = Date.now();
    let who = null;
    let status = 200;
    let code = null;
    res.setHeader("Cache-Control", "no-store");
    try {
      const action = actions[req.method];
      if (!action) throw new ApiError(405, "method", `Use ${methods.join(" or ")}.`);
      who = await whoIs(req);
      if (!who || (who.keyId && !keys)) {
        who = null;
        throw new ApiError(401, "unauthorized", keys ? "Sign in, or send a valid Stable key." : "Sign in first.");
      }
      if (!(await takeRate(who.keyId || who.userId, limits().minute))) {
        throw new ApiError(429, "rate_limit", `Too many requests. The limit is ${limits().minute} a minute.`, { "Retry-After": "60" });
      }
      const reply = await action(req, res, who);
      status = reply instanceof Created ? 201 : 200;
      return res.status(status).json(reply instanceof Created ? reply.body : reply);
    } catch (e) {
      const known = e instanceof ApiError ? e
        : e instanceof UpdateNeeded ? new ApiError(503, "update_needed", "This needs the newest version of the database. The person who runs Stable has to run supabase/reliability.sql first.")
        : e instanceof StoreError ? new ApiError(503, "unavailable", "Stable is not available right now. Try again in a moment.")
        : new ApiError(500, "error", "Something went wrong on our side. Try again.");
      if (known !== e) console.error(`${path}: failed`, { message: e?.message });
      ({ status, code } = known);
      for (const [k, v] of Object.entries(known.headers)) res.setHeader(k, v);
      return res.status(status).json({ error: known.message, code });
    } finally {
      // What developers see under "Request logs". Only their app's requests, never the texts.
      if (who?.keyId) {
        const row = { organization_id: who.orgId, api_key_id: who.keyId, method: req.method, path, status, code, time_ms: Date.now() - started };
        background(() => addRequestLog(row));
      }
    }
  };
}
