# Stable engine

Stable checks an AI's answer before people see it. It returns a verdict, a reason, a score out of 100, and the text that is safe to show.

- Website and live demo: https://stable-ai-api-server.vercel.app
- Website code: https://github.com/afeef2109/stable.ai
- Accuracy test, with every question and verdict: [eval](eval)

## What happens to an answer

1. **Rules.** Personal numbers are removed. Prompt injection and dangerous requests are stopped before any AI model is called.
2. **Sources.** An existing answer is compared with the company's own documents, or with Wikipedia when there are none. When Stable writes the answers itself, only questions about recent events are looked up on Wikipedia.
3. **Judge.** A second AI model compares the answer with the question and the source.
4. **Second opinion.** When the judge is unsure, a stronger model decides.
5. **Decision.** Show it, use a correction instead, show it with a warning, or do not show it, always with a reason. A correction is only offered after it passes a check of its own. No proof is not treated as false: Stable says it is unsure.

## Check an answer

Make a key on the [Connect page](https://stable-ai-api-server.vercel.app/app/connect), then:

```bash
curl https://ai-reliability-engine.vercel.app/api/v1/check \
  -H "Authorization: Bearer $STABLE_KEY" \
  -H "Content-Type: application/json" \
  -d '{"question": "What is the capital of Australia?", "answer": "The capital is Sydney.", "model": "my-model"}'
```

The same page has the full reference: checks, usage, keys, health and signed webhooks.

## Run it yourself

You need Node 20 or newer, a free Supabase account, and a key for at least one AI service (OpenAI, Anthropic, Gemini, another OpenAI-style service, or OpenRouter as a backup).

```bash
npm install
cp .env.example .env.local   # then fill in your own keys
npm run dev
```

Then set up the database and sign-in as described in [docs/setup.md](docs/setup.md), which also covers going live, the tables, security and known limits.

`npm test` runs all the tests with a stand-in for the AI, so it needs no keys. `npm run accuracy` runs the accuracy test with the real AI models. `npm run accuracy:support` does the same for a support bot with company documents.

## Where things are

| Folder | What it holds |
| --- | --- |
| `lib/engine.js` | The rules, the lookup, the judge and the decision |
| `lib/providers.js`, `lib/router.js` | The AI services, and choosing between them |
| `lib/store.js` | Workspaces, keys, limits and history in Supabase |
| `lib/notify.js`, `lib/webhooks.js` | Notifications and signed webhooks |
| `pages/api/v1` | The address customers' apps call |
| `pages/api/verify.js` | The demo on the home page |
| `eval` | The accuracy test |

Stable is an early product with daily limits. It uses AI to judge AI, so it can be wrong.
