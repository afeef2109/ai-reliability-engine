import { bad, endpoint } from "../../../lib/api.js";
import { searchService } from "../../../lib/lookup.js";
import { catalogue, ready } from "../../../lib/router.js";
import { settingsFor, workspaceStats } from "../../../lib/store.js";

/*
  GET /api/v1/providers?days=7
  Every AI service Stable supports: whether it is connected, its state on this server, and
  how it did for this workspace. No keys: they are settings of the server and never leave it.
*/

const sum = (rows, k) => rows.reduce((n, r) => n + Number(r[k] || 0), 0);

export default endpoint("/api/v1/providers", {
  GET: async (req, _res, who) => {
    const days = req.query.days === undefined ? 7 : Number(req.query.days);
    if (!Number.isInteger(days) || days < 1 || days > 90) throw bad("\"days\" must be a whole number from 1 to 90.");
    const now = Date.now();
    const [settings, stats] = await Promise.all([
      settingsFor(who.orgId),
      workspaceStats(who.orgId, new Date(now - days * 86_400_000).toISOString(), new Date(now + 1000).toISOString())
    ]);
    const providers = catalogue().map((p) => {
      const rows = stats.providers.filter((r) => r.provider === p.provider);
      const requests = sum(rows, "calls");
      const ok = sum(rows, "ok");
      const main = rows.find((r) => r.typical_ms !== null); // the most used model comes first
      const known = rows.filter((r) => r.cost_usd !== null);
      return {
        ...p,
        enabled: !settings.providers_off.includes(p.provider),
        requests, failed: requests - ok,
        error_rate: requests ? (requests - ok) / requests : null,
        took_over: sum(rows, "fallbacks"),
        typical_ms: main ? Math.round(main.typical_ms) : null,
        tokens: sum(rows, "input_tokens") + sum(rows, "output_tokens"),
        cost_usd: known.length ? sum(known, "cost_usd") : null
      };
    });
    return {
      available: ready(settings.providers_off),
      web_search: searchService(),
      order: settings.provider_order,
      free_ai: settings.free_ai,
      period_days: days,
      providers
    };
  }
});
