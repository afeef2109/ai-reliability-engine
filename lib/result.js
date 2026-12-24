/* The reply for one check. The same for a new check and one from the history. */

export const DECISION = { passed: "safe_to_show", corrected: "use_this_instead", unverified: "show_with_warning", blocked: "do_not_show" };

const EXPLAIN = {
  passed: "No problem was found.",
  corrected: "The answer was wrong, and the correction passed a check of its own.",
  unverified: "Part of the answer could not be confirmed.",
  blocked: "The answer should not be shown."
};

/** Takes a row of the "checks" table (or the same fields before saving). */
export function toReply(row, { id = row.id, saved = true } = {}) {
  return {
    // The names in the API documentation.
    verification_id: id,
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
