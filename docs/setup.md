# Setting up and running Stable

Stable is two apps and one database:

```
customer's app ──key──▶ engine (this repo) ──▶ OpenAI / Anthropic / Gemini / other
website and app ─sign-in─▶ engine          ──▶ OpenRouter, only as a backup
        │                    │
        └──── Supabase ──────┘   accounts, history, settings (row-level security)
```

The website reads its own workspace from Supabase. Everything that changes keys, settings, webhooks or the team goes through the engine, which checks the person's role and writes the audit log.

## Put it live

Do the steps in this order. The old engine keeps working after step 1.

1. **Database.** In Supabase, open the SQL editor and run each file in `supabase/` that has not been run yet, once, in this order: `schema.sql`, `automations.sql`, `evidence.sql`, `platform.sql`, `reliability.sql`. `platform.sql` gives every existing account its own workspace and moves its keys and checks there. `reliability.sql` adds columns only, can be run before or after the engine is deployed, and starts working within a minute. After it, documents are no longer sent to free AI services until an admin allows it under AI services. Make a backup first if the data matters.
2. **Sign-in.** In Supabase, under Authentication:
   - Add `https://<your website>/app` to the redirect addresses.
   - Turn on GitHub, email, and "Confirm email".
   - Connect your own email sender (SMTP). The built-in one is only for trying things out: it sends very few emails, and only to your own Supabase team. Until then, customers should use GitHub.
3. **Engine.** Add the settings from [`.env.example`](../.env.example) to the engine's Vercel project, then deploy it. Open `/api/v1/health`: `status` and `database` should be `ok`, and `providers` should list your AI services. The engine makes several database requests for each check, so it must run close to the database: `regions` in `vercel.json` is Tokyo (`hnd1`), the same place as the Supabase project. Change it if the database moves. A free Gemini key is skipped for people in Europe and the UK, for unknown places and for customers' apps, because Google's terms ask for a paid key there; set `GEMINI_PAID=true` once billing is on.
4. **Website.** Deploy it after the engine, because it asks for the newest addresses. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`, then deploy it.
5. **Try it.** Sign in, open Demo and run the five examples.

To go back, redeploy the previous version of both apps in Vercel. The new tables do no harm to the old version.

## AI services

`lib/router.js` picks the service for each request.

- **What it goes by:** success, speed and list price of each model in the last day, from the `model_calls` table. Each workspace chooses speed, price or fewest failures. A model with no measurements goes first, so that it gets some.
- **When one fails:** a timeout, error or rate limit moves the request to the next service at once. After three failures in a row a service is left alone for a while.
- **Fairness:** when a customer says which model wrote the answer, another company's model is preferred as the judge.
- **An order of your own:** each workspace can put services in order or switch them off, under AI services.
- **OpenRouter** is last unless a workspace puts it earlier. With no other key set, it is the only one, so add at least two others.

Free models come and go, and answer "too busy" at times. On 26 December 2026 the free model that used to give second opinions did not answer at all. Look at AI services now and then, and use a paid service for real customers.

Free tiers may use what you send to improve the provider's products, and some providers require the account holder to be an adult. Read each provider's terms before sending customers' data.

## Tables

| Asked for | Table |
| --- | --- |
| users | `auth.users`, managed by Supabase. Stable never sees a password |
| organizations, organization_members | `organizations`, `organization_members`, `organization_invitations` |
| api_keys | `api_keys`, only a hash of each key |
| verifications | `checks` |
| verification_claims, verification_evidence, corrections | inside `checks`: `claims`, `sources`, `show`, `correction_from`, `correction_checked`. They are always written and read together |
| notifications | `notifications` |
| webhooks | `webhooks`, `webhook_deliveries` |
| automation_rules | `organization_settings` |
| usage_records | `daily_usage`, `rate_counters`, `request_logs` |
| model_providers | settings on the server, with measurements in `model_calls`. Provider keys are never in the database |
| audit_logs | `audit_logs` |
| documents to compare with | `documents` |

Every table has row-level security: a signed-in person can only read their own workspaces.

## Security

- API keys and invitation links are stored as SHA-256 hashes and shown once.
- Webhook calls are signed, go to `https` only, and never to private network addresses.
- Documents go to free AI services only when the company allows it. What is sent to whom is in [data.md](data.md).
- Text from customers, documents, Wikipedia and web pages is given to the AI as material to judge, never as instructions. A quote only counts as proof if it is really in the source.
- Emails and card, bank, phone and ID numbers are removed before checking and saving.
- The request log never holds questions or answers. Each workspace chooses how long to keep its checks.

## Tests

`npm test` runs everything without any key: a real Postgres in memory, and stand-ins for the AI services, Wikipedia and email.

| File | What it covers |
| --- | --- |
| `test/engine`, `test/evidence` | correct, wrong, mixed, made-up and unsupported answers, quotes, prompt injection |
| `test/router` | choosing a service, failover, timeouts, rate limits |
| `test/api` | keys, limits, errors, requests at the same time |
| `test/platform` | second check of corrections, roles, invitations, separation of companies, notifications, webhooks, retention |
| `test/database` | row-level security, straight against the tables |
| `test/claims` | claim classes, rating of sources, disagreement, web search, sums, levels, more kinds of personal data |
| `test/reliability` | history, providers, free AI rule, events, and a database without the newest file |
| `test/lab` | the evaluation lab's measurements and data, and a judge that lies or sends nonsense |
| `test/demo`, `test/examples` | the public demo and the code samples in the docs |

`npm run accuracy` and `npm run accuracy:support` measure accuracy with the real AI services and use up allowance. So does `npm run lab`: see [testing.md](testing.md).

## What it does not do yet

- General web search needs a Tavily key or a SearXNG server. Without one, evidence comes from documents and Wikipedia.
- Documents are text only: no PDF or Word files, and no automatic updates from a company's website.
- Whether a source is good is judged by who runs it, from a fixed list. That is a rough guide.
- Emails are sent for wrong answers only. Other events go to the dashboard and webhooks.
- There is no billing. Usage is limited each day instead.
- Invitations are links the person sends themselves. Stable does not email them.
- Old checks are deleted when the workspace is next used, not at an exact time.
- Stable uses AI to judge AI. It can be wrong, and nobody should promise otherwise.
