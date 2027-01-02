// Is the live product working? Reads the public pages and the shared demo run, as a visitor does.
// It uses no key and asks for nothing that is not already shared. Run: node scripts/live-check.mjs
const SITE = process.env.SITE || "https://stable-ai-api-server.vercel.app";
const ENGINE = process.env.ENGINE || "https://ai-reliability-engine.vercel.app";

const get = async (url) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`${url} answered ${r.status}`);
  return r;
};
const checks = {
  "the home page opens": async () => { if (!(await (await get(SITE)).text()).includes("Stable")) throw new Error("the page has no content"); },
  "the tools page opens": () => get(`${SITE}/tools`),
  "the engine and its database work": () => get(`${ENGINE}/api/v1/health`),
  "the World Cup question gets a fresh run with a source and an answer": async () => {
    const r = await (await get(`${ENGINE}/api/verify?example=halluc`)).json();
    // When a run fails, visitors quietly get an earlier one. That must not hide the problem here.
    if (!(Date.now() - Date.parse(r.ranAt) < 24 * 60 * 60 * 1000)) throw new Error(`a new run failed, so visitors see the one from ${r.ranAt}`);
    if (!r.sources?.length) throw new Error("no source was found");
    if (r.failure === "Unverified" || !r.show) throw new Error(`the verdict was ${r.failure}: ${r.show}`);
  }
};

let failed = 0;
for (const [name, check] of Object.entries(checks)) {
  let problem;
  for (let tries = 0; tries < 2; tries++) {
    if (tries) await new Promise((r) => setTimeout(r, 20_000));
    problem = await check().then(() => null, (e) => e.message);
    if (!problem) break;
  }
  if (problem) failed++;
  console.log(`${problem ? "FAILED" : "ok    "} ${name}${problem ? `: ${problem}` : ""}`);
}
process.exitCode = failed ? 1 : 0;
