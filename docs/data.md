# What data goes where

Before anything is sent or saved, Stable removes emails, phone numbers, card and bank numbers, Emirates ID, US social security, Aadhaar and PAN numbers, and secret keys. **This works by pattern. It misses names, addresses and unusual formats, and nobody should be told that it makes a text anonymous.**

| Receiver | What it gets | When |
| --- | --- | --- |
| The AI service that judges | the question, answer, conversation, and the parts of documents or sources that fit | every check that passes the fixed rules |
| Other AI services | the same | when the first fails, for a second opinion, and to check a correction |
| Wikipedia | the main words of the question | Standard and Deep, without documents |
| Tavily or your SearXNG server | the main words of the question | the same, and only when set up |
| Supabase | the check, documents, settings, request log without texts | always |
| EmailJS | the person's email address, the app's name and a link | wrong answers, when email is on |
| Your own webhook | see [api.md](api.md#events) | when you add one |

## Free AI services

A company that offers free AI may use what it is sent to improve its products. So each workspace chooses:

- **No documents** (the default): free services never get the company's documents. If only free services are connected, those checks are refused with `free_ai_not_allowed`.
- **Everything**, or **never**.

`allow_free_ai: true` allows it for one request, but not when the workspace says never. Stable counts these as free: Gemini, Groq and Mistral, until `GEMINI_PAID`, `GROQ_PAID` or `MISTRAL_PAID` is true, and OpenRouter while one of its models ends in `:free`. Read each service's own terms: Stable cannot know what a company does with data.

Until `supabase/reliability.sql` has been run, there is no such choice and free services get everything.

## Keeping and deleting

Checks stay until someone deletes them, or for 7, 30, 90 or 365 days. The request log is kept for 30 days and never holds questions or answers.
