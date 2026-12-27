# API

Address: `https://ai-reliability-engine.vercel.app/api/v1`. Send `Authorization: Bearer <key>`. The same reference, with code samples, is in the app under Keys and docs.

| Request | What it does | Who |
| --- | --- | --- |
| `POST /check` | Checks an answer | key or signed-in person |
| `GET /check/{id}` | One check again | key or person |
| `GET /history` | Checks, newest first: `limit`, `cursor`, `status`, `q`, `application_id`, `from`, `to` | key or person |
| `GET /usage` | Limits today and totals, `days` | key or person |
| `GET /providers` | AI services, their state and measurements, `days` | key or person |
| `GET /health` | Whether Stable works | everyone |
| `GET`, `POST /keys`, `DELETE /keys/{id}` | API keys | owner or admin, signed in |
| `GET`, `POST /webhooks` | Webhooks, and the events they can listen to | owner or admin, signed in |
| `GET`, `PATCH`, `POST`, `DELETE /webhooks/{id}` | Secret, events, test call, delete | owner or admin, signed in |
| `GET`, `PATCH /workspace` | Name and settings | signed in; changes need an owner or admin |

## A check

```json
{
  "question": "What is the capital of Australia?",
  "answer": "The capital is Sydney.",
  "application_id": "support-bot",
  "verification_level": "standard"
}
```

Also possible: `model`, `context`, `documents`, `verification_policy`, `allow_free_ai`, `organization_id`.

The reply, shortened:

```json
{
  "verification_id": "...",
  "status": "corrected",
  "original_answer": "The capital is Sydney.",
  "final_answer": "The capital of Australia is Canberra.",
  "verified": true,
  "confidence": 20,
  "claims": [{ "text": "The capital is Sydney", "classification": "CONTRADICTED", "quote": "...", "source": { "title": "Canberra", "url": "..." } }],
  "evidence_items": [{ "claim": "...", "stance": "contradicts", "title": "Canberra", "url": "...", "excerpt": "...", "source_type": "encyclopedia", "authority": "medium", "date": "...", "retrieved_at": "...", "confidence": "medium" }],
  "corrections": [{ "original": "...", "corrected": "...", "source": "source", "verified": true }],
  "checked_against": { "company_documents": "not_used", "calculation": "not_used", "wikipedia": "used", "web_search": "not_configured" },
  "verification_level": "standard",
  "complete": true,
  "model_usage": [{ "provider": "...", "model": "...", "task": "judge", "ok": true, "latency_ms": 0, "input_tokens": 0, "output_tokens": 0, "cost_usd": null }],
  "latency_ms": 0,
  "created_at": "..."
}
```

Show `final_answer`. When it is `null`, show nothing. `confidence` is an estimate from fixed rules, not a measured probability.

**Older names.** Everything the first version returned is still there. Two things differ from the requested design, so that existing apps keep working: `evidence` stays one word (`confirmed`, `partly`, `none`, `contradicted`), with the list in `evidence_items`, and `decision` stays next to `status`.

## Errors

Every error is `{ "error": "for people", "code": "for_a_program" }`. The safest choice after an error is not to show the unchecked answer.

| Status | Codes |
| --- | --- |
| 400 | `bad_request` |
| 401 | `unauthorized` |
| 403 | `forbidden`, `free_ai_not_allowed` |
| 404 | `not_found` |
| 429 | `rate_limit`, `daily_limit`, with `Retry-After` |
| 502, 503 | `no_provider`, `busy`, `no_verdict`, `unavailable`, `update_needed` and others. The check was not counted |

## Events

`answer.incorrect`, `answer.corrected`, `answer.blocked`, `answer.uncertain`, `check.failed`, `provider.failed`, `usage.high`, `mistakes.rising`, and on the dashboard only `webhook.failed`.

Only `answer.incorrect` carries the question and answer, with personal data taken out. The others are not about one answer or are sent without its text. `check.failed`, `provider.failed` and `webhook.failed` are sent at most once an hour, `usage.high` and `mistakes.rising` at most once a day. Calls are signed (`Stable-Signature`), tried up to three times, and logged. Email is sent for wrong answers only.

`mistakes.rising` compares one `application_id` with itself: the last 24 hours against the 7 days before. It is sent when both have at least 5 answers, the last day has at least 3 mistakes, and the share of mistakes is at least 20 points higher. A mistake is an answer that was corrected or blocked.

An `application_id` that starts with `audit:` belongs to a report in the Audit tool. Those checks are kept in the history but send no alerts, because the answers are old.
