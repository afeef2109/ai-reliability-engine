// A stand-in for the two web search services, so tests need no internet and no key.
export const web = {
  results: [], asked: [], status: 200,
  reset() { Object.assign(web, { results: [], asked: [], status: 200 }); delete process.env.TAVILY_API_KEY; delete process.env.SEARXNG_URL; },
  on() { process.env.TAVILY_API_KEY = "test-search-key"; },
  onSearx() { process.env.SEARXNG_URL = "https://search.example.com"; }
};
const before = globalThis.fetch;
globalThis.fetch = (url, options) => {
  const u = String(url);
  const tavily = u === "https://api.tavily.com/search";
  if (!tavily && !u.startsWith("https://search.example.com/search?")) return before(url, options);
  web.asked.push(tavily ? { ...JSON.parse(options.body), authorization: options.headers.Authorization } : { query: new URL(u).searchParams.get("q") });
  return Promise.resolve(new Response(JSON.stringify({ results: web.results }), { status: web.status }));
};
