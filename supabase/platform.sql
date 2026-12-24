-- Stable: company workspaces, notifications, webhooks, usage and logs.
-- Run once in Supabase, after evidence.sql: SQL Editor > New query > paste > Run.
--
-- Adds to what is there and deletes nothing. Everyone who already has an account gets a
-- workspace that holds their checks, keys and documents. The engine that is live now
-- keeps working: rows it writes without a workspace are put in the person's first one.
--
-- The browser reads through the access rules below. Everything that changes a workspace
-- goes through the engine, which also writes the audit log.

begin;

create schema private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

/* ------------------------------ workspaces ------------------------------ */
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index organizations_creator on public.organizations (created_by);

create table public.organization_members (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'member')),
  email text, -- shown to teammates
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);
create index members_user on public.organization_members (user_id, created_at);

-- What Stable does for this company. One row each.
create table public.organization_settings (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  auto_fix boolean not null default false,
  block_made_up boolean not null default false,
  on_wrong text not null default 'correct' check (on_wrong in ('correct', 'block')),
  on_uncertain text not null default 'warn' check (on_uncertain in ('warn', 'block')),
  email_alerts boolean not null default false,
  dashboard_alerts boolean not null default true,
  routing text not null default 'fastest' check (routing in ('fastest', 'cheapest', 'reliable')),
  retention_days int check (retention_days in (7, 30, 90, 365)) -- null keeps checks until deleted
);

create table public.organization_invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  role text not null check (role in ('admin', 'member')),
  token_hash text not null unique,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz
);
create index invitations_organization on public.organization_invitations (organization_id, created_at desc);

-- These two run with the owner's rights, so that the access rules on the members table can
-- use them without asking themselves. They only ever answer for the person asking.
create function private.my_organizations() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select organization_id from public.organization_members where user_id = (select auth.uid())
$$;
create function private.my_admin_organizations() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select organization_id from public.organization_members
  where user_id = (select auth.uid()) and role in ('owner', 'admin')
$$;

-- The person's first workspace, made when there is none.
create function private.ensure_workspace(p_user uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  org uuid;
begin
  if p_user is null then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('workspace' || p_user::text, 0));
  select organization_id into org from public.organization_members
  where user_id = p_user order by created_at, organization_id limit 1;
  if org is null then
    insert into public.organizations (name, created_by) values ('My workspace', p_user) returning id into org;
    insert into public.organization_members (organization_id, user_id, role, email)
    values (org, p_user, 'owner', (select email from auth.users where id = p_user));
    insert into public.organization_settings (organization_id) values (org);
  end if;
  return org;
end $$;

create function public.ensure_workspace(p_user uuid) returns uuid
language sql security invoker set search_path = '' as $$ select private.ensure_workspace(p_user) $$;

revoke execute on all functions in schema private from public, anon;
revoke execute on function public.ensure_workspace(uuid) from public, anon, authenticated;
grant execute on function private.my_organizations(), private.my_admin_organizations() to authenticated;
grant execute on function private.ensure_workspace(uuid) to service_role;
grant execute on function public.ensure_workspace(uuid) to service_role;

select private.ensure_workspace(id) from auth.users;

update public.organization_settings s
set auto_fix = a.auto_fix, block_made_up = a.block_made_up, email_alerts = a.block_made_up
from public.automations a
where s.organization_id = private.ensure_workspace(a.user_id);

/* ---------------- existing tables now belong to a workspace --------------- */
alter table public.api_keys add column organization_id uuid references public.organizations (id) on delete cascade;
alter table public.documents add column organization_id uuid references public.organizations (id) on delete cascade;
alter table public.checks
  add column organization_id uuid references public.organizations (id) on delete cascade,
  add column answer_model text,             -- the customer's model, when they say which
  add column provider text,                 -- the AI company that judged it
  add column second_opinion boolean not null default false,
  add column correction_checked boolean,
  add column cached boolean not null default false,
  add column cache_key text;

update public.api_keys set organization_id = private.ensure_workspace(user_id);
update public.documents set organization_id = private.ensure_workspace(user_id);
update public.checks set organization_id = private.ensure_workspace(user_id);

create function private.fill_organization() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.organization_id is null then new.organization_id := private.ensure_workspace(new.user_id); end if;
  return new;
end $$;
revoke execute on function private.fill_organization() from public, anon;
create trigger a_fill_organization before insert on public.api_keys for each row execute function private.fill_organization();
create trigger a_fill_organization before insert on public.documents for each row execute function private.fill_organization();
create trigger a_fill_organization before insert on public.checks for each row execute function private.fill_organization();

