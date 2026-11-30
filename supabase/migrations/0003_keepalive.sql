-- ===========================================================================
-- Scrapbook — migration 0003: keep-alive heartbeat
-- Run this once in the Supabase Dashboard → SQL Editor (after 0002).
-- Idempotent: safe to re-run.
--
-- Free-plan Supabase projects are paused after about a week of low *database*
-- activity. The GitHub Actions workflow `.github/workflows/supabase-keepalive.yml`
-- calls `public.keepalive()` every two days. That function writes one row, which
-- counts as real database activity, so the project never goes idle.
--
-- The heartbeat table has RLS on and no policies, so clients cannot read or
-- write it directly. They can only call the function below.
-- ===========================================================================

create table if not exists public.heartbeat (
  id smallint primary key default 1 check (id = 1),
  pinged_at timestamptz not null default now()
);

alter table public.heartbeat enable row level security;

insert into public.heartbeat (id) values (1)
on conflict (id) do nothing;

create or replace function public.keepalive()
returns timestamptz
language sql
security definer
set search_path = public
as $$
  update public.heartbeat set pinged_at = now() where id = 1
  returning pinged_at;
$$;

revoke all on function public.keepalive() from public;
grant execute on function public.keepalive() to anon, authenticated;
