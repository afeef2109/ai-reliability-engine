-- Stable: levels of checking, provider choices, events and what each check used.
-- Run once in Supabase, after platform.sql: SQL Editor > New query > paste > Run.
--
-- Adds columns and deletes nothing. The engine works before and after this is run; the new
-- settings, filters and events start working within a minute of running it.

begin;

alter table public.organization_settings
  add column verification_level text not null default 'standard' check (verification_level in ('fast', 'standard', 'deep')),
  -- Pass only what a source proves, not what the checking AI is merely sure of.
  add column require_evidence boolean not null default false,
  -- Free AI plans may learn from what they are sent. Until the company allows it, its
  -- documents are not sent to them.
  add column free_ai text not null default 'no_documents' check (free_ai in ('allow', 'no_documents', 'never')),
  add column provider_order text[] not null default '{}' check (cardinality(provider_order) <= 20),
  add column providers_off text[] not null default '{}' check (cardinality(providers_off) <= 20),
  -- Which events appear under Notifications.
  add column alert_events text[] not null default '{answer.incorrect,check.failed,provider.failed,webhook.failed,usage.high}' check (cardinality(alert_events) <= 20);

alter table public.checks
  add column application_id text check (char_length(application_id) between 1 and 100), -- the customer's own name for an app
  add column verification_level text check (verification_level in ('fast', 'standard', 'deep')),
  add column details jsonb; -- which AI models and sources were used, and whether the check was complete
create index checks_application on public.checks (organization_id, application_id, created_at desc) where application_id is not null;

-- A notification can now be about something other than one answer.
alter table public.notifications
  alter column check_id drop not null,
  add column event text not null default 'answer.incorrect',
  add column detail text check (char_length(detail) <= 300);

-- Webhooks that exist already keep getting only the event they get today.
alter table public.webhooks
  add column events text[] not null default '{answer.incorrect}' check (cardinality(events) between 1 and 20);

commit;
