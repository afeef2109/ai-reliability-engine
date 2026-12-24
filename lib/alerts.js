import { limits, reserve, userEmail } from "./store.js";

/*
  Emails a person about a wrong answer Stable caught. It only ever writes to the
  address they sign in with, and leaves out the question and answer: they are in Stable.
*/

const setting = (name) => process.env[name] || "";

// "sent", "failed", or "limit" when today's emails are used up. Never throws.
export async function sendAlert({ orgId, userId, checkId, app }) {
  try {
    const ids = ["EMAILJS_SERVICE_ID", "EMAILJS_ALERT_TEMPLATE_ID", "EMAILJS_PUBLIC_KEY", "EMAILJS_PRIVATE_KEY"].map(setting);
    if (ids.some((v) => !v)) throw new Error("email is not configured");
    const max = limits();
    if ((await reserve(`${orgId}:email`, max.email, 0, max.total)) === "user_limit") return "limit";
    const to = await userEmail(userId);
    if (!to) throw new Error("no address");
    const [service_id, template_id, user_id, accessToken] = ids;
    const site = setting("STABLE_SITE_URL") || "https://stable-ai-api-server.vercel.app";
    const r = await fetch(setting("EMAILJS_URL") || "https://api.emailjs.com/api/v1.0/email/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        service_id,
        template_id,
        user_id,
        accessToken,
        template_params: { to_email: to, app: app || "the Stable website", link: `${site}/app?check=${checkId}` }
      }),
      signal: AbortSignal.timeout(4000)
    });
    if (!r.ok) throw new Error(`email service ${r.status}`);
    return "sent";
  } catch (e) {
    console.error("alert: failed", { message: e?.message });
    return "failed";
  }
}
