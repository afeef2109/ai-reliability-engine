import { digits, noThe, numberWords, plainLetters } from "./arabic.js";
import { describe, rate } from "./sources.js";

/*
  Evidence for single answers.

  The evaluator lists the answer's claims and, for each, copies the line of a source
  that proves or disproves it. Its word is not enough: a claim counts as supported or
  contradicted only when that line really is in the source, and every number in a
  supported claim is in the line too. What is left is reported as unconfirmed.

  Each claim also gets one of six classes:
    SUPPORTED              a source proves it
    CONTRADICTED           a source says something that cannot be true at the same time
    OUTDATED               a source shows it was true once and is not any more
    INSUFFICIENT_EVIDENCE  no good source, or good sources disagree. This is not "false"
    UNVERIFIABLE           nobody could check it, such as a prediction
    NOT_A_FACTUAL_CLAIM    an opinion or advice
*/

export const MAX_DOCUMENTS = 10;
export const MAX_DOCUMENT_CHARS = 20_000;
const CHUNK = 700;
const ROOM = 6_000; // characters of the company's documents one check may read
const MAX_CLAIMS = 10;

/* ----------------------------- finding it ----------------------------- */
const COMMON = new Set("a an and are as at be been but by can did do does for from had has have how i if in is it its me my no not of on or our please so that the their there they this to us was we were what when where which who why will with you your".split(" "));
// The first five letters stand for the word, so "refund", "refunds" and "refunded" match.
const terms = (text) =>
  new Set((digits(plainLetters(text.toLowerCase())).match(/[\p{L}\p{N}]+/gu) || []).filter((w) => !COMMON.has(w)).map((w) => noThe(w).slice(0, 5)));

// Pieces of a document, cut between paragraphs, or between sentences when one is long.
function pieces({ title, text }) {
  const parts = text
    .split(/\n\s*\n/)
    .flatMap((p) => (p.length <= CHUNK ? [p] : p.match(/[^.!?\n]+(?:[.!?]+|\n|$)\s*/g) || [p]))
    .flatMap((p) => p.match(new RegExp(`[\\s\\S]{1,${CHUNK}}`, "g")) || []);
  const out = [];
  for (const p of parts) {
    const last = out.at(-1);
    if (last !== undefined && last.length + p.length < CHUNK) out[out.length - 1] = `${last}\n${p}`;
    else if (p.trim()) out.push(p);
  }
  return out.map((extract) => rate({ title, extract: extract.trim(), url: null, type: "company_document" }));
}

