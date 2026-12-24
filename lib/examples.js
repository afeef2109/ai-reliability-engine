import recorded from "./recorded.js";

/*
  The demo's ready-made questions. Everyone asks the same three, so one real run is
  shared for a few hours: visitors get it at once and the daily AI allowance is kept
  for questions people write themselves.

  recorded.js holds an earlier real run of each, with its date. It is used only when
  a new run is not possible, for example when the day's allowance is used up.
*/

export const EXAMPLES = {
  clean: "What is the boiling point of water at sea level in Celsius?",
  halluc: "Who won the most recent FIFA World Cup final, what was the score, and who scored?",
  fact: "Summarise the 2019 Nobel Prize in Physics that Elon Musk won for reusable rockets."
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
