import { cors } from "../../../lib/cors.js";
import { providerStates, ready } from "../../../lib/router.js";
import { databaseWorks } from "../../../lib/store.js";

/* GET /api/v1/health   open to everyone. Asks no AI model, so it costs nothing. */

let last = { at: 0, database: false };

export default async function handler(req, res) {
  if (cors(req, res, "GET")) return;
  if (req.method !== "GET") return res.status(405).json({ error: "Use GET.", code: "method" });
  if (Date.now() - last.at > 10_000) last = { at: Date.now(), database: await databaseWorks() };
  const providers = providerStates();
  const status = !last.database || !ready() ? "down" : providers.every((p) => p.status === "resting") ? "degraded" : "ok";
  res.setHeader("Cache-Control", "no-store");
  return res.status(status === "down" ? 503 : 200).json({
    status,
    database: last.database ? "ok" : "down",
    providers: providers.map(({ provider, name, status: s, backup }) => ({ provider, name, status: s, backup })),
    time: new Date().toISOString()
  });
}