/** The parts of the company's documents that matter for this question and answer. */
export function passages(documents, prompt, answer) {
  const all = documents.flatMap(pieces);
  if (all.reduce((n, p) => n + p.extract.length, 0) <= ROOM) return all;
  const words = all.map((p) => terms(`${p.title} ${p.extract}`));
  const weight = new Map();
  for (const t of terms(`${prompt} ${answer}`)) {
    const n = words.filter((w) => w.has(t)).length;
    if (n) weight.set(t, Math.log(1 + all.length / n));
  }
  const ranked = all
    .map((p, i) => ({ p, score: [...weight].reduce((s, [t, w]) => s + (words[i].has(t) ? w : 0), 0) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  const out = [];
  let room = ROOM;
  for (const { p } of ranked) if (p.extract.length <= room) { out.push(p); room -= p.extract.length; }
  return out;
}

/* ----------------------------- checking it ---------------------------- */
const flat = (text) =>
  digits(plainLetters(String(text ?? ""))).toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[‐-―]/g, "-").replace(/\s+/g, " ").trim();

/** True when the line was really copied from the source. */
export function isQuoted(quote, source) {
  const q = flat(quote).replace(/^["'.\s]+|["'.\s]+$/g, "");
  return (q.split(" ").length >= 3 || (/\d/.test(q) && q.length >= 5)) && flat(source).includes(q);
}

const WORDS = Object.fromEntries(
  "two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty"
    .split(" ").map((w, i) => [w, i + 2])
    .concat("thirty forty fifty sixty seventy eighty ninety".split(" ").map((w, i) => [w, (i + 3) * 10]))
);
export function numbers(text) {
  const t = flat(text);
  const digits = (t.match(/\d[\d,]*(?:\.\d+)?/g) || []).map((n) => String(Number(n.replaceAll(",", ""))));
  return new Set([...digits, ...(t.match(/[a-z]+/g) || []).filter((w) => Object.hasOwn(WORDS, w)).map((w) => String(WORDS[w])), ...numberWords(t).map(String)]);
}
const missing = (text, ...where) => {
  const known = new Set(where.flatMap((w) => [...numbers(w)]));
  return [...numbers(text)].some((n) => !known.has(n));
};

const STATUS = { supported: "supported", contradicted: "contradicted", outdated: "contradicted", wrong: "doubtful" };
const CONFIDENCE = { high: "high", medium: "medium", low: "low" };
// Personal data is taken out of both sides first, so two gaps would look like a match.
const HIDDEN = /removed\]/;

// Lines that were looked up can be real and still be about something else. One that shares no
// word with the claim or the question proves nothing, and a line about chewing gum says nothing
// about whether a study of chewing gum exists. The company's own documents and sums are exempt.
const CITES = /\b(stud(y|ies)|papers?|journals?|doi|surveys?|trials?|laws?|statutes?|acts? of \d{4})\b/;
const lookedUp = (source) => source && !["company_document", "calculation"].includes(source.type);
const unrelated = (text, quote, source, prompt) => {
  const about = terms(`${text} ${prompt}`);
  return lookedUp(source) && ![...terms(quote)].some((t) => about.has(t));
};
const offTopic = (text, quote, source) => lookedUp(source) && CITES.test(flat(text)) && !CITES.test(flat(quote));

const quoteOf = (v) => (typeof v === "string" ? v.trim().slice(0, 500) : "");
// The right source under the wrong number is still proof.
const find = (sources, number, quote) => (quote ? [sources[Number(number) - 1], ...sources].find((s) => s && isQuoted(quote, s.extract)) : null);

/** The evaluator's claims after checking its quotes. Null when it gave no usable list. */
export function checkClaims(raw, sources, prompt) {
  if (!Array.isArray(raw)) return null;
  const claims = [];
  for (const c of raw.slice(0, MAX_CLAIMS)) {
    const text = typeof c?.claim === "string" ? c.claim.trim().slice(0, 400) : "";
    if (!text) return null;
    const about = c.about === "company" ? "company" : "general";
    let status = STATUS[c.status] || "unconfirmed";
    const quote = quoteOf(c.quote);
    const found = find(sources, c.source, quote);
    const source = unrelated(text, quote, found, prompt) ? null : found;
    const hidden = HIDDEN.test(text) || HIDDEN.test(quote);
    if (status === "supported" && (!source || hidden || missing(text, quote, prompt))) status = "unconfirmed";
    // "wrong" with a line that really is in a source is a contradiction under another name.
    if (["contradicted", "doubtful"].includes(status)) status = source && !hidden && !offTopic(text, quote, source) ? "contradicted" : "doubtful";

    // Another source that says the opposite. A company's document has the last word about the company.
    const other = quoteOf(c.against?.quote);
    const against = ["supported", "contradicted"].includes(status) ? find(sources.map((s) => (s === source ? null : s)), c.against?.source, other) : null;
    const disagree = against && against.authority !== "low" && !(about === "company" && source.type === "company_document" && against.type !== "company_document");

    // Good proof only. The line that was found stays visible, with the reason it does not count.
    let note = null;
    if (["supported", "contradicted"].includes(status)) {
      if (disagree) note = "Sources disagree about this.";
      else if (source.authority === "low") note = "Only an unknown website says this.";
      else if (source.old) note = "The source is too old for this question.";
      if (note) status = status === "contradicted" && !disagree ? "doubtful" : "unconfirmed";
    }
    const seen = Boolean(source) && !hidden && (note !== null || status === "supported" || status === "contradicted");
    const opinion = c.status === "opinion" && about === "general" && !numbers(text).size;
    claims.push({
      text,
      about,
      status,
      classification: status === "supported" ? "SUPPORTED"
        : status === "contradicted" ? (c.status === "outdated" ? "OUTDATED" : "CONTRADICTED")
        : opinion ? "NOT_A_FACTUAL_CLAIM"
        : c.status === "unverifiable" ? "UNVERIFIABLE" : "INSUFFICIENT_EVIDENCE",
      quote: seen ? quote : null,
      source: seen ? describe(source) : null,
      confidence: seen ? (disagree ? "low" : CONFIDENCE[source.authority]) : null,
      ...(note ? { note } : {}),
      ...(disagree ? { disagreement: { quote: other, source: describe(against) } } : {}),
      // Common knowledge, such as 120 minutes in two hours. Nobody but the company knows its own facts.
      ...(c.status === "known" && about !== "company" ? { known: true } : {})
    });
  }
  return claims;
}

/**
 * What the evidence says about the evaluator's verdict.
 *   failure   the verdict after the evidence
 *   evidence  contradicted, confirmed (every claim), partly or none; null with no claims
 * "strict" passes nothing that a source does not prove.
 */
export function weigh({ verdict, claims: all, prompt, answer, documents, timeSensitive, strict = false }) {
  const claims = all?.filter((c) => c.classification !== "NOT_A_FACTUAL_CLAIM") ?? null;
  const has = (s) => claims?.some((c) => c.status === s);
  // A number the evaluator left out of its list was not checked.
  const complete = Boolean(claims) && !missing(answer, prompt, ...claims.map((c) => c.text));
  const disagree = claims?.some((c) => c.disagreement);
  const open = claims?.filter((c) => c.status !== "supported") || [];
  const evidence = !claims || (complete && !claims.length) ? (claims ? null : "none")
    : has("contradicted") ? "contradicted"
    : claims.length && !open.length && complete ? "confirmed"
    : has("supported") ? "partly" : "none";

  let failure = verdict;
  if (evidence === "contradicted") {
    // A company's own document, or a current source, beats what the evaluator remembers.
    // Otherwise the article may simply be about something else, so say it is unclear.
    if (["Pass", "Unverified"].includes(verdict)) failure = documents || timeSensitive ? "IncorrectFact" : "Unverified";
  } else if (["Hallucination", "IncorrectFact"].includes(verdict)) {
    // Nobody but the company knows its rules. Not finding one does not make it false.
    if (claims?.length && open.every((c) => c.about === "company")) failure = "Unverified";
    // Two good sources disagree and nothing else is wrong: that is unclear, not false.
    if (disagree && !has("doubtful")) failure = "Unverified";
  } else if (verdict === "Pass") {
    // The evaluator can mistake a company's product for a general fact. So next to a company's
    // documents, a claim with no proof passes only when the evaluator says it is common knowledge.
    const unsure = disagree || (strict && (open.length || !complete)) || open.some((c) => c.about === "company" || c.classification === "UNVERIFIABLE" || c.status === "doubtful" || (documents && !c.known));
    if (unsure || ((documents || timeSensitive) && (!complete || (timeSensitive && open.length)))) failure = "Unverified";
  }
  return { failure, evidence };
}

/**
 * A replacement the evaluator suggests: from a source, from the AI's own knowledge,
 * or not usable, when it would be a guess.
 */
export function correctionFrom({ text, claims, evidence, sources, prompt, timeSensitive }) {
  if (!text) return null;
  if (evidence === "contradicted") return missing(text, prompt, ...sources.map((s) => s.extract)) ? null : "source";
  if (timeSensitive || claims?.some((c) => c.about === "company" && c.status !== "supported")) return null;
  return "ai";
}
