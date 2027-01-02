// A stand-in for Wikipedia, so tests need no internet. It finds nothing until told to.
// "find" can answer each search differently, or return null to fail it.
export const wiki = { pages: [], asked: [], hosts: [], find: null };
const realFetch = globalThis.fetch;
globalThis.fetch = (url, options) => {
  if (!String(url).includes("wikipedia.org")) return realFetch(url, options);
  const query = new URL(url).searchParams.get("gsrsearch");
  wiki.asked.push(query);
  wiki.hosts.push(new URL(url).host);
  const found = wiki.find ? wiki.find(query) : wiki.pages;
  if (!found) return Promise.resolve(new Response("busy", { status: 503 }));
  const pages = Object.fromEntries(found.map(([title, extract], index) => [index, { index, title, extract }]));
  return Promise.resolve(new Response(JSON.stringify({ query: { pages } })));
};
