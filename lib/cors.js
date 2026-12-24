const ALLOWED_ORIGINS = [
  "https://stable-ai-api-server.vercel.app",
  "https://stableai-navy.vercel.app",
  "http://localhost:5173",
  "http://localhost:4173",
  "http://127.0.0.1:5173"
];

// Lets the website call this address from a browser. Returns true when the request
// was only the browser asking for permission and is already answered.
export function cors(req, res, methods) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", `${methods}, OPTIONS`);
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Stable-Workspace");
  }
  if (req.method !== "OPTIONS") return false;
  res.status(204).end();
  return true;
}
