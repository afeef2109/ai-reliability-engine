import { createHash, randomBytes } from "node:crypto";
import { MAX_DOCUMENTS } from "./evidence.js";

/*
  Accounts, customer keys, saved checks and daily limits, kept in Supabase.
  Uses the secret key, which bypasses row-level security: server only, and every
  query here must name the workspace (or person) it acts for.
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
  const [row] = await rest(`api_keys?key_hash=eq.${hash(key)}&revoked_at=is.null&select=id,user_id,name,organization_id`);
  if (!row) return null;
  // Nice to have, so a failure here must not stop the check.
  await rest(`api_keys?id=eq.${row.id}`, { method: "PATCH", body: { last_used_at: new Date().toISOString() } }).catch((e) =>
    console.error("store: last_used_at", { message: e?.message })
  );
  return { userId: row.user_id, orgId: row.organization_id, role: null, keyId: row.id, app: row.name };
}

/** The person's workspaces, oldest first. Makes the first one when there is none. */
export async function workspacesOf(userId) {
  const list = () => rest(`organization_members?user_id=eq.${userId}&select=organization_id,role&order=created_at.asc,organization_id.asc`);
  let rows = await list();
  if (!rows.length) {
    await rest("rpc/ensure_workspace", { method: "POST", body: { p_user: userId } });
    rows = await list();
  }
  return rows;
}

export async function userEmail(userId) {
  const r = await request(`/auth/v1/admin/users/${userId}`);
  if (!r.ok) throw new StoreError(`admin ${r.status}`);
  return (await r.json()).email || null;
}

const DEFAULTS = {
  auto_fix: false, block_made_up: false, on_wrong: "correct", on_uncertain: "warn",
  email_alerts: false, dashboard_alerts: true, routing: "fastest", retention_days: null
};
export const SETTINGS = Object.keys(DEFAULTS);
// What this company wants Stable to do. If it cannot be read the check stops: guessing
// could show an answer the company asked to block.
export async function settingsFor(orgId) {
  const [row] = await rest(`organization_settings?organization_id=eq.${orgId}&select=${SETTINGS.join(",")}`);
  return row || DEFAULTS;
}
export async function changeSettings(orgId, change) {
  const [row] = await rest(`organization_settings?organization_id=eq.${orgId}&select=${SETTINGS.join(",")}`, { method: "PATCH", body: change, headers: returning });
  return row;
}

// The company's own documents. If they cannot be read the check stops: judging without
// them would call the company's real rules unconfirmed.
export async function documentsFor(orgId) {
  const rows = await rest(`documents?organization_id=eq.${orgId}&select=title,content&order=created_at.desc&limit=${MAX_DOCUMENTS}`);
  return rows.map((d) => ({ title: d.title, text: d.content }));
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
  extra: setting("STABLE_EXTRA_DAILY", 100), // second opinions and checks of corrections
  email: setting("STABLE_EMAIL_DAILY", 5),
  minute: setting("STABLE_MINUTE_LIMIT", 60), // API requests a minute for each key or person
  demo: setting("STABLE_DEMO_DAILY_CHECKS", 60),
  total: setting("STABLE_TOTAL_DAILY_CALLS", 900) // model calls per day, everyone together
});
export const UNITS = { full: 4, answer: 1, fix: 2, extra: 1 }; // model calls per check, or per try at a fix

/* ---------------------------- checks and keys --------------------------- */
export async function saveCheck(row) {
  const [saved] = await rest("checks?select=id,created_at", { method: "POST", body: row, headers: returning });
  return saved;
}

export const CHECK_FIELDS =
  "id,created_at,kind,prompt,outputs,verdict,issue,show,reason,highlight,score,label,agreement,sources,evidence,claims,correction_from,correction_checked,second_opinion,removed,time_ms,auto_fix,alert,source,app,answer_model,provider,eval_model,cached";
export async function getCheck(orgId, id) {
  const [row] = await rest(`checks?id=eq.${id}&organization_id=eq.${orgId}&select=${CHECK_FIELDS}`);
  return row || null;
}
/** The same check done in the last day for this workspace, or null. */
export async function sameCheck(orgId, cacheKey) {
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const [row] = await rest(`checks?organization_id=eq.${orgId}&cache_key=eq.${cacheKey}&created_at=gte.${since}&cached=eq.false&select=${CHECK_FIELDS}&order=created_at.desc&limit=1`);
  return row || null;
}
export const setAlert = (id, alert) => rest(`checks?id=eq.${id}`, { method: "PATCH", body: { alert } });

