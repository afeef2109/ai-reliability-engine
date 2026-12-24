/*
  The AI companies Stable can use, each behind the same small interface.

  Every provider has its own key, address, models, time limit and error handling. One is
  switched on by setting its key in the environment; nothing else in Stable knows which
  company answered.

    call({ model, system, user, maxTokens, temperature, json, timeout, signal })
      -> { text, model, usage: { input, output } }     or throws ProviderError

  Request formats and list prices were read from each company's documentation on
  24 December 2026. Prices are US dollars per million tokens and only used for estimates.
*/

const env = (name, fallback = "") => process.env[name] || fallback;
const list = (name, fallback) => (process.env[name] ? process.env[name].split(",").map((x) => x.trim()).filter(Boolean) : fallback);

export class ProviderError extends Error {
  constructor(message, { status = null, retryAfterMs = null, kind = "error" } = {}) {
    super(message);
    this.status = status;
    this.retryAfterMs = retryAfterMs;
    this.kind = kind; // error, timeout, network, empty, refused
  }
}

function retryAfter(headers) {
  const v = headers.get("retry-after");
  if (!v) return null;
  const seconds = Number(v);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(v) - Date.now();
  return Number.isFinite(ms) && ms > 0 ? Math.min(ms, 3_600_000) : null;
}

async function post(url, headers, body, { timeout, signal }) {
  const limit = AbortSignal.timeout(Math.max(1, Math.round(timeout)));
  let res;
  let data;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, limit]) : limit
    });
    data = await res.json().catch(() => null);
  } catch (e) {
    if (signal?.aborted) throw e;
    if (limit.aborted) throw new ProviderError("took too long", { kind: "timeout" });
    throw new ProviderError("could not be reached", { kind: "network" });
  }
  // Only the status is kept: error texts can repeat the prompt or part of a key.
  if (!res.ok) throw new ProviderError(`replied ${res.status}`, { status: res.status, retryAfterMs: retryAfter(res.headers) });
  if (!data) throw new ProviderError("sent an unreadable reply", { status: res.status });
  // OpenRouter can report a failure inside a successful reply.
  if (data.error) throw new ProviderError("reported an error", { status: Number(data.error.code) || null });
  return data;
}

const messages = ({ system, user }) => [{ role: "system", content: system }, { role: "user", content: user }];

function fromChat(r, model) {
  const choice = r.choices?.[0];
  if (choice?.finish_reason === "content_filter" || choice?.message?.refusal) throw new ProviderError("declined to answer", { kind: "refused" });
  return {
    text: (choice?.message?.content || "").trim(),
    model: r.model || model,
    usage: { input: r.usage?.prompt_tokens ?? null, output: r.usage?.completion_tokens ?? null }
  };
}

