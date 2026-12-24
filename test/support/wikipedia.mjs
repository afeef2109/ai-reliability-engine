// A stand-in for Wikipedia, so tests need no internet. It finds nothing until told to.
export const wiki = { pages: [], asked: [] };
const realFetch = globalThis.fetch;
globalThis.fetch = (url, options) => {
  if (!String(url).includes("wikipedia.org")) return realFetch(url, options);
  wiki.asked.push(new URL(url).searchParams.get("gsrsearch"));
  const pages = Object.fromEntries(wiki.pages.map(([title, extract], index) => [index, { index, title, extract }]));
  return Promise.resolve(new Response(JSON.stringify({ query: { pages } })));
};