// Returns the new key once, or null when the workspace already has the maximum.
export async function createKey(orgId, userId, name) {
  const active = await rest(`api_keys?organization_id=eq.${orgId}&revoked_at=is.null&select=id`);
  if (active.length >= MAX_KEYS) return null;
  const key = KEY_PREFIX + randomBytes(32).toString("base64url");
  const [row] = await rest("api_keys?select=id,name,prefix,created_at", {
    method: "POST",
    body: { organization_id: orgId, user_id: userId, name, prefix: key.slice(0, KEY_PREFIX.length + 4), key_hash: hash(key) },
    headers: returning
  });
  return { ...row, key };
}

export const isId = (id) => typeof id === "string" && UUID.test(id);

// True when an active key of this workspace was switched off.
export async function revokeKey(orgId, id) {
  const done = await rest(`api_keys?id=eq.${id}&organization_id=eq.${orgId}&revoked_at=is.null&select=id`, {
    method: "PATCH",
    body: { revoked_at: new Date().toISOString() },
    headers: returning
  });
  return done.length > 0;
}

/* ------------------------------ workspaces ----------------------------- */
export const getWorkspace = async (orgId) => (await rest(`organizations?id=eq.${orgId}&select=id,name,created_at`))[0] || null;
export const renameWorkspace = (orgId, name) => rest(`organizations?id=eq.${orgId}`, { method: "PATCH", body: { name } });

/** A link that lets one person join. Only its hash is kept. */
export async function createInvitation(orgId, userId, role) {
  const token = randomBytes(24).toString("base64url");
  const [row] = await rest("organization_invitations?select=id,role,expires_at", {
    method: "POST",
    body: { organization_id: orgId, role, token_hash: hash(token), created_by: userId },
    headers: returning
  });
  return { ...row, token };
}
export async function acceptInvitation(token, userId) {
  return rest("rpc/accept_invitation", { method: "POST", body: { p_token_hash: hash(token), p_user: userId, p_email: await userEmail(userId) } });
}
export const cancelInvitation = (orgId, id) => rest(`organization_invitations?id=eq.${id}&organization_id=eq.${orgId}`, { method: "DELETE" });
export const changeMember = (orgId, userId, role) =>
  rest("rpc/change_member", { method: "POST", body: { p_organization: orgId, p_user: userId, p_role: role } });

export async function memberRole(orgId, userId) {
  const [row] = await rest(`organization_members?organization_id=eq.${orgId}&user_id=eq.${userId}&select=role`);
  return row?.role || null;
}

/* ------------------------------- webhooks ------------------------------ */
export const listWebhooks = (orgId) => rest(`webhooks?organization_id=eq.${orgId}&active=eq.true&select=id,url`);
export async function createWebhook(orgId, url) {
  const [row] = await rest("webhooks?select=id,url,active,created_at", { method: "POST", body: { organization_id: orgId, url }, headers: returning });
  return row;
}
export async function getWebhook(orgId, id) {
  const [row] = await rest(`webhooks?id=eq.${id}&organization_id=eq.${orgId}&select=id,url`);
  return row || null;
}
export const deleteWebhook = (orgId, id) => rest(`webhooks?id=eq.${id}&organization_id=eq.${orgId}`, { method: "DELETE" });

/* --------------------------------- logs -------------------------------- */
const insert = (table, body) => rest(table, { method: "POST", body });
export const addNotification = (orgId, checkId, issue) => insert("notifications", { organization_id: orgId, check_id: checkId, issue });
export const addDelivery = (row) => insert("webhook_deliveries", row);
// "orgId" is null for the public demo.
export const addModelCalls = (orgId, calls) => Promise.all(calls.map((c) => insert("model_calls", { organization_id: orgId, ...c })));
export const addRequestLog = (row) => insert("request_logs", row);
export const audit = (orgId, actor, action, detail = null) =>
  insert("audit_logs", { organization_id: orgId, actor, action, detail }).catch((e) => console.error("store: audit", { message: e?.message }));

export const takeRate = (scope, limit) => rest("rpc/take_rate", { method: "POST", body: { p_scope: scope, p_limit: limit } });
export const routerStats = () => rest("rpc/router_stats", { method: "POST", body: {} });
export const tidy = (orgId) => rest("rpc/tidy_workspace", { method: "POST", body: { p_organization: orgId } });
export const workspaceStats = (orgId, from, to) =>
  rest("rpc/workspace_stats", { method: "POST", body: { p_organization: orgId, p_from: from, p_to: to } });
export async function usedToday(orgId) {
  const day = new Date().toISOString().slice(0, 10);
  const kinds = ["answer", "full", "fix", "extra", "email"];
  const rows = await Promise.all(kinds.map((k) => rest(`daily_usage?day=eq.${day}&scope=eq.${orgId}:${k}&select=used`)));
  return Object.fromEntries(kinds.map((k, i) => [k, rows[i][0]?.used || 0]));
}
/** True when the database answers. */
export const databaseWorks = () => rest("daily_usage?select=day&limit=1").then(() => true, () => false);
