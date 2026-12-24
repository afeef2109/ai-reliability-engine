# Stable engine

Stable checks an AI's answer before people see it. It returns a verdict, a reason, a score out of 100, and the text that is safe to show.

- Website and live demo: https://stable-ai-api-server.vercel.app
- Website code: https://github.com/afeef2109/stable.ai
- Accuracy test, with every question and verdict: [eval](eval)

## What happens to an answer

1. **Rules.** Personal numbers are removed. Prompt injection and dangerous requests are stopped before any AI model is called.
2. **Current source.** Questions about recent events are looked up on Wikipedia.
3. **Judge.** A second AI model compares the answer with the question and the source.
4. **Decision.** The answer is passed, corrected or blocked. If a recent fact cannot be confirmed, Stable says so and does not guess.

## Check an answer

Make a key on the [Connect page](https://stable-ai-api-server.vercel.app/app/connect), then:

```bash
curl https://ai-reliability-engine.vercel.app/api/v1/check \
  -H "Authorization: Bearer $STABLE_KEY" \
  -H "Content-Type: application/json" \
  -d '{"prompt": "What is the capital of Australia?", "answer": "The capital is Sydney."}'
```

## Run it yourself

You need Node 20 or newer, and free accounts at OpenRouter and Supabase.

```bash
npm install
cp .env.example .env.local   # then fill in your own keys
npm run dev
```

Run `supabase/schema.sql` and then `supabase/automations.sql` in the Supabase SQL editor once.

`npm test` runs all the tests with a stand-in for the AI, so it needs no keys. `npm run accuracy` runs the accuracy test with the real AI models.

## Where things are

| Folder | What it holds |
| --- | --- |
| `lib/engine.js` | The rules, the lookup, the judge and the decision |
| `lib/store.js` | Accounts, keys, limits and history in Supabase |
| `pages/api/v1` | The address customers' apps call |
| `pages/api/verify.js` | The demo on the home page |
| `eval` | The accuracy test |

Stable is an early product. It runs on free AI models today, with daily limits.
