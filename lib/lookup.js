import { digits, isArabic, noMarks } from "./arabic.js";
import { calculate } from "./calculate.js";
import { INJECTION } from "./rules.js";
import { rate } from "./sources.js";

/*
  Finds sources outside the company for a question: a calculation, Wikipedia, and the web
  when a search service is set up.

  A web search needs one of these settings. Without them Stable never searches the web, and
  says so in every reply.
    TAVILY_API_KEY   https://tavily.com
    SEARXNG_URL      your own SearXNG server, with JSON results switched on

  Only the main words of the question are sent, after personal data was taken out.
*/

export const norm = (v = "") =>
  noMarks(v).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();

// Questions whose right answer can change after a model was trained.
const TIME_SENSITIVE =
  /\b(latest|most recent|newest|currently|current(?! (in|through|flow))|today|tonight|yesterday|right now|nowadays|as of|this (year|month|week|season)|last (year|month|week|season|election|match|final)|who is (the )?(president|prime minister|ceo|champion|king|queen|leader|governor|mayor)|stock price|exchange rate|202[5-9]|20[3-9]\d)\b/i;

const TIME_SENSITIVE_ARABIC =
  /(?<!\p{L})[وفبلك]{0,2}(?:(?:آخر|اخر)(?= \p{L})|أحدث|احدث|حاليا|الحالي|الحالية|الآن|الان|(?<!في )اليوم|(?:هذا|هذه) (?:العام|السنة|الشهر|الأسبوع)|من (?:هو|هي) (?:رئيس|رئيسة|ملك|أمير|حاكم|بطل))(?!\p{L})|202[5-9]/u;

/** Asks about something that can change from one day to the next. */
export const isTimeSensitive = (prompt) => TIME_SENSITIVE.test(prompt) || TIME_SENSITIVE_ARABIC.test(digits(noMarks(prompt)));

const STOPWORDS = new Set(
  "a an and are as at be by did do does for from give had has have how i in is it its latest me most of on or please recent tell that the their there this to today was were what when where which who whom why will with won winner current currently newest last now right من هو هي ما ماذا هل كم متى أين في على عن إلى فاز آخر بآخر أحدث حاليا الحالي الحالية الآن اليوم".split(" ")
);

/*
  The searches for a question. "The most recent" may be from this year, from last year (in
  January it nearly always is) or from further back, like the World Cup. So a recent question
  is searched as it is and with both years, unless it names a year itself.
*/
export function searchQueries(prompt, recent) {
  const words = norm(prompt.replace(/\[[^\]]* removed\]/g, " "))
    .split(" ")
    .filter((w) => w && !STOPWORDS.has(w));
  const query = words.slice(0, 10).join(" ");
  if (!query) return [];
  if (!recent || words.some((w) => /^20\d\d$/.test(digits(w)))) return [query];
  const year = new Date().getUTCFullYear();
  return [query, `${query} ${year - 1}`, `${query} ${year}`];
}

const LOOKUP_TRIES = 3;
const EXTRACT_CHARS = 2_000;
const MOST_ARTICLES = 6;
const RECENT_MS = 10 * 60_000;
const recentLookups = new Map(); // repeated questions do not ask the same service again

const env = (name) => (process.env[name] || "").trim();

async function json(url, options, name) {
  const r = await fetch(url, options);
  // Services turn away busy shared servers now and then, so say so instead of
  // treating it as "nothing found".
  if (!r.ok) throw new Error(`${name} ${r.status}`);
  return r.json();
}

async function wikipedia(query, timeout) {
  const site = `https://${isArabic(query) ? "ar" : "en"}.wikipedia.org`;
  const url =
    `${site}/w/api.php?` +
    new URLSearchParams({
      action: "query",
      generator: "search",
      gsrsearch: query,
      gsrlimit: "3",
      prop: "extracts|revisions",
      rvprop: "timestamp",
      exintro: "1",
      explaintext: "1",
      exlimit: "max",
      format: "json"
    });
  const data = await json(url, {
    headers: { "User-Agent": "StableDemo/0.2 (https://stable-ai-api-server.vercel.app)" },
    signal: AbortSignal.timeout(timeout)
  }, "Wikipedia");
  return Object.values(data.query?.pages || {})
    .sort((a, b) => a.index - b.index)
    .filter((p) => p.extract)
    .map((p) => ({
      title: p.title,
      extract: p.extract.slice(0, EXTRACT_CHARS),
      url: `${site}/wiki/${encodeURIComponent(p.title.replace(/ /g, "_"))}`,
      date: p.revisions?.[0]?.timestamp
    }));
}