alter table public.api_keys alter column organization_id set not null;
alter table public.documents alter column organization_id set not null;
alter table public.checks alter column organization_id set not null;
create index api_keys_organization on public.api_keys (organization_id, created_at desc);
create index documents_organization on public.documents (organization_id, created_at desc);
create index checks_organization on public.checks (organization_id, created_at desc);
create index checks_cache on public.checks (organization_id, cache_key, created_at desc) where cache_key is not null;

-- Ten documents for each workspace, instead of each person.
create or replace function public.limit_documents() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.organization_id::text, 0));
  if (select count(*) from public.documents where organization_id = new.organization_id) >= 10 then
    raise exception 'document limit reached';
  end if;
  return new;
end $$;

drop policy "read own keys" on public.api_keys;
drop policy "read own checks" on public.checks;
drop policy "delete own checks" on public.checks;
drop policy "read own documents" on public.documents;
drop policy "add own documents" on public.documents;
drop policy "delete own documents" on public.documents;

create policy "read workspace keys" on public.api_keys for select to authenticated
  using (organization_id in (select private.my_organizations()));
create policy "read workspace checks" on public.checks for select to authenticated
  using (organization_id in (select private.my_organizations()));
create policy "delete own checks, admins all" on public.checks for delete to authenticated
  using (organization_id in (select private.my_admin_organizations())
    or ((select auth.uid()) = user_id and organization_id in (select private.my_organizations())));
create policy "read workspace documents" on public.documents for select to authenticated
  using (organization_id in (select private.my_organizations()));
-- Documents decide what counts as true, so only admins change them.
create policy "admins add documents" on public.documents for insert to authenticated
  with check ((select auth.uid()) = user_id and organization_id in (select private.my_admin_organizations()));
create policy "admins delete documents" on public.documents for delete to authenticated
  using (organization_id in (select private.my_admin_organizations()));

grant select (organization_id) on public.api_keys to authenticated;
grant insert (organization_id) on public.documents to authenticated;

/* ----------------------- notifications and webhooks ----------------------- */
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  check_id uuid not null references public.checks (id) on delete cascade,
  issue text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index notifications_organization on public.notifications (organization_id, created_at desc);
create index notifications_check on public.notifications (check_id);

-- The signing secret is worked out from the server's own key and the id, so it is not here.
create table public.webhooks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  url text not null check (char_length(url) between 10 and 500 and url like 'https://%'),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index webhooks_organization on public.webhooks (organization_id);

create table public.webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  webhook_id uuid not null references public.webhooks (id) on delete cascade,
  check_id uuid references public.checks (id) on delete cascade,
  event text not null,
  ok boolean not null,
  status int,
  attempts int not null,
  error text,
  created_at timestamptz not null default now()
);
create index deliveries_organization on public.webhook_deliveries (organization_id, created_at desc);
create index deliveries_webhook on public.webhook_deliveries (webhook_id);
create index deliveries_check on public.webhook_deliveries (check_id);

/* ------------------------------ usage and logs ----------------------------- */
-- Every request to an AI company: what the router measures and what it costs.
create table public.model_calls (
  id bigint generated always as identity primary key,
  organization_id uuid references public.organizations (id) on delete cascade, -- null: the public demo
  provider text not null,
  model text not null,
  task text not null,
  ok boolean not null,
  status int,
  latency_ms int not null,
  input_tokens int,
  output_tokens int,
  cost_usd numeric(12, 8), -- estimate from list prices; null when unknown
  fallback boolean not null default false,
  created_at timestamptz not null default now()
);
create index model_calls_time on public.model_calls (created_at desc);
create index model_calls_organization on public.model_calls (organization_id, created_at desc);

-- Every request to the API, also refused ones. Holds no question or answer.
create table public.request_logs (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  api_key_id uuid references public.api_keys (id) on delete set null,
  method text not null,
  path text not null,
  status int not null,
  code text,
  time_ms int not null,
  created_at timestamptz not null default now()
);
create index request_logs_organization on public.request_logs (organization_id, created_at desc);
create index request_logs_key on public.request_logs (api_key_id);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  actor uuid references auth.users (id) on delete set null,
  action text not null,
  detail text,
  created_at timestamptz not null default now()
);
create index audit_logs_organization on public.audit_logs (organization_id, created_at desc);
create index audit_logs_actor on public.audit_logs (actor);

