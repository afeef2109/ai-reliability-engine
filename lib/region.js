/*
  Where an AI service may be used.

  Google allows the free Gemini API only in apps whose users are outside the European
  Economic Area, Switzerland and the UK. So while the Gemini key is a free one, Stable leaves
  Gemini out when the person is there, when the country is not known, and for requests from a
  customer's app, because Stable cannot see where that app's own users are.
  Set GEMINI_PAID=true once billing is on for the key. The rule then no longer applies.
  https://ai.google.dev/gemini-api/terms
*/
const PAID_ONLY = new Set((
  "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE " + // EU
  "AX GF GP MF MQ RE YT " + // parts of Finland and France with a code of their own
  "IS LI NO CH GB"
).split(" "));

const free = () => (process.env.GEMINI_PAID || "").trim().toLowerCase() !== "true";

/** The services to leave out of a check. "country" is a two-letter code, or anything else when unknown. */
export function leaveOut(country) {
  const known = /^[A-Z]{2}$/.test(country || "") && country !== "XX";
  return free() && (!known || PAID_ONLY.has(country)) ? ["gemini"] : [];
}

/** The country Vercel saw the request come from. Vercel sets this header itself, so a visitor cannot. */
export const countryOf = (req) => req.headers["x-vercel-ip-country"];
