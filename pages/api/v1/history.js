import { bad, endpoint } from "../../../lib/api.js";
import { STATUSES, listChecks } from "../../../lib/store.js";
import { toReply } from "../../../lib/result.js";

/*
  GET /api/v1/history   this workspace's checks, newest first
    ?limit=20            1 to 100
    &cursor=...          "next_cursor" of the page before
    &status=passed       passed, corrected, blocked or uncertain
    &q=refund            words in the question
    &application_id=...  as sent with the check
    &from=2026-12-01&to=2026-12-31   days or times; "to" is not included
*/

const TIME = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:\d{2}))?$/;
function time(query, name) {
  const v = query[name];
  if (v === undefined) return null;
  if (typeof v !== "string" || !TIME.test(v) || Number.isNaN(Date.parse(v))) throw bad(`"${name}" is not a valid ${name === "cursor" ? "cursor" : "date"}.`);
  return v;
}
function text(query, name, most) {
  const v = query[name];
  if (v === undefined || v === "") return null;
  if (typeof v !== "string" || v.length > most) throw bad(`"${name}" must be text of up to ${most} characters.`);
  return v;
}

export default endpoint("/api/v1/history", {
  GET: async ({ query }, _res, who) => {
    const limit = query.limit === undefined ? 20 : Number(query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw bad("\"limit\" must be a whole number from 1 to 100.");
    if (query.status !== undefined && !STATUSES.includes(query.status)) throw bad(`"status" must be one of: ${STATUSES.join(", ")}.`);
    const rows = await listChecks(who.orgId, {
      limit: limit + 1, // one more, to know whether there is another page
      before: time(query, "cursor"), from: time(query, "from"), to: time(query, "to"),
      status: query.status, q: text(query, "q", 100), applicationId: text(query, "application_id", 100)
    });
    const page = rows.slice(0, limit);
    return {
      verifications: page.map((row) => ({ ...toReply(row), question: row.prompt })),
      next_cursor: rows.length > limit ? page.at(-1).created_at : null
    };
  }
});
