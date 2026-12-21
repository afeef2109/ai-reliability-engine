-- Stable: tables, access rules and daily limits.
-- Run once in Supabase: SQL Editor > New query > paste > Run.
--
-- The browser (role "authenticated") may read its own checks and keys and delete its
-- own checks. Everything else is done by the engine with the secret key ("service_role").

create table public.api_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  prefix text not null,
  key_hash text not null unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index api_keys_user on public.api_keys (user_id, created_at desc);

create table public.checks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  api_key_id uuid references public.api_keys (id) on delete set null,
  source text not null check (source in ('dashboard', 'api')),
  app text,
  kind text not null check (kind in ('full', 'answer')),
  prompt text not null,
  outputs jsonb not null,
  verdict text not null check (verdict in ('passed', 'corrected', 'unverified', 'blocked')),
  issue text not null,
  show text,
  action text,
  reason text,
  highlight text,
  score int check (score between 0 and 100),
  label text,
  agreement int check (agreement between 0 and 100),
  pillars jsonb,
  sources jsonb,
  removed jsonb,
  model text,
  eval_model text,
  time_ms int,
  created_at timestamptz not null default now()
);
create index checks_user on public.checks (user_id, created_at desc);
create index checks_key on public.checks (api_key_id);

-- One row per day and scope. "total" counts model calls for everyone together.
create table public.daily_usage (
  day date not null,
  scope text not null,
  used int not null default 0 check (used >= 0),
  primary key (day, scope)
);

alter table public.api_keys enable row level security;
alter table public.checks enable row level security;
alter table public.daily_usage enable row level security;

-- Start from nothing, whatever this project grants by default.
revoke all on public.api_keys, public.checks, public.daily_usage from anon, authenticated;

grant select (id, user_id, name, prefix, created_at, last_used_at, revoked_at) on public.api_keys to authenticated;
grant select, delete on public.checks to authenticated;
grant select, insert, update, delete on public.api_keys, public.checks, public.daily_usage to service_role;

create policy "read own keys" on public.api_keys for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "read own checks" on public.checks for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "delete own checks" on public.checks for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Counts one check for p_scope and p_units model calls for everyone, or refuses.
-- Each update is atomic, so two checks at the same moment cannot both take the last place.
create function public.reserve_usage(p_scope text, p_limit int, p_units int, p_total_limit int)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  today date := (now() at time zone 'utc')::date;
begin
  insert into public.daily_usage (day, scope) values (today, p_scope), (today, 'total')
  on conflict do nothing;

  update public.daily_usage set used = used + 1
  where day = today and scope = p_scope and used < p_limit;
  if not found then return 'user_limit'; end if;

  update public.daily_usage set used = used + p_units
  where day = today and scope = 'total' and used + p_units <= p_total_limit;
  if not found then
    update public.daily_usage set used = used - 1 where day = today and scope = p_scope;
    return 'total_limit';
  end if;

  return 'ok';
end $$;

-- Gives back a check that failed on our side.
create function public.release_usage(p_scope text, p_units int)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  today date := (now() at time zone 'utc')::date;
begin
  -- Same row order as reserve_usage, so the two cannot block each other.
  update public.daily_usage set used = greatest(0, used - 1) where day = today and scope = p_scope;
  update public.daily_usage set used = greatest(0, used - p_units) where day = today and scope = 'total';
end $$;

revoke execute on function public.reserve_usage(text, int, int, int), public.release_usage(text, int)
  from public, anon, authenticated;
grant execute on function public.reserve_usage(text, int, int, int), public.release_usage(text, int)
  to service_role;
