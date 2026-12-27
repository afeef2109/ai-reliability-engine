# How Stable is built

```
customer's app, website
        │  question + answer
        ▼
 Gateway          lib/api.js, lib/rules.js, lib/privacy.js
   who is asking, limits, size, fixed rules, personal data taken out
        ▼
 Sources          lib/lookup.js, lib/calculate.js, lib/sources.js
   company documents, or a calculation, Wikipedia and web search (when set up)
        ▼
 Router           lib/router.js  ──▶  AI services: lib/providers.js
   which service, in what order, what happens when one fails
        ▼
 Verification     lib/engine.js, lib/evidence.js
   the answer is split into claims, and each claim compared with the sources
        ▼
 Decision         lib/engine.js, lib/result.js
   passed, corrected, blocked or uncertain
        ▼
 Record and tell  lib/store.js, lib/events.js, lib/webhooks.js, lib/alerts.js
   history, usage, notifications, webhooks, email (after the reply was sent)
```

Each file can be tested alone, and `test/` does so. There is no LiteLLM or other gateway product in between: each AI service has a small adapter in `lib/providers.js`.

## Router

- **Services:** OpenAI, Anthropic, Google Gemini, Groq, Mistral, DeepSeek, Ollama (your own computer), any other OpenAI-style service, and OpenRouter as a backup.
- **Order:** the workspace's own order first, then what was measured in the last day: speed, price or fewest failures.
- **Failure:** a timeout, error or rate limit moves the request to the next service. A service is left alone for a while after three failures in a row, and at once after a refused key or a used-up limit.
- **Same question twice:** a result of the last day is reused, unless a document, a rule, the level or the search service changed.
- **None left:** the check fails with `no_provider`, `busy` or `allowance`. Stable never makes up a result.

Adding a service: add an entry to `PROVIDERS` in `lib/providers.js` with its models, key name and `call`, a price to `PRICES`, and a test to `test/router.test.mjs`.

## Claims and evidence

The judging AI lists the claims and points at lines in the sources. Its word is not enough: Stable looks the line up in the source itself. A line that is not there, or that lacks the numbers in the claim, proves nothing.

| Class | Meaning |
| --- | --- |
| `SUPPORTED` | A source proves it |
| `CONTRADICTED` | A source says something that cannot be true at the same time |
| `OUTDATED` | A source shows it was true once and is not now |
| `INSUFFICIENT_EVIDENCE` | No good source, or good sources disagree. This does not mean false |
| `UNVERIFIABLE` | Nobody could check it, such as a prediction |
| `NOT_A_FACTUAL_CLAIM` | An opinion |

Sources are rated by who runs them (`lib/sources.js`). A company's document has the last word about the company. An unknown website alone proves nothing, and neither does a looked-up line that is about something else. For a question about something that changes, a page over a year old proves nothing. When two good sources disagree, both are shown and the answer is uncertain.

## Levels

| | Fast | Standard | Deep |
| --- | --- | --- | --- |
| Company documents | yes | yes | yes |
| Wikipedia and web search, without documents | no | yes | yes |
| Second opinion | no | when the first AI is unsure | always, and both must agree |
| Passes without proof | no | common knowledge only, marked `verified: false` | no |
| Corrections | not offered, because they are not checked | after a check of their own | after a check of their own |

"Pass only what a source proves" gives Standard the strictness of Deep.

## Decision

| Status | When | Shown |
| --- | --- | --- |
| `passed` | No mistake found | the answer |
| `corrected` | Wrong, and the correction passed its own check | the correction |
| `blocked` | Unsafe, made up, or wrong with nothing better to show | nothing |
| `uncertain` | Not confirmed, or wrong with a correction that could not be confirmed | the answer with a warning, or nothing |

Each company can choose to block instead of correct or warn.

## Database

See [setup.md](setup.md#tables). `supabase/reliability.sql` is the newest file. The engine looks whether it has been run, and works without it.
