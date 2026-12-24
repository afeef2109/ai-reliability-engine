-- Stable: evidence checking. Run once in Supabase, after automations.sql:
-- SQL Editor > New query > paste > Run.

-- The company's own documents (refund rules, prices, opening hours). Answers are
-- compared with them.
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  content text not null check (char_length(content) between 1 and 20000),
  created_at timestamptz not null default now()
);
create index documents_user on public.documents (user_id, created_at desc);
alter table public.documents enable row level security;
revoke all on public.documents from anon, authenticated;
grant select, delete on public.documents to authenticated;
grant insert (title, content) on public.documents to authenticated;
grant select, insert, update, delete on public.documents to service_role;

create policy "read own documents" on public.documents for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "add own documents" on public.documents for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "delete own documents" on public.documents for delete to authenticated
  using ((select auth.uid()) = user_id);

-- At most ten each. The lock makes two inserts at the same moment wait for each other.
create function public.limit_documents() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 0));
  if (select count(*) from public.documents where user_id = new.user_id) >= 10 then
    raise exception 'document limit reached';
  end if;
  return new;
end $$;
create trigger limit_documents before insert on public.documents
  for each row execute function public.limit_documents();

-- What the evidence said, kept with the check.
alter table public.checks
  add column evidence text check (evidence in ('confirmed', 'partly', 'none', 'contradicted')),
  add column claims jsonb,
  add column correction_from text check (correction_from in ('source', 'ai'));
