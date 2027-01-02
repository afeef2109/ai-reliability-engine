import { digits } from "./arabic.js";

/* Takes personal data and secrets out of a text before any AI service, search or database
   sees it. It works by pattern, so it cannot find everything: names, addresses and unusual
   formats stay. Nobody should be told that it makes a text anonymous. */

function luhn(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return sum % 10 === 0;
}

// The check digit of an Aadhaar number (Verhoeff), so that order numbers are left alone.
const D = ["0123456789", "1234067895", "2340178956", "3401289567", "4012395678", "5987604321", "6598710432", "7659821043", "8765932104", "9876543210"];
const P = ["0123456789", "1576283094", "5803796142", "8916043527", "9453126870", "4286573901", "2793806415", "7046913258"];
const verhoeff = (digits) => [...digits].reverse().reduce((c, x, i) => Number(D[c][P[i % 8][x]]), 0) === 0;

// Order matters: IBAN and Emirates ID are long digit strings too, so they go
// before the card-number pattern.
const PII = [
  { name: "secret key", re: /\b(?:sk|pk|rk)[-_][A-Za-z0-9_-]{20,}|\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_\w{30,}|\bstable_[A-Za-z0-9_-]{40,}|\bsb_secret_\w{16,}|\bxox[abprs]-[A-Za-z0-9-]{10,}|\bAKIA[0-9A-Z]{16}\b|\bAIza[A-Za-z0-9_-]{30,}|\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/g },
  { name: "email address", re: /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/gi },
  { name: "IBAN", re: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b/g },
  { name: "Emirates ID", re: /\b784[- ]?\d{4}[- ]?\d{7}[- ]?\d\b/g },
  { name: "card number", re: /\b\d(?:[ -]?\d){12,18}\b/g, valid: (m) => luhn(m.replace(/\D/g, "")) },
  { name: "Aadhaar number", re: /\b[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}\b/g, valid: (m) => verhoeff(m.replace(/\D/g, "")) },
  { name: "PAN number", re: /\b[A-Z]{3}[ABCFGHJLPT][A-Z]\d{4}[A-Z]\b/g },
  { name: "social security number", re: /\b\d{3}-\d{2}-\d{4}\b/g },
  { name: "phone number", re: /(?<!\w)\+\d{1,3}(?:[ -]?\d{2,4}){2,4}\b|\b0\d{1,2}[ -]\d{3}[ -]\d{4}\b/g }
];

export function redact(text) {
  // The database refuses null characters and half emoji, so they go too.
  const written = text.replace(/\u0000/g, "").toWellFormed();
  // A phone number in Arabic digits is one too. A text with nothing to hide keeps its own digits.
  const western = digits(written);
  const result = remove(western);
  return western !== written && !result.found.length ? { clean: written, found: [] } : result;
}

function remove(text) {
  const found = [];
  let clean = text;
  for (const { name, re, valid } of PII) {
    clean = clean.replace(re, (m) => {
      if (valid && !valid(m)) return m;
      found.push(name);
      return `[${name} removed]`;
    });
  }
  return { clean, found };
}

// Redacts every piece of text inside a result, including what the models wrote.
export function cleanDeep(v) {
  if (typeof v === "string") return redact(v).clean;
  if (Array.isArray(v)) return v.map(cleanDeep);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cleanDeep(x)]));
  return v;
}
