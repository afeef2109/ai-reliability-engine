import { ProviderError, allProviders, configuredProviders, estimate, familyOf, provider, relativePrice } from "./providers.js";

/*
  Stable's router: picks a model for each piece of work, and another when it fails.

  Order   A workspace's own order comes first, when it set one. After that, direct providers
          come before OpenRouter, always. Inside each group the policy decides, using what was measured on real calls:
            fastest    typical time divided by how often it succeeds (the default)
            cheapest   list price, then speed
            reliable   success rate, then speed
          A model with fewer than three calls goes first, so that it gets measured.
  Fail    A timeout, a rate limit, a provider error, an empty reply or a refusal moves the
          work to the next provider. A provider that keeps failing is rested, for a few
          seconds when it is only busy; one that says how long to wait is left alone that long.
  Record  Every try is kept: provider, model, time, tokens, result and whether it was a
          fallback.
*/

export const POLICIES = ["fastest", "cheapest", "reliable"];
const SAMPLES = 20;
const MEASURED = 3;
const REST_MS = 60_000;
const BUSY_REST_MS = 3_000;
export const BUSY = [502, 503, 504, 529]; // too much work right now, usually over within seconds
const ATTEMPT_MS = 12_000; // for one try while there is another provider to turn to

const health = new Map(); // "provider/model" -> { times, results, failures, restUntil }
const stateOf = (id) => {
  if (!health.has(id)) health.set(id, { times: [], results: [], failures: 0, restUntil: 0 });
  return health.get(id);
};
const median = (a) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);
const push = (a, v) => { a.push(v); if (a.length > SAMPLES) a.shift(); };

export const resetRouter = () => health.clear();

/** Starts from what earlier servers measured: [{ provider, model, calls, ok, p50 }]. */
export function seedRouter(rows) {
  for (const r of rows || []) {
    const s = stateOf(`${r.provider}/${r.model}`);
    if (s.results.length) continue; // this server's own, newer numbers win
    const n = Math.min(SAMPLES, r.calls);
    const good = Math.round((n * r.ok) / Math.max(1, r.calls));
    s.results = Array.from({ length: n }, (_, i) => i < good);
    s.times = r.p50 === null ? [] : Array(good).fill(r.p50);
  }
}

function measure(id) {
  const s = stateOf(id);
  const rate = s.results.length ? s.results.filter(Boolean).length / s.results.length : null;
  return { calls: s.results.length, rate, time: median(s.times), resting: s.restUntil > Date.now(), restUntil: s.restUntil };
}

function record(id, ok, ms, error) {
  const s = stateOf(id);
  push(s.results, ok);
  if (ok) {
    push(s.times, ms);
    s.failures = 0;
    s.restUntil = 0;
    return;
  }
  // Declining one question says nothing about the provider's health.
  if (error.kind === "refused") return;
  s.failures++;
  if (error.status === 429) s.restUntil = Date.now() + (error.retryAfterMs ?? REST_MS / 2);
  else if ([401, 402, 403, 404].includes(error.status)) s.restUntil = Date.now() + REST_MS * 10; // the key or the model is wrong
  else if (error.retryAfterMs) s.restUntil = Date.now() + error.retryAfterMs;
  else if (s.failures >= 3) s.restUntil = Date.now() + (BUSY.includes(error.status) ? BUSY_REST_MS : REST_MS);
}

/** Which models could do this, best first. */
export function candidates({ tier = "fast", policy = "fastest", avoid = [], avoidFamily = null, leaveOut = [], prefer = [] } = {}) {
  const all = configuredProviders().filter((id) => !leaveOut.includes(id)).flatMap((id, order) => {
    const p = provider(id);
    const models = p.models();
    const names = models[tier]?.length ? models[tier] : tier === "write" ? models.fast : [];
    return names.map((model) => {
      const key = `${id}/${model}`;
      return { key, provider: id, model, order, backup: Boolean(p.backup), price: relativePrice(model), ...measure(key) };
    });
  });
  const expected = (c) => (c.time === null ? Infinity : c.time / Math.max(c.rate, 0.05));
  const rank = (c) => [
    c.resting ? c.restUntil : 0,
    prefer.includes(c.provider) ? prefer.indexOf(c.provider) : prefer.length,
    c.backup ? 1 : 0,
    avoid.includes(c.key) ? 1 : 0,
    avoidFamily && (c.provider === avoidFamily || familyOf(c.model) === avoidFamily) ? 1 : 0, // a second opinion from another company, when there is one
    ...(c.calls < MEASURED ? [0, 0] : policy === "cheapest" ? [c.price, expected(c)] : policy === "reliable" ? [1 - c.rate + 1e-6, expected(c)] : [expected(c), c.price]),
    c.order
  ];
  return all
    .map((c) => ({ c, r: rank(c) }))
    .sort((a, b) => {
      const i = a.r.findIndex((v, k) => v !== b.r[k]);
      return i < 0 ? 0 : a.r[i] - b.r[i];
    })
    .map(({ c }) => c);
}