create table public.rate_counters (
  scope text not null,
  minute timestamptz not null,
  used int not null,
  primary key (scope, minute)
);

/* ------------------------------- access rules ------------------------------ */
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.organization_settings enable row level security;
alter table public.organization_invitations enable row level security;
alter table public.notifications enable row level security;
alter table public.webhooks enable row level security;
alter table public.webhook_deliveries enable row level security;
alter table public.model_calls enable row level security;
alter table public.request_logs enable row level security;
alter table public.audit_logs enable row level security;
alter table public.rate_counters enable row level security;

revoke all on public.organizations, public.organization_members, public.organization_settings,
  public.organization_invitations, public.notifications, public.webhooks, public.webhook_deliveries,
  public.model_calls, public.request_logs, public.audit_logs, public.rate_counters from anon, authenticated;
grant select, insert, update, delete on public.organizations, public.organization_members, public.organization_settings,
  public.organization_invitations, public.notifications, public.webhooks, public.webhook_deliveries,
  public.model_calls, public.request_logs, public.audit_logs, public.rate_counters to service_role;
grant select on public.organizations, public.organization_members, public.organization_settings, public.notifications,
  public.webhooks, public.webhook_deliveries, public.model_calls, public.request_logs, public.audit_logs to authenticated;
grant select (id, organization_id, role, created_at, expires_at, accepted_at) on public.organization_invitations to authenticated;
grant update (read_at) on public.notifications to authenticated;

create policy "read own workspaces" on public.organizations for select to authenticated
  using (id in (select private.my_organizations()));
create policy "read teammates" on public.organization_members for select to authenticated
  using (organization_id in (select private.my_organizations()));
create policy "read settings" on public.organization_settings for select to authenticated
  using (organization_id in (select private.my_organizations()));
create policy "admins read invitations" on public.organization_invitations for select to authenticated
  using (organization_id in (select private.my_admin_organizations()));
create policy "read notifications" on public.notifications for select to authenticated
  using (organization_id in (select private.my_organizations()));
create policy "mark notifications" on public.notifications for update to authenticated
  using (organization_id in (select private.my_organizations()))
  with check (organization_id in (select private.my_organizations()));
create policy "admins read webhooks" on public.webhooks for select to authenticated
  using (organization_id in (select private.my_admin_organizations()));
create policy "admins read deliveries" on public.webhook_deliveries for select to authenticated
  using (organization_id in (select private.my_admin_organizations()));
create policy "read model calls" on public.model_calls for select to authenticated
  using (organization_id in (select private.my_organizations()));
create policy "read request logs" on public.request_logs for select to authenticated
  using (organization_id in (select private.my_organizations()));
create policy "admins read audit log" on public.audit_logs for select to authenticated
  using (organization_id in (select private.my_admin_organizations()));

/* --------------------------------- functions -------------------------------- */
-- True while p_scope has made fewer than p_limit requests in this minute.
create function public.take_rate(p_scope text, p_limit int) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare
  n int;
begin
  insert into public.rate_counters (scope, minute, used) values (p_scope, date_trunc('minute', now()), 1)
  on conflict (scope, minute) do update set used = public.rate_counters.used + 1
  returning used into n;
  if n = 1 then delete from public.rate_counters where scope = p_scope and minute < now() - interval '10 minutes'; end if;
  return n <= p_limit;
end $$;

-- How each model did in the last day, for the router.
create function public.router_stats() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(t), '[]'::jsonb) from (
    select provider, model, count(*)::int as calls, (count(*) filter (where ok))::int as ok,
      (percentile_cont(0.5) within group (order by latency_ms) filter (where ok))::int as p50
    from public.model_calls where created_at > now() - interval '1 day'
    group by provider, model
  ) t
$$;

