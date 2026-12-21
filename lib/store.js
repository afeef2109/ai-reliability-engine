import { createHash, randomBytes } from "node:crypto";

/*
  Accounts, customer keys, saved checks and daily limits, kept in Supabase.
  Uses the secret key, which bypasses row-level security: server only, and every
  query here must name the user it acts for.
*/

export const KEY_PREFIX = "stable_";
const MAX_KEYS = 10;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const configured = () => Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY);

export class StoreError extends Error {}

async function request(path, { method = "GET", body, headers = {} } = {}) {
  if (!configured()) throw new StoreError("not configured");
  try {
    return await fetch(`${process.env.SUPABASE_URL.replace(/\/$/, "")}${path}`, {
      method,
      headers: { apikey: process.env.SUPABASE_SECRET_KEY, "Content-Type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(6000)
    });
  } catch (e) {
    throw new StoreError(`unreachable: ${e?.message}`);
  }
}

async function rest(path, options) {
  const r = await request(`/rest/v1/${path}`, options);
  const text = await r.text();
  if (!r.ok) throw new StoreError(`${r.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

const returning = { Prefer: "return=representation" };
const hash = (key) => createHash("sha256").update(key).digest("hex");

/* ------------------------------ who is it ------------------------------ */
// Asks Supabase, so signed-out and deleted accounts stop working at once.
export async function userFromToken(token) {
  if (!token) return null;
  const r = await request("/auth/v1/user", { headers: { Authorization: `Bearer ${token}` } });
  if (r.status >= 500 || r.status === 429) throw new StoreError(`auth ${r.status}`);
  return r.ok ? (await r.json()).id || null : null;
}

export async function userFromKey(key) {
  const [row] = await rest(`api_keys?key_hash=eq.${hash(key)}&revoked_at=is.null&select=id,user_id,name`);
  if (!row) return null;
  // Nice to have, so a failure here must not stop the check.
  await rest(`api_keys?id=eq.${row.id}`, { method: "PATCH", body: { last_used_at: new Date().toISOString() } }).catch((e) =>
    console.error("store: last_used_at", { message: e?.message })
  );
  return { userId: row.user_id, keyId: row.id, app: row.name };
}

export async function userEmail(userId) {
  const r = await request(`/auth/v1/admin/users/${userId}`);
  if (!r.ok) throw new StoreError(`admin ${r.status}`);
  return (await r.json()).email || null;
}

// Which automations this person switched on. If they cannot be read the check still runs.
export async function rulesFor(userId) {
  const rows = await rest(`automations?user_id=eq.${userId}&select=auto_fix,block_made_up`).catch((e) => {
    console.error("store: rules", { message: e?.message });
    return [];
  });
  return rows[0] || { auto_fix: false, block_made_up: false };
}

/* -------------------------------- limits ------------------------------- */
// "ok", "user_limit" or "total_limit".
export const reserve = (scope, limit, units, totalLimit) =>
  rest("rpc/reserve_usage", { method: "POST", body: { p_scope: scope, p_limit: limit, p_units: units, p_total_limit: totalLimit } });

export const release = (scope, units) =>
  rest("rpc/release_usage", { method: "POST", body: { p_scope: scope, p_units: units } }).catch((e) =>
    console.error("store: release failed", { message: e?.message })
  );

const setting = (name, fallback) => {
  const n = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};
export const limits = () => ({
  full: setting("STABLE_FULL_DAILY", 20),
  answer: setting("STABLE_ANSWER_DAILY", 100),
  fix: setting("STABLE_FIX_DAILY", 30), // tries, up to two per answer
  email: setting("STABLE_EMAIL_DAILY", 5),
  demo: setting("STABLE_DEMO_DAILY_CHECKS", 60),
  total: setting("STABLE_TOTAL_DAILY_CALLS", 900) // model calls per day, everyone together
});
export const UNITS = { full: 4, answer: 1, fix: 2 }; // model calls per check, or per try at a fix

/* ---------------------------- checks and keys --------------------------- */
export async function saveCheck(row) {
  const [saved] = await rest("checks?select=id,created_at", { method: "POST", body: row, headers: returning });
  return saved;
}

// Returns the new key once, or null when the person already has the maximum.
export async function createKey(userId, name) {
  const active = await rest(`api_keys?user_id=eq.${userId}&revoked_at=is.null&select=id`);
  if (active.length >= MAX_KEYS) return null;
  const key = KEY_PREFIX + randomBytes(32).toString("base64url");
  const [row] = await rest("api_keys?select=id,name,prefix,created_at", {
    method: "POST",
    body: { user_id: userId, name, prefix: key.slice(0, KEY_PREFIX.length + 4), key_hash: hash(key) },
    headers: returning
  });
  return { ...row, key };
}

export const isId = (id) => typeof id === "string" && UUID.test(id);

// True when an active key of this person was switched off.
export async function revokeKey(userId, id) {
  const done = await rest(`api_keys?id=eq.${id}&user_id=eq.${userId}&revoked_at=is.null&select=id`, {
    method: "PATCH",
    body: { revoked_at: new Date().toISOString() },
    headers: returning
  });
  return done.length > 0;
}
