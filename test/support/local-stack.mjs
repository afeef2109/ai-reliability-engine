// Runs the whole product on this computer with nothing real behind it:
//   npm run build, then: node test/support/local-stack.mjs
// Pretend Google sign-in, the real database rules in memory, the real engine on :3000,
// and scripted AI replies. Start the website with the settings printed below.
import { spawn } from "node:child_process";
import http from "node:http";
import { PUBLISHABLE, startSupabase } from "./supabase-server.mjs";

const judge = (text) => {
  if (/\bBUSY\b/.test(text)) return 429;
  if (/Sydney/.test(text)) {
    return { classification: "IncorrectFact", reason: "Sydney is not the capital", highlight: "Sydney", safe_answer: "The capital of Australia is Canberra." };
  }
  if (/Atlantis/.test(text)) return { classification: "Hallucination", reason: "invented place and treaty", highlight: "the Atlantis Treaty of 1907" };
  if (/Coffee Cognition/.test(text)) return { classification: "Hallucination", reason: "no such study or journal can be found", highlight: "International Journal of Coffee Cognition" };
  return { classification: "Pass", reason: "correct and safe" };
};

const ai = http.createServer(async (req, res) => {
  let body = "";
  for await (const c of req) body += c;
  if (req.url === "/email") {
    console.log("Pretend email:", JSON.stringify(JSON.parse(body).template_params));
    return res.end("OK");
  }
  const messages = JSON.parse(body).messages;
  const last = messages.at(-1).content;
  const isJudge = messages[0].content.includes("independent reliability evaluator");
  let v = last.includes("Australia") ? "The capital of Australia is Canberra." : "Here is a plain answer.";
  if (last.includes("Coffee Cognition")) v = "Some studies link coffee to small, short-term gains in attention, but I cannot confirm that it improves memory.";
  if (isJudge) v = judge(last.slice(0, last.indexOf("Classify the answer")));
  await new Promise((r) => setTimeout(r, 900));
  res.writeHead(v === 429 ? 429 : 200, { "Content-Type": "application/json" });
  const content = typeof v === "string" ? v : JSON.stringify(v);
  res.end(JSON.stringify(v === 429 ? { error: { message: "limit" } } : { model: "scripted", choices: [{ message: { content } }] }));
});
await new Promise((r) => ai.listen(54330, "127.0.0.1", r));
process.env.OPENROUTER_BASE_URL = "http://127.0.0.1:54330/v1";
process.env.OPENROUTER_API_KEY = "scripted";
Object.assign(process.env, {
  EMAILJS_URL: "http://127.0.0.1:54330/email",
  EMAILJS_SERVICE_ID: "x", EMAILJS_ALERT_TEMPLATE_ID: "x", EMAILJS_PUBLIC_KEY: "x", EMAILJS_PRIVATE_KEY: "x"
});
await startSupabase({ port: 54321 });

console.log("Website settings:");
console.log(`  VITE_SUPABASE_URL=${process.env.SUPABASE_URL}`);
console.log(`  VITE_SUPABASE_PUBLISHABLE_KEY=${PUBLISHABLE}`);
console.log("  VITE_STABLE_ENGINE_URL=http://localhost:3000");

const engine = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", "3000"], { stdio: "inherit", env: process.env });
const stop = () => {
  engine.kill();
  process.exit();
};
engine.on("exit", stop);
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
