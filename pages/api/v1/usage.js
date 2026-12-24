import { bad, endpoint, secondsToReset } from "../../../lib/api.js";
import { limits, usedToday, workspaceStats } from "../../../lib/store.js";

/* GET /api/v1/usage?days=30   today's limits, and totals for up to 90 days */

export default endpoint("/api/v1/usage", {
  GET: async (req, _res, who) => {
    const days = req.query.days === undefined ? 30 : Number(req.query.days);
    if (!Number.isInteger(days) || days < 1 || days > 90) throw bad("\"days\" must be a whole number from 1 to 90.");
    const now = Date.now();
    const [used, totals] = await Promise.all([
      usedToday(who.orgId),
      workspaceStats(who.orgId, new Date(now - days * 86_400_000).toISOString(), new Date(now + 1000).toISOString())
    ]);
    const max = limits();
    return {
      organization_id: who.orgId,
      today: Object.fromEntries(Object.entries(used).map(([k, n]) => [k, { used: n, limit: max[k] }])),
      resets_in_seconds: secondsToReset(),
      requests_per_minute: max.minute,
      period_days: days,
      totals
    };
  }
});
