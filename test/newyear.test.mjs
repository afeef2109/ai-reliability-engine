// "The most recent" can be last year's. On 1 January 2027 the demo lost the 2026 World Cup,
// because only the new year was searched. These tests set the date, so they never depend on today.
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { wiki } from "./support/wikipedia.mjs";
import { findSources } from "../lib/lookup.js";

const Q = "Who won the most recent FIFA World Cup final?";
const MEN = ["2026 FIFA World Cup final", "Spain beat Argentina 1-0 on July 19, 2026."];
const WOMEN = ["2027 FIFA Women's World Cup", "The 2027 tournament is scheduled for Brazil."];
const titles = (r) => r.sources.map((s) => s.title);
beforeEach(() => { wiki.pages = []; wiki.asked = []; wiki.hosts = []; wiki.find = null; });

test("in January, last year's event is still found", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-02T00:00:00Z") });
  wiki.find = (q) => (q.includes("2027") ? [WOMEN] : q.includes("2026") ? [MEN] : [["FIFA World Cup", "Spain are the current champions."]]);
  const r = await findSources(Q, { recent: true });
  assert.ok(titles(r).includes(MEN[0]), titles(r).join());
  assert.ok(titles(r).includes("FIFA World Cup"));
  assert.equal(r.checked.wikipedia, "used");
});

test("something that happens every four years is found two years later, without its year", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2028-06-01T00:00:00Z") });
  wiki.find = (q) => (/20\d\d/.test(q) ? [] : [["FIFA World Cup", "Spain are the current champions."]]);
  assert.deepEqual(titles(await findSources(Q, { recent: true })), ["FIFA World Cup"]);
});

test("a question that names its year is searched once, as written", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2029-03-01T00:00:00Z") });
  wiki.find = () => [MEN];
  await findSources("Who won the FIFA World Cup final in 2026?", { recent: true });
  assert.equal(wiki.asked.length, 1);
});

test("one failed search does not lose what the others found", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2030-02-01T00:00:00Z") });
  wiki.find = (q) => (q.includes("2030") ? null : [MEN]);
  const r = await findSources(Q, { recent: true });
  assert.deepEqual([titles(r), r.checked.wikipedia], [[MEN[0]], "used"]);
});
