import { bad, endpoint, needAdmin } from "../../../lib/api.js";
import { redact } from "../../../lib/engine.js";
import { EVENTS } from "../../../lib/events.js";
import { allProviders } from "../../../lib/providers.js";
import { SETTINGS, audit, changeSettings, getWorkspace, renameWorkspace, settingsFor, workspacesOf } from "../../../lib/store.js";

/*
  GET   /api/v1/workspace   this workspace, its settings and the person's other workspaces
  PATCH /api/v1/workspace   { "name": "...", "settings": { "on_wrong": "block", ... } }
*/

const yesNo = [true, false];
const ALLOWED = {
  auto_fix: yesNo, block_made_up: yesNo, email_alerts: yesNo, dashboard_alerts: yesNo,
  on_wrong: ["correct", "block"], on_uncertain: ["warn", "block"],
  routing: ["fastest", "cheapest", "reliable"], retention_days: [null, 7, 30, 90, 365],
  verification_level: ["fast", "standard", "deep"], require_evidence: yesNo, free_ai: ["allow", "no_documents", "never"]
};
const LISTS = { provider_order: allProviders(), providers_off: allProviders(), alert_events: Object.keys(EVENTS) };
const valid = (k, v) => (Object.hasOwn(LISTS, k)
  ? Array.isArray(v) && new Set(v).size === v.length && v.every((x) => LISTS[k].includes(x))
  : SETTINGS.includes(k) && ALLOWED[k].includes(v));

async function show(who) {
  const mine = await workspacesOf(who.userId);
  const [settings, ...named] = await Promise.all([settingsFor(who.orgId), ...mine.map((m) => getWorkspace(m.organization_id))]);
  return {
    ...named.find((w) => w.id === who.orgId),
    role: who.role,
    settings,
    workspaces: named.map((w, i) => ({ id: w.id, name: w.name, role: mine[i].role }))
  };
}

export default endpoint("/api/v1/workspace", {
  GET: (_req, _res, who) => show(who),
  PATCH: async (req, _res, who) => {
    needAdmin(who);
    const { name, settings } = req.body || {};
    if (name !== undefined) {
      const clean = typeof name === "string" ? redact(name).clean.trim() : "";
      if (!clean || clean.length > 80) throw bad("Give the workspace a name of up to 80 characters.");
      await renameWorkspace(who.orgId, clean);
      await audit(who.orgId, who.userId, "workspace.renamed", clean);
    }
    if (settings !== undefined) {
      const change = Object.entries(settings && typeof settings === "object" ? settings : {});
      if (!change.length || change.some(([k, v]) => !valid(k, v))) throw bad("That setting is not valid.");
      await changeSettings(who.orgId, Object.fromEntries(change));
      await audit(who.orgId, who.userId, "settings.changed", change.map(([k, v]) => `${k}: ${v}`).join(", "));
    }
    return show(who);
  }
}, { keys: false });