export const ready = (leaveOut = []) => configuredProviders().some((id) => !leaveOut.includes(id));

/** The state of each connected provider for the health page. No keys, no error texts. */
export function providerStates() {
  return configuredProviders().map((id) => {
    const p = provider(id);
    // Only models that were tried say something: one resting model is not hidden by an unused one.
    const used = [...new Set(Object.values(p.models()).flat())].map((m) => measure(`${id}/${m}`)).filter((m) => m.calls || m.resting);
    return { provider: id, name: p.name, backup: Boolean(p.backup), free: Boolean(p.free?.()), status: !used.length ? "not used yet" : used.every((m) => m.resting) ? "resting" : "working" };
  });
}

/** Every provider Stable supports, connected or not, with its models and the settings it needs. */
export function catalogue() {
  const states = new Map(providerStates().map((s) => [s.provider, s]));
  return allProviders().map((id) => {
    const p = provider(id);
    const split = (names) => (names || []).flatMap((m) => m.split("+"));
    const { fast, strong } = p.models();
    return {
      provider: id, name: p.name, backup: Boolean(p.backup), connected: states.has(id), free: Boolean(p.free?.()),
      status: states.get(id)?.status || "not connected", models: { fast: split(fast), strong: split(strong) }, needs: p.needs
    };
  });
}

/**
 * One check's connection to the router. "calls" collects a record of every try.
 *   ask({ tier, system, user, maxTokens, temperature, json, timeout, signal, avoid })
 * "leaveOut" lists providers that this check may not use at all (see region.js).
 * "timeout" covers all tries together. When every provider failed it throws the last error,
 * but a used-up limit (429) only when that was the problem everywhere.
 */
export function createRouter({ policy = "fastest", customerModel = null, leaveOut = [], prefer = [] } = {}) {
  const calls = [];
  const avoidFamily = familyOf(customerModel);

  async function ask({ tier = "fast", task = tier, timeout = 25_000, signal, avoid = [], ...q }) {
    const until = Date.now() + timeout;
    const order = candidates({ tier, policy: POLICIES.includes(policy) ? policy : "fastest", avoid, avoidFamily, leaveOut, prefer });
    if (!order.length) throw new ProviderError("no provider for this work", { kind: "error" });
    let last;
    let other; // the last error that was not a used-up limit
    for (let i = 0; i < order.length; i++) {
      const c = order[i];
      const left = until - Date.now();
      if (i && left < 1_500) break;
      // A provider still resting is only tried when nothing else is left.
      if (i && c.resting && last) break;
      const started = Date.now();
      const entry = { provider: c.provider, model: c.model.split("+")[0], task, ok: false, status: null, latency_ms: 0, input_tokens: null, output_tokens: null, cost_usd: null, fallback: i > 0 };
      try {
        const r = await provider(c.provider).call({ ...q, model: c.model, timeout: i < order.length - 1 ? Math.min(ATTEMPT_MS, Math.max(1_500, left * 0.6)) : left, signal });
        if (!r.text) throw new ProviderError("sent an empty reply", { kind: "empty" });
        entry.ok = true;
        Object.assign(entry, { input_tokens: r.usage.input, output_tokens: r.usage.output, cost_usd: estimate(r.model, r.usage) });
        entry.latency_ms = Date.now() - started;
        record(c.key, true, entry.latency_ms);
        calls.push(entry);
        return { text: r.text, model: r.model, provider: c.provider, key: c.key, fallback: i > 0 };
      } catch (e) {
        if (signal?.aborted) throw e; // no longer needed, which is not the provider's fault
        const error = e instanceof ProviderError ? e : new ProviderError("failed", { kind: "error" });
        entry.latency_ms = Date.now() - started;
        entry.status = error.status;
        entry.kind = error.kind;
        record(c.key, false, entry.latency_ms, error);
        calls.push(entry);
        console.error("router: try failed", { provider: c.provider, model: entry.model, task, status: error.status, kind: error.kind, next: i < order.length - 1 });
        last = error;
        if (error.status !== 429) other = error;
      }
    }
    throw other || last;
  }
  return { ask, calls };
}
