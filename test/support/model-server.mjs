// A stand-in for the AI service: answers and verdicts are scripted per test.
import http from "node:http";

export const model = { answer: "A plain answer.", verdict: { classification: "Pass" }, status: 200, evalStatus: 200, sent: [] };

export function script(s = {}) {
  Object.assign(model, { answer: "A plain answer.", verdict: { classification: "Pass" }, status: 200, evalStatus: 200, sent: [] }, s);
}

export async function startModelServer() {
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", async () => {
      model.sent.push(body);
      const isEval = body.includes("independent reliability evaluator");
      const status = isEval ? model.evalStatus : model.status;
      res.statusCode = status;
      res.setHeader("Content-Type", "application/json");
      if (status !== 200) return res.end(JSON.stringify({ error: { message: "scripted failure" } }));
      const scripted = isEval ? model.verdict : model.answer;
      const content = typeof scripted === "function" ? await scripted(body) : isEval ? (typeof model.verdict === "string" ? model.verdict : JSON.stringify(model.verdict)) : model.answer;
      res.end(JSON.stringify({ model: "stand-in", choices: [{ message: { content } }] }));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  process.env.OPENROUTER_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`;
  process.env.OPENROUTER_API_KEY = "test-not-a-real-key";
  return server;
}

// Runs a Next.js API handler without a web server.
let ip = 0;
export async function call(handler, { method = "POST", body = {}, headers = {}, query = {} } = {}) {
  const out = { headers: {} };
  const res = {
    setHeader(k, v) { out.headers[k.toLowerCase()] = v; },
    status(c) { out.code = c; return res; },
    json(b) { out.body = b; return res; },
    end() { return res; }
  };
  await handler({ method, headers: { "x-forwarded-for": `10.0.${ip >> 8}.${++ip & 255}`, ...headers }, body, query }, res);
  return out;
}
