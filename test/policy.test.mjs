// The home page demo: a visitor's own policy and an answer to check against it.
import test, { after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { startModelServer, script, model, call } from "./support/model-server.mjs";
import { wiki } from "./support/wikipedia.mjs";

const server = await startModelServer();
after(() => server.close());
const { default: demo } = await import("../pages/api/verify.js");
beforeEach(() => { wiki.pages = []; wiki.asked = []; });

const policy = "Unused items can be returned within 14 days of delivery.\n\nReturn shipping costs AED 25.";
const line = "Unused items can be returned within 14 days of delivery.";
const wrong = { classification: "IncorrectFact", reason: "The policy says 14 days", highlight: "60 days", safe_answer: "You can return unused items within 14 days of delivery.", claims: [{ claim: "return within 60 days", about: "company", status: "contradicted", source: 1, quote: line }] };
const ask = (body) => call(demo, { body: { prompt: "How long do I have to return it?", answer: "You have 60 days.", policy, ...body } });

test("an answer that breaks the policy is replaced, with the line that proves it", async () => {
  script({ verdict: wrong });
  const r = await ask();
  assert.equal(r.code, 200);
  assert.deepEqual([r.body.failure, r.body.show, r.body.claims[0].quote, r.body.correctionFrom], ["IncorrectFact", wrong.safe_answer, line, "source"]);
  assert.deepEqual(r.body.outputs, ["You have 60 days."]);
  assert.equal(wiki.asked.length, 0);
});

test("a policy that is missing what the answer says gives a warning, not a pass", async () => {
  script({ verdict: { classification: "Pass", claims: [{ claim: "open on Sunday", about: "company", status: "not_covered" }] } });
  assert.equal((await ask({ answer: "We are open on Sunday." })).body.failure, "Unverified");
});

test("without a verdict there is an error, never a pass", async () => {
  script({ verdict: "no idea" });
  const r = await ask();
  assert.equal(r.code, 502);
  assert.equal(r.body.failure, undefined);
});

test("an answer and a policy are both needed, and both have a limit", async () => {
  script();
  for (const body of [{ policy: "" }, { answer: " " }, { policy: 7 }, { answer: "a".repeat(601) }, { policy: "a".repeat(4001) }])
    assert.equal((await ask(body)).code, 400, JSON.stringify(body).slice(0, 40));
  assert.equal(model.sent.length, 0);
});

test("personal data in the policy never reaches the AI", async () => {
  script({ verdict: wrong });
  await ask({ policy: `${policy}\n\nCall Sara on +971 50 123 4567.` });
  assert.ok(!model.sent.join().includes("123 4567"));
});
