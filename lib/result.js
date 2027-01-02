/* The reply for one check. The same for a new check and one from the history. */

/** passed, corrected, blocked or uncertain. */
export function statusOf(row) {
  if (row.verdict === "unverified") return "uncertain";
  // Wrong, but the replacement could not be confirmed. Nothing is shown, and Stable does not
  // pretend to know the right answer. Something made up has no right version to look for, so
  // that is simply blocked. The history filter in store.js follows the same rule.
  return row.verdict === "blocked" && row.correction_checked === false && row.issue !== "Hallucination" ? "uncertain" : row.verdict;
}

const stanceOf = (c) => (c.disagreement ? "disputed" : ["contradicted", "doubtful"].includes(c.status) ? "contradicts" : "supports");
const item = (claim, stance, confidence, quote, s) => ({
  claim, stance, title: s.title, url: s.url || null, excerpt: quote, source_type: s.type || null, authority: s.authority || null,
  date: s.date || null, retrieved_at: s.retrieved_at || null, confidence: confidence || null
});
/** Each line of a source that says something about a claim. */
const evidenceItems = (claims) =>
  (claims || []).filter((c) => c.quote && c.source).flatMap((c) => [
    item(c.text, stanceOf(c), c.confidence, c.quote, c.source),
    ...(c.disagreement ? [item(c.text, "disputed", c.confidence, c.disagreement.quote, c.disagreement.source)] : [])
  ]);

function noteOf(row) {
  if (row.details?.complete === false) return "The second opinion could not be done, so this check is not complete.";
  if (row.issue === "NoAnswer" && row.verdict === "passed") return "It can be shown, but it does not answer the question.";
  if (statusOf(row) === "uncertain" && row.show === null) return "The answer is wrong, but no correction could be confirmed.";
  if (row.verdict === "blocked" && row.correction_checked === false) return "The answer looks made up, so nothing is shown.";
  if (row.verdict === "passed" && ["none", "partly"].includes(row.evidence)) return "No mistake was found, but no source confirms all of it.";
  return null;
}

export const DECISION = { passed: "safe_to_show", corrected: "use_this_instead", unverified: "show_with_warning", blocked: "do_not_show" };

const EXPLAIN = {
  passed: "No problem was found.",
  corrected: "The answer was not good enough, and the correction passed a check of its own.",
  unverified: "Part of the answer could not be confirmed.",
  blocked: "The answer should not be shown."
};

/** Takes a row of the "checks" table (or the same fields before saving). */
export function toReply(row, { id = row.id, saved = true } = {}) {
  return {
    // The names in the API documentation.
    verification_id: id,
    status: statusOf(row),
    // True only when a source proves what is shown, not when an AI merely agrees.
    verified: (row.verdict === "passed" && row.evidence === "confirmed") || (row.verdict === "corrected" && row.correction_from === "source" && row.correction_checked === true),
    complete: row.details?.complete !== false,
    note: noteOf(row),
    verification_level: row.verification_level || "standard",
    application_id: row.application_id || null,
    corrections: row.verdict === "corrected"
      ? [{ original: row.outputs[0], corrected: row.show, source: row.correction_from, verified: row.correction_checked === true }] : [],
    evidence_items: evidenceItems(row.claims),
    checked_against: row.details?.checked_against || null,
    model_usage: row.details?.calls || [],
    latency_ms: row.time_ms,
    created_at: row.created_at,
    decision: DECISION[row.verdict],
    original_answer: row.kind === "answer" ? row.outputs[0] : null,
    corrected_answer: row.verdict === "corrected" ? row.show : null,
    final_answer: row.show,
    confidence: row.score,
    explanation: row.reason || EXPLAIN[row.verdict],
    processing_time_ms: row.time_ms,
    model: row.answer_model,
    // The first version of the API. Apps already use these.
    id: saved ? id : null,
    saved,
    safe_to_show: row.show !== null,
    kind: row.kind,
    verdict: row.verdict,
    issue: row.issue,
    show: row.show,
    reason: row.reason,
    highlight: row.highlight,
    score: row.score,
    label: row.label,
    agreement: row.agreement,
    sources: row.sources,
    evidence: row.evidence,
    claims: row.claims,
    correction_from: row.correction_from,
    correction_checked: row.correction_checked,
    second_opinion: row.second_opinion,
    judged_by: row.provider && { provider: row.provider, model: row.eval_model },
    removed: row.removed,
    time_ms: row.time_ms,
    cached: row.cached,
    auto_fix: row.auto_fix,
    alert: row.alert
  };
}
