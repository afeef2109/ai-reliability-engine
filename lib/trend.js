// Monitor's one rule: are an app's mistakes rising? The website's Monitor page uses the same
// numbers (src/app/monitor.ts there), so the page and the warning agree.
const DAY = 86_400_000;
export const COMPARE_DAYS = 8; // the last day, and the week before it
const MIN_ANSWERS = 5; // in each period: with fewer, one answer changes everything
const MIN_MISTAKES = 3;
const RISE = 0.2; // 20 points, such as from 10% to 30%

/** A question left unanswered is not a mistake, even when Stable had the answer. */
export const isMistake = (r) => ["corrected", "blocked"].includes(r.verdict) && r.issue !== "NoAnswer";
const mistakes = (rows) => rows.filter(isMistake).length;

/** "rows" are checks with a verdict, an issue and a created_at. */
export function rising(rows, now = Date.now()) {
  const age = (r) => now - Date.parse(r.created_at);
  const last = rows.filter((r) => age(r) < DAY);
  const before = rows.filter((r) => age(r) >= DAY && age(r) < COMPARE_DAYS * DAY);
  if (last.length < MIN_ANSWERS || before.length < MIN_ANSWERS || mistakes(last) < MIN_MISTAKES) return false;
  return mistakes(last) / last.length - mistakes(before) / before.length >= RISE;
}

/** Stable Audit names its checks this way. They are a person's test, not an app in use. */
export const isAudit = (applicationId) => typeof applicationId === "string" && applicationId.startsWith("audit:");
