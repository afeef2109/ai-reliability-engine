/*
  How much a source is worth as proof.

    authority   high     the company's own document, a calculation, a government or an
                         international body
                medium   an encyclopedia, a university, a well-known publication
                low      any other website
    date        when the page was written or last changed, if the service said so
    old         the question is about something that changes, and the page is over a year old

  Who runs a site says something about its care, not that a page is right. So a medium source
  is reported as medium confidence, and a low one never proves a claim alone.
*/

const GOVERNMENT = /(^|\.)(gov|mil)$|(^|\.)(gov|govt|gouv|gob|go)\.(uk|au|in|nz|za|sg|my|ph|br|cn|il|ie|it|pl|pt|gr|tr|fr|es|mx|ar|cl|pe|jp|kr|th|id|ae|sa|eg|ng|ke|pk|bd|lk|np)$/;
const BODIES = "europa.eu un.org who.int worldbank.org imf.org wto.org oecd.org nato.int canada.ca admin.ch bund.de".split(" ");
const EDUCATION = /(^|\.)(edu|ac\.[a-z]{2}|edu\.[a-z]{2})$/;
const PUBLICATIONS = "reuters.com apnews.com bbc.com bbc.co.uk nature.com science.org thelancet.com nejm.org britannica.com theguardian.com nytimes.com washingtonpost.com wsj.com ft.com economist.com bloomberg.com thehindu.com indianexpress.com aljazeera.com npr.org nationalgeographic.com ieee.org acm.org".split(" ");
const YEAR_MS = 365 * 86_400_000;

const within = (host, list) => list.some((d) => host === d || host.endsWith(`.${d}`));

function kindOf(url) {
  let host = "";
  try { host = new URL(url).hostname.toLowerCase(); } catch { return ["website", "low"]; }
  if (GOVERNMENT.test(host) || within(host, BODIES)) return ["official", "high"];
  if (within(host, ["wikipedia.org"])) return ["encyclopedia", "medium"];
  if (EDUCATION.test(host)) return ["university", "medium"];
  if (within(host, PUBLICATIONS)) return ["publication", "medium"];
  return ["website", "low"];
}

/** Adds the rating to a source: { title, extract, url, type?, date? }. */
export function rate(source, { timeSensitive = false, now = Date.now() } = {}) {
  const [type, authority] = source.type ? [source.type, "high"] : kindOf(source.url);
  const at = Date.parse(source.date);
  const date = Number.isFinite(at) ? new Date(at).toISOString().slice(0, 10) : null;
  return {
    ...source, type, authority, date,
    old: Boolean(timeSensitive && date && now - at > YEAR_MS),
    retrieved_at: source.retrieved_at || new Date(now).toISOString()
  };
}

/** What is kept with a check and sent to the customer. The text itself is not. */
export const describe = ({ title, url, type, authority, date, retrieved_at }) => ({ title, url: url || null, type, authority, date, retrieved_at });
