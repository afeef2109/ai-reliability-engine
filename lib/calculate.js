/* Works out simple sums, so that no AI has to be believed about them. */

const NUMBER = "(-?\\d[\\d,]*(?:\\.\\d+)?)";
const SUM = new RegExp(`^(?:what(?:'s|’s| is)|calculate|how much is|work out)?\\s*${NUMBER}\\s*(%\\s*of|percent of|times|multiplied by|x|×|\\*|plus|\\+|minus|-|−|divided by|/|÷)\\s*${NUMBER}\\s*[?.!=]*$`, "i");
const work = {
  times: (a, b) => a * b, plus: (a, b) => a + b, minus: (a, b) => a - b, divided: (a, b) => a / b, share: (a, b) => (a * b) / 100
};
const kind = (op) => (/of$/i.test(op) ? "share" : /^(times|mult|x|×|\*)/i.test(op) ? "times" : /^(plus|\+)/i.test(op) ? "plus" : /^(minus|-|−)/i.test(op) ? "minus" : "divided");

/** "17 times 24 = 408" for a question that is only a sum, or null. */
export function calculate(question) {
  const m = question.trim().match(SUM);
  if (!m) return null;
  const [a, b] = [m[1], m[3]].map((n) => Number(n.replaceAll(",", "")));
  const exact = work[kind(m[2])](a, b);
  const result = Math.round(exact * 1e4) / 1e4;
  // An endless result (10 / 3) can be rounded in many right ways, so it proves nothing.
  if (!Number.isFinite(exact) || Math.abs(exact) > 1e12 || Math.abs(exact - result) > 1e-9) return null;
  return m[2].startsWith("%") ? `${a}% of ${b} = ${result}` : `${a} ${m[2]} ${b} = ${result}`;
}
