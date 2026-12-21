-- Stable: the Automations page. Run once in Supabase, after schema.sql:
-- SQL Editor > New query > paste > Run.

-- One row per person: which rules are on. No row means all are off.
create table public.automations (
  user_id uuid primary key references auth.users (id) on delete cascade,
  auto_fix boolean not null default false,
  block_made_up boolean not null default false
);
alter table public.automations enable row level security;
revoke all on public.automations from anon, authenticated;
grant select, insert, update on public.automations to authenticated;
grant select, insert, update, delete on public.automations to service_role;

create policy "read own rules" on public.automations for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "add own rules" on public.automations for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "change own rules" on public.automations for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- What a rule did to a check. Kept on the check, so deleting one deletes both.
alter table public.checks
  add column auto_fix text check (auto_fix in ('fixed', 'not_fixed')),
  add column alert text check (alert in ('sent', 'failed', 'limit')),
  add column automated boolean generated always as (auto_fix is not null or alert is not null) stored;
create index checks_automated on public.checks (user_id, created_at desc) where automated;
