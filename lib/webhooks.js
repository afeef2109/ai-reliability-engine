import { createHash, createHmac } from "node:crypto";
import { lookup } from "node:dns";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import { addDelivery } from "./store.js";

/*
  Tells a company's own server about a wrong answer.

  Signed, so the receiver can tell it came from Stable:
    Stable-Signature: t=<seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>" with the webhook's secret>

  The address is chosen by a customer, so it must be https on a public address. The check
  is made on the address actually connected to, and redirects are not followed; otherwise
  a webhook could be aimed at a private network.
*/

const TRIES = 3;
const WAIT_MS = Number(process.env.STABLE_WEBHOOK_WAIT_MS || 1000);
const TIMEOUT_MS = 5000;

const closed = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]]) closed.addSubnet(net, bits, "ipv4");
const open6 = new BlockList();
open6.addSubnet("2000::", 3, "ipv6"); // the public part of IPv6
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16]]) closed.addSubnet(net, bits, "ipv6");

export function isPublic(address) {
  const v = isIP(address);
  if (v === 4) return !closed.check(address, "ipv4");
  return v === 6 && open6.check(address, "ipv6") && !closed.check(address, "ipv6");
}

/** The address if it can be used, or a message saying why not. */
export function readUrl(text) {
  let url;
  try {
    url = new URL(String(text).trim());
  } catch {
    return { error: "That is not a web address." };
  }
  if (url.protocol !== "https:") return { error: "The address must start with https://." };
  if (url.username || url.password) return { error: "Leave the name and password out of the address." };
  if (url.href.length > 500) return { error: "That address is too long." };
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) ? !isPublic(host) : !host.includes(".") || /\.(local|internal|localhost)\.?$/i.test(host)) return { error: "That address is not on the public internet." };
  return { url: url.href };
}

/** Each webhook's secret comes from a key only this server has, so none is stored. */
export function secretFor(id) {
  const own = process.env.STABLE_WEBHOOK_KEY;
  const root = own || createHash("sha256").update(`webhooks:${process.env.SUPABASE_SECRET_KEY}`).digest("hex");
  return `whsec_${createHmac("sha256", root).update(id).digest("base64url")}`;
}
export function sign(secret, body, seconds = Math.floor(Date.now() / 1000)) {
  return `t=${seconds},v1=${createHmac("sha256", secret).update(`${seconds}.${body}`).digest("hex")}`;
}

function guardedLookup(host, options, done) {
  lookup(host, { ...options, all: true }, (e, found) => {
    if (e) return done(e);
    const bad = !found.length || found.some((a) => !isPublic(a.address));
    if (bad) return done(Object.assign(new Error("not a public address"), { code: "PRIVATE_ADDRESS" }));
    return options.all ? done(null, found) : done(null, found[0].address, found[0].family);
  });
}

// Replaced in tests, which have no public server to call.
export const transport = {
  post: (url, body, headers) =>
    new Promise((resolve, reject) => {
      const req = https.request(url, { method: "POST", headers: { ...headers, "Content-Length": Buffer.byteLength(body) }, lookup: guardedLookup, signal: AbortSignal.timeout(TIMEOUT_MS) }, (res) => {
        res.resume(); // the reply's text is not read
        resolve(res.statusCode);
      });
      req.on("error", reject);
      req.end(body);
    })
};

/** Sends one event, trying again when the receiver is busy, and keeps the result. */
export async function deliver({ hook, orgId, event, checkId = null, data }) {
  const body = JSON.stringify({ event, created_at: new Date().toISOString(), ...data });
  let status = null;
  let error = null;
  let attempts = 0;
  while (attempts < TRIES) {
    attempts++;
    try {
      status = await transport.post(hook.url, body, { "Content-Type": "application/json", "User-Agent": "Stable-Webhooks/1", "Stable-Signature": sign(secretFor(hook.id), body) });
      error = status >= 200 && status < 300 ? null : `replied ${status}`;
    } catch (e) {
      status = null;
      error = e?.code === "PRIVATE_ADDRESS" ? "not a public address" : e?.name === "TimeoutError" || e?.name === "AbortError" ? "took too long" : "could not be reached";
    }
    const again = error && error !== "not a public address" && (status === null || status === 429 || status >= 500);
    if (!again || attempts === TRIES) break;
    await new Promise((r) => setTimeout(r, WAIT_MS * 3 ** (attempts - 1)));
  }
  const row = { organization_id: orgId, webhook_id: hook.id, check_id: checkId, event, ok: !error, status, attempts, error };
  await addDelivery(row).catch((e) => console.error("webhook: not logged", { message: e?.message }));
  return { ok: !error, status, attempts, error };
}
