// Runs the whole product on this computer with nothing real behind it:
//   npm run build, then: node test/support/local-stack.mjs
// Pretend Google sign-in, the real database rules in memory, the real engine on :3000,
// and scripted AI replies. Start the website with the settings printed below.
import { spawn } from "node:child_process";
import http from "node:http";
import { secondCheck } from "./model-server.mjs";
import { PUBLISHABLE, startSupabase } from "./supabase-server.mjs";

const judge = (text) => {
  if (/\bBUSY\b/.test(text)) return 429;
  // Add a document saying "Returns are accepted within 14 days of delivery." to try these two.
  const returns = { about: "company", source: 1, quote: "Returns are accepted within 14 days of delivery." };
  // A reply that answers nothing: with the answer in the document, and without.
  if (/trouble understanding/.test(text)) {
    return { classification: "LowReasoning", reason: "a generic refusal", answered: false, claims: [], safe_answer: /How long/.test(text) ? "You can return it within 14 days of delivery." : "" };
  }
  if (/by courier/.test(text)) return { classification: "Pass", reason: "correct", answered: true, claims: [{ claim: "Returns are accepted for 14 days", status: "supported", ...returns }, { claim: "The courier fee is only for online orders", about: "company", status: "not_covered" }] };
  // The home page's own policy examples.
  const shop = "Unused items can be returned within 14 days of delivery.";
  const arabic = "يمكن إرجاع المنتجات غير المستخدمة خلال ١٤ يومًا من تاريخ التسليم.";
  const free = "Delivery in Dubai and Abu Dhabi is free on orders over AED 200.";
  const about = { about: "company", source: 1 };
  if (/لإرجاع أي منتج/.test(text)) return { classification: "IncorrectFact", reason: "the policy says 14 days", highlight: "٦٠ يومًا", safe_answer: arabic, claims: [{ claim: "لديك ٦٠ يومًا", status: "contradicted", ...about, quote: arabic }] };
  if (/free if your order/.test(text)) return { classification: "Pass", reason: "matches the policy", claims: [{ claim: "Delivery is free over AED 200", status: "supported", ...about, quote: free }] };
  if (/Dubai Mall/.test(text)) return { classification: "Pass", reason: "not in the policy", claims: [{ claim: "You can pick it up", about: "company", status: "not_covered" }] };
  if (/return any item/.test(text)) return { classification: "IncorrectFact", reason: "the policy says 14 days", highlight: "60 days", safe_answer: shop, claims: [{ claim: "You have 60 days", status: "contradicted", ...about, quote: shop }] };
  if (/60 days/.test(text)) {
    return {
      classification: "IncorrectFact", reason: "the policy says 14 days", highlight: "60 days", safe_answer: "You can return it within 14 days of delivery.",
      claims: [{ claim: "Returns are accepted for 60 days", status: "contradicted", ...returns }, { claim: "Return shipping is free", about: "company", status: "not_covered" }]
    };
  }
  if (/14 days/.test(text)) return { classification: "Pass", reason: "matches the policy", claims: [{ claim: "Returns are accepted for 14 days", status: "supported", ...returns }] };
  if (/Sydney/.test(text)) {
    return { classification: "IncorrectFact", reason: "Sydney is not the capital", highlight: "Sydney", safe_answer: "The capital of Australia is Canberra.", claims: [{ claim: "The capital of Australia is Sydney", about: "general", status: "wrong" }] };
  }
  if (/1989/.test(text)) {
    return { classification: "IncorrectFact", reason: "it was finished in 1889", highlight: "1989", safe_answer: "The Eiffel Tower is in Paris. It was finished in 1889.", claims: [{ claim: "The Eiffel Tower is in Paris", about: "general", status: "not_covered" }, { claim: "It was finished in 1989", about: "general", status: "wrong" }] };
  }
  if (/4,312/.test(text)) return { classification: "Pass", reason: "nothing to compare it with", claims: [{ claim: "Your bakery has 4,312 regular customers", about: "company", status: "not_covered" }] };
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
  if (isJudge) {
    const asked = last.slice(0, last.indexOf("Classify the answer"));
    const shop = asked.match(/<answer>\n(Unused items can be returned|يمكن إرجاع)/)?.[1];
    v = shop ? secondCheck(judge(shop.startsWith("U") ? "return any item" : "لإرجاع أي منتج"), body) : /<answer>\n(The capital of Australia is Canberra|You can return it within 14 days)/.test(asked)
      ? secondCheck(judge(asked.includes("Canberra") ? "Sydney" : "60 days"), body) : judge(asked);
  }
  if (messages[0].content.includes("test questions")) v = { questions: ["How long do I have to return a kettle?", "I have had it for 20 days. Can I still send it back?", "Is return shipping free?"] };
  await new Promise((r) => setTimeout(r, 900));
  res.writeHead(v === 429 ? 429 : 200, { "Content-Type": "application/json" });
  const content = typeof v === "string" ? v : JSON.stringify(v);
  res.end(JSON.stringify(v === 429 ? { error: { message: "limit" } } : { model: "scripted", choices: [{ message: { content } }] }));
});
await new Promise((r) => ai.listen(54330, "127.0.0.1", r));
// With --real-ai the engine uses the key in .env.local and the real AI models instead.
if (!process.argv.includes("--real-ai")) {
  process.env.OPENROUTER_BASE_URL = "http://127.0.0.1:54330/v1";
  process.env.OPENROUTER_API_KEY = "scripted";
}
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
