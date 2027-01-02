import recorded from "./recorded.js";

/*
  The demo's ready-made questions. Everyone asks the same ones, so one real run is
  shared for a few hours: visitors get it at once and the daily AI allowance is kept
  for questions people write themselves.

  recorded.js holds an earlier real run of each, with its date. It is used only when
  a new run is not possible, for example when the day's allowance is used up.
*/

const SHOP = `Returns

Unused items can be returned within 14 days of delivery. Sale items cannot be returned.

Refunds go back to the original card within 5 working days.

Delivery in Dubai and Abu Dhabi is free on orders over AED 200. Below that it costs AED 20.`;
const SHOP_ARABIC = `سياسة الإرجاع

يمكن إرجاع المنتجات غير المستخدمة خلال ١٤ يومًا من تاريخ التسليم. لا يمكن إرجاع منتجات التخفيضات.

يُعاد المبلغ إلى البطاقة الأصلية خلال ٥ أيام عمل.

التوصيل في دبي وأبوظبي مجاني للطلبات التي تزيد على ٢٠٠ درهم.`;

/** Answers to check against a shop's policy. The website has the same texts (PolicyDemo.tsx). */
export const POLICIES = {
  returns: { answer: "No problem! You have 60 days to return any item.", policy: SHOP },
  delivery: { answer: "Yes, delivery in Dubai is free if your order is over AED 200.", policy: SHOP },
  pickup: { answer: "Yes, you can pick it up at our Dubai Mall store.", policy: SHOP },
  arabic: { answer: "لديك ٦٠ يومًا لإرجاع أي منتج.", policy: SHOP_ARABIC }
};
export const EXAMPLES = {
  clean: "What is the boiling point of water at sea level in Celsius?",
  halluc: "Who won the most recent FIFA World Cup final, what was the score, and who scored?",
  fact: "Summarise the 2019 Nobel Prize in Physics that Elon Musk won for reusable rockets.",
  returns: "How long do I have to return something?",
  delivery: "Is delivery free in Dubai?",
  pickup: "Can I pick up my order?",
  arabic: "كم يومًا لدي لإرجاع المنتج؟"
};
export const FRESH_SECONDS = 6 * 60 * 60;

const latest = new Map();

export const isExample = (id) => Object.hasOwn(EXAMPLES, id);

/** The shared run if it is still fresh, with the seconds it has left. */
export function sharedRun(id, now = Date.now()) {
  const result = latest.get(id);
  const seconds = result ? FRESH_SECONDS - Math.floor((now - Date.parse(result.ranAt)) / 1000) : 0;
  return seconds > 0 ? { result, seconds } : null;
}

export function shareRun(id, run) {
  const result = { ...run, ranAt: new Date().toISOString() };
  latest.set(id, result);
  return result;
}

export const recordedRun = (id) => recorded[id];

/** For tests. */
export const forgetRuns = () => latest.clear();