const PROVIDERS = {
  openai: {
    name: "OpenAI",
    key: () => env("OPENAI_API_KEY"),
    models: () => ({ fast: list("OPENAI_FAST_MODELS", ["gpt-6-luna"]), strong: list("OPENAI_STRONG_MODELS", ["gpt-6.2-sol"]) }),
    call: async (q) => {
      const r = await post(`${env("OPENAI_BASE_URL", "https://api.openai.com/v1")}/chat/completions`, { Authorization: `Bearer ${env("OPENAI_API_KEY")}` }, {
        model: q.model,
        messages: messages(q),
        // Hidden thinking counts towards the limit, so models that always think get more room.
        max_completion_tokens: /luna|terra/.test(q.model) ? q.maxTokens : q.maxTokens + 4000,
        reasoning_effort: /luna|terra/.test(q.model) ? "none" : "low",
        ...(q.json ? { response_format: { type: "json_object" } } : {})
      }, q);
      return fromChat(r, q.model);
    }
  },

  anthropic: {
    name: "Anthropic",
    key: () => env("ANTHROPIC_API_KEY"),
    models: () => ({ fast: list("ANTHROPIC_FAST_MODELS", ["claude-haiku-5-5"]), strong: list("ANTHROPIC_STRONG_MODELS", ["claude-sonnet-5-6"]) }),
    call: async (q) => {
      const quick = q.model.includes("haiku");
      const r = await post(`${env("ANTHROPIC_BASE_URL", "https://api.anthropic.com")}/v1/messages`, {
        "x-api-key": env("ANTHROPIC_API_KEY"),
        "anthropic-version": "2023-06-01"
      }, {
        model: q.model,
        system: q.system,
        messages: [{ role: "user", content: q.user }],
        max_tokens: quick ? q.maxTokens : q.maxTokens + 4000,
        // Temperature is not accepted by current Claude models. Only Haiku can switch thinking off.
        ...(quick ? { thinking: { type: "disabled" } } : { output_config: { effort: "low" } })
      }, q);
      if (r.stop_reason === "refusal") throw new ProviderError("declined to answer", { kind: "refused" });
      return {
        text: (r.content || []).filter((b) => b.type === "text").map((b) => b.text).join("").trim(),
        model: r.model || q.model,
        usage: { input: r.usage?.input_tokens ?? null, output: r.usage?.output_tokens ?? null }
      };
    }
  },

  gemini: {
    name: "Google Gemini",
    key: () => env("GEMINI_API_KEY"),
    models: () => ({ fast: list("GEMINI_FAST_MODELS", ["gemini-3.5-flash-lite"]), strong: list("GEMINI_STRONG_MODELS", ["gemini-3.6-flash"]) }),
    call: async (q) => {
      const quick = q.model.includes("lite");
      const r = await post(`${env("GEMINI_BASE_URL", "https://generativelanguage.googleapis.com/v1beta")}/models/${encodeURIComponent(q.model)}:generateContent`, {
        "x-goog-api-key": env("GEMINI_API_KEY")
      }, {
        systemInstruction: { parts: [{ text: q.system }] },
        contents: [{ role: "user", parts: [{ text: q.user }] }],
        generationConfig: {
          maxOutputTokens: quick ? q.maxTokens : q.maxTokens + 4000,
          thinkingConfig: { thinkingLevel: quick ? "MINIMAL" : "LOW" },
          ...(q.json ? { responseMimeType: "application/json" } : {})
        }
      }, q);
      const candidate = r.candidates?.[0];
      if (r.promptFeedback?.blockReason || ["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION"].includes(candidate?.finishReason)) {
        throw new ProviderError("declined to answer", { kind: "refused" });
      }
      const u = r.usageMetadata;
      return {
        text: (candidate?.content?.parts || []).filter((p) => p.text && !p.thought).map((p) => p.text).join("").trim(),
        model: r.modelVersion || q.model,
        usage: { input: u?.promptTokenCount ?? null, output: u ? (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) : null }
      };
    }
  },

  // Any other service that copies OpenAI's chat format, including a model a company hosts itself.
  compatible: {
    name: env("COMPATIBLE_NAME", "Other provider"),
    key: () => (env("COMPATIBLE_BASE_URL") && list("COMPATIBLE_FAST_MODELS", []).length ? env("COMPATIBLE_API_KEY") : ""),
    models: () => ({ fast: list("COMPATIBLE_FAST_MODELS", []), strong: list("COMPATIBLE_STRONG_MODELS", []) }),
    call: async (q) =>
      fromChat(await post(`${env("COMPATIBLE_BASE_URL").replace(/\/$/, "")}/chat/completions`, { Authorization: `Bearer ${env("COMPATIBLE_API_KEY")}` }, {
        model: q.model, messages: messages(q), max_tokens: q.maxTokens, temperature: q.temperature
      }, q), q.model)
  },

  // Optional. Used only after the direct providers, or alone while no direct key is set.
  openrouter: {
    name: "OpenRouter",
    backup: true,
    key: () => env("OPENROUTER_API_KEY"),
    // Do not use "openrouter/free": it picks a random model on every call. A "+" list is one
    // request in which OpenRouter itself moves on to the next model when the first is down.
    models: () => ({
      write: [list("STABLE_ANSWER_MODELS", ["nvidia/nemotron-3.5-lightning:free", "nvidia/nemotron-3.5-super-vl:free", "google/gemma-4-31b-it:free"]).join("+")],
      fast: [list("STABLE_EVAL_MODELS", ["nvidia/nemotron-3.5-super-vl:free", "nvidia/nemotron-3.5-lightning:free", "nvidia/nemotron-3-ultra-550b-a55b:free"]).join("+")],
      strong: list("STABLE_STRONG_MODELS", ["nvidia/nemotron-3-ultra-550b-a55b:free"])
    }),
    call: async (q) => {
      const models = q.model.split("+");
      return fromChat(await post(`${env("OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1")}/chat/completions`, {
        Authorization: `Bearer ${env("OPENROUTER_API_KEY")}`,
        "HTTP-Referer": "https://stable-ai-api-server.vercel.app",
        "X-Title": "Stable"
      }, {
        model: models[0], models, messages: messages(q), max_tokens: q.maxTokens, temperature: q.temperature,
        // Free models can spend the whole limit on hidden reasoning, so it is turned off.
        reasoning: { enabled: false }
      }, q), models[0]);
    }
  }
};

const PRICES = [
  [/^gpt-6-luna/, 0.1, 0.5],
  [/^gpt-6\.2-sol/, 2, 10],
  [/^claude-haiku-5-5/, 0.1, 0.5],
  [/^claude-sonnet-5-6/, 2, 10],
  [/^gemini-3\.5-flash-lite/, 0.3, 2.5],
  [/^gemini-3\.6-flash/, 1.5, 7.5], // the price from 1 January 2027
  [/:free$/, 0, 0]
];
const priceOf = (model) => PRICES.find(([re]) => re.test(model))?.slice(1) || null;

/** List price of one call in dollars, or null when the price or the token count is unknown. */
export function estimate(model, usage) {
  const p = priceOf(model);
  if (!p || usage?.input == null || usage?.output == null) return null;
  return (usage.input * p[0] + usage.output * p[1]) / 1e6;
}
/** For comparing models: a check reads about four times as much as it writes. Unknown is dearest. */
export const relativePrice = (model) => {
  const p = priceOf(model.split("+")[0]);
  return p ? p[0] * 4 + p[1] : Infinity;
};

export const provider = (id) => PROVIDERS[id];
/** Ids of the providers with a key, in the order set by STABLE_PROVIDERS. */
export const configuredProviders = () =>
  list("STABLE_PROVIDERS", Object.keys(PROVIDERS)).filter((id) => Object.hasOwn(PROVIDERS, id) && PROVIDERS[id].key());

/** The company behind a model name a customer sends, or null. */
export function familyOf(model = "") {
  const m = String(model).toLowerCase();
  if (/claude|anthropic/.test(m)) return "anthropic";
  if (/gemini|google/.test(m)) return "gemini";
  if (/gpt|openai|\bo\d\b/.test(m)) return "openai";
  return null;
}