-- Everything on the dashboard, counted from the saved rows. Runs with the caller's rights,
-- so a person gets zeros for a workspace that is not theirs.
create function public.workspace_stats(p_organization uuid, p_from timestamptz, p_to timestamptz, p_zone text default 'UTC') returns jsonb
language sql stable security invoker set search_path = '' as $$
  with c as (
    select verdict, issue, source, app, time_ms, cached, answer_model, second_opinion,
      (created_at at time zone p_zone)::date as day
    from public.checks where organization_id = p_organization and created_at >= p_from and created_at < p_to
  ), m as (
    select * from public.model_calls where organization_id = p_organization and created_at >= p_from and created_at < p_to
  )
  select jsonb_build_object(
    'checked', (select count(*) from c),
    'passed', (select count(*) from c where verdict = 'passed'),
    'corrected', (select count(*) from c where verdict = 'corrected'),
    'unverified', (select count(*) from c where verdict = 'unverified'),
    'blocked', (select count(*) from c where verdict = 'blocked'),
    'incorrect', (select count(*) from c where issue in ('IncorrectFact', 'Hallucination')),
    'from_api', (select count(*) from c where source = 'api'),
    'cached', (select count(*) from c where cached),
    'typical_ms', (select percentile_cont(0.5) within group (order by time_ms) from c where not cached),
    'average_ms', (select round(avg(time_ms)) from c where not cached),
    'slow_ms', (select percentile_cont(0.95) within group (order by time_ms) from c where not cached),
    'days', (select coalesce(jsonb_agg(d order by d.day), '[]'::jsonb) from (
      select day, count(*) filter (where verdict = 'passed') as passed, count(*) filter (where verdict = 'corrected') as corrected,
        count(*) filter (where verdict = 'unverified') as unverified, count(*) filter (where verdict = 'blocked') as blocked
      from c group by day) d),
    'answer_models', (select coalesce(jsonb_agg(a order by a.checked desc), '[]'::jsonb) from (
      select answer_model as model, count(*) as checked, count(*) filter (where issue in ('IncorrectFact', 'Hallucination')) as incorrect
      from c where answer_model is not null group by answer_model order by 2 desc limit 10) a),
    'providers', (select coalesce(jsonb_agg(p order by p.calls desc), '[]'::jsonb) from (
      select provider, model, count(*) as calls, count(*) filter (where ok) as ok, count(*) filter (where fallback) as fallbacks,
        percentile_cont(0.5) within group (order by latency_ms) filter (where ok) as typical_ms,
        sum(input_tokens) as input_tokens, sum(output_tokens) as output_tokens, sum(cost_usd) as cost_usd
      from m group by provider, model) p)
  )
$$;

-- Old rows go when the workspace asked for that; logs go after 30 days anyway.
create function public.tidy_workspace(p_organization uuid) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  days int;
begin
  select retention_days into days from public.organization_settings where organization_id = p_organization;
  if days is not null then
    delete from public.checks where organization_id = p_organization and created_at < now() - make_interval(days => days);
  end if;
  delete from public.request_logs where organization_id = p_organization and created_at < now() - interval '30 days';
  delete from public.model_calls where organization_id = p_organization and created_at < now() - interval '90 days';
end $$;

-- Uses an invitation once. Returns the workspace, or null when it is not valid any more.
create function public.accept_invitation(p_token_hash text, p_user uuid, p_email text) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  org uuid;
  given text;
begin
  update public.organization_invitations set accepted_at = now()
  where token_hash = p_token_hash and accepted_at is null and expires_at > now()
  returning organization_id, role into org, given;
  if org is null then return null; end if;
  insert into public.organization_members (organization_id, user_id, role, email)
  values (org, p_user, given, p_email) on conflict do nothing;
  return org;
end $$;

-- "ok", "not_found" or "last_owner". A null role removes the person.
create function public.change_member(p_organization uuid, p_user uuid, p_role text) returns text
language plpgsql security invoker set search_path = '' as $$
declare
  old text;
begin
  perform 1 from public.organizations where id = p_organization for update; -- one change at a time
  select role into old from public.organization_members where organization_id = p_organization and user_id = p_user;
  if old is null then return 'not_found'; end if;
  if old = 'owner' and p_role is distinct from 'owner'
    and (select count(*) from public.organization_members where organization_id = p_organization and role = 'owner') = 1 then
    return 'last_owner';
  end if;
  if p_role is null then
    delete from public.organization_members where organization_id = p_organization and user_id = p_user;
  else
    update public.organization_members set role = p_role where organization_id = p_organization and user_id = p_user;
  end if;
  return 'ok';
end $$;

revoke execute on function public.take_rate(text, int), public.router_stats(), public.tidy_workspace(uuid),
  public.accept_invitation(text, uuid, text), public.change_member(uuid, uuid, text),
  public.workspace_stats(uuid, timestamptz, timestamptz, text) from public, anon, authenticated;
grant execute on function public.take_rate(text, int), public.router_stats(), public.tidy_workspace(uuid),
  public.accept_invitation(text, uuid, text), public.change_member(uuid, uuid, text),
  public.workspace_stats(uuid, timestamptz, timestamptz, text) to service_role;
grant execute on function public.workspace_stats(uuid, timestamptz, timestamptz, text) to authenticated;

commit;
