# Test report

Last run: 26 December 2026, on one Windows computer.

## Results

| Check | Result |
| --- | --- |
| Engine tests, `npm test` | 227 of 227 passed |
| Engine build | passed |
| Website build | passed |
| Website types, `npm run typecheck` | passed, without three unused files left from the site's template |
| Code samples in the docs | JavaScript, TypeScript, Node.js and Python: syntax or types checked, not run against the live address |
| Whole product by hand, on this computer | sign-in, demo, dashboard, documents, free AI rule, webhooks and settings, on a computer and phone size. The AI and the sign-in were stand-ins |
| Lint | neither repository has a linter |

The engine tests need no keys. They use a real Postgres in memory and stand-ins for AI services, Wikipedia, web search and email.

## Evaluation lab

`npm run lab` sends cases through the real engine and AI services. There are 35 cases in 11 categories, and 5 more with nonsense replies that run in `npm test`. The last result is in [eval/lab/RESULTS.md](../eval/lab/RESULTS.md).

On 26 December, 12 cases at the Standard level: all 10 bad answers were held back, both good answers passed, and all 5 corrections contained the right fact. Two of the 12 did not get exactly the expected result. With so few cases, written by us, **this is not an accuracy figure for Stable, and it must not be used as one.**

What it showed:

- "Yes, it is open until 9 pm" was replaced by a sentence saying that the hours cannot be confirmed. That is safe, but it is labelled a correction, and an unrelated Wikipedia page was used as evidence.
- An invented study was held back, but as uncertain and not as blocked, with an unrelated line shown as proof against it.

Changed after that run: a made-up answer with no confirmed replacement is now blocked, and a looked-up line that is about something else no longer counts as proof.

On 27 December, with that change, the same 12 cases: all 10 bad answers were held back, both good answers passed, and 11 of the 12 got exactly the expected result. The invented study was blocked, and no unrelated line was shown as proof. "Yes, it is open until 9 pm" is still labelled a correction.

## Not tested

| What | What it needs |
| --- | --- |
| OpenAI, Anthropic, Groq, Mistral, DeepSeek, Ollama with real requests | a key, or an Ollama server. Their request formats are tested against stand-ins |
| Google Gemini in this round | the key is only on Vercel |
| Tavily and SearXNG with real searches | a key or a server |
| `reliability.sql` on the real Supabase project | someone has to run it. It passed on Postgres in memory |
| Real emails and customers' webhook servers in this round | sent to stand-ins |
| Many customers at the same time | a load test on a paid plan |