const SEARCH = {
  tavily: async (query, timeout) => {
    const data = await json("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${env("TAVILY_API_KEY")}` },
      body: JSON.stringify({ query, search_depth: "basic", max_results: 5, include_published_date: true }),
      signal: AbortSignal.timeout(timeout)
    }, "Tavily");
    return (data.results || []).map((r) => ({ title: r.title, extract: r.content, url: r.url, date: r.published_date }));
  },
  searxng: async (query, timeout) => {
    const data = await json(`${env("SEARXNG_URL").replace(/\/$/, "")}/search?${new URLSearchParams({ q: query, format: "json" })}`, { signal: AbortSignal.timeout(timeout) }, "SearXNG");
    return (data.results || []).slice(0, 5).map((r) => ({ title: r.title, extract: r.content, url: r.url, date: r.publishedDate }));
  }
};
/** The web search that is set up: "tavily", "searxng" or null. */
export const searchService = () => (env("TAVILY_API_KEY") ? "tavily" : env("SEARXNG_URL") ? "searxng" : null);

// Anyone can write a web page, also one that tries to give the evaluator orders.
const usable = (s) => typeof s.title === "string" && typeof s.extract === "string" && s.extract.trim() && /^https?:\/\//.test(s.url) && !INJECTION.test(`${s.title} ${s.extract}`);

// "recent": the answer cannot be trusted without a source, so try harder.
async function ask(name, find, query, recent) {
  const key = `${name} ${query}`;
  const seen = recentLookups.get(key);
  if (seen && Date.now() - seen.at < RECENT_MS) return { found: seen.found, state: "used" };
  for (let attempt = 0; attempt < (recent ? LOOKUP_TRIES : 1); attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 400 * 3 ** (attempt - 1)));
    try {
      const found = (await find(query, recent ? 4000 : 2500)).filter(usable).map((s) => ({ ...s, title: s.title.slice(0, 200), extract: s.extract.slice(0, EXTRACT_CHARS), retrieved_at: new Date().toISOString() }));
      if (recentLookups.size > 500) recentLookups.clear();
      if (found.length) recentLookups.set(key, { at: Date.now(), found });
      return { found, state: found.length ? "used" : "nothing_found" };
    } catch (e) {
      console.error("lookup failed", { service: name, attempt, message: e?.message });
    }
  }
  return { found: [], state: "failed" };
}

// The best of each search first, without repeats.
async function searchAll(queries, recent) {
  const all = await Promise.all(queries.map((q) => ask("wikipedia", wikipedia, q, recent)));
  const turns = Array.from({ length: Math.max(...all.map((r) => r.found.length)) }, (_, i) => all.map((r) => r.found[i]).filter(Boolean)).flat();
  const found = [...new Map(turns.map((s) => [s.url, s])).values()].slice(0, MOST_ARTICLES);
  return { found, state: found.length ? "used" : all.every((r) => r.state === "failed") ? "failed" : "nothing_found" };
}

const ORDER = { high: 0, medium: 1, low: 2 };

/** { sources, checked }: what was found, best first, and where Stable looked. */
export async function findSources(prompt, { recent = false, search = true } = {}) {
  const service = searchService();
  const checked = { company_documents: "not_used", calculation: "not_used", wikipedia: "not_used", web_search: service ? "not_used" : "not_configured" };
  const sum = calculate(prompt);
  if (sum) return { sources: [rate({ title: "Calculation", extract: sum, url: null, type: "calculation" })], checked: { ...checked, calculation: "used" } };
  const queries = search ? searchQueries(prompt, recent) : [];
  if (!queries.length) return { sources: [], checked };
  const [wiki, web] = await Promise.all([searchAll(queries, recent), service ? ask(service, SEARCH[service], queries[0], recent) : null]);
  checked.wikipedia = wiki.state;
  if (web) checked.web_search = web.state;
  const sources = [...new Map([...wiki.found, ...(web?.found || [])].map((s) => [s.url, s])).values()].map((s) => rate(s, { timeSensitive: recent }));
  return { sources: sources.sort((a, b) => ORDER[a.authority] - ORDER[b.authority]), checked };
}
