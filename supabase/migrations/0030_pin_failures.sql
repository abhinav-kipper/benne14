-- Wrong PINs, counted where a restart cannot forget them (lib/server.ts). One row per wrong PIN:
-- when, and a short scramble of the address it came from (never the address itself, never the PIN
-- that was tried). The server reads how many came from one address in the last ten minutes, to lock
-- that address out, and how many came from anywhere, to tell the owner someone is guessing.
-- Nothing here touches orders, payments or takings. Before this is run the count is kept in the
-- server's memory only, as it always was.
-- Run in Supabase → SQL editor after 0029. Safe to run twice.

create table if not exists public.pin_failures (
  id bigserial primary key,
  at timestamptz not null default now(),
  who text not null check (who ~ '^[a-f0-9]{16}$')
);
create index if not exists pin_failures_at on public.pin_failures (at desc);
alter table public.pin_failures enable row level security;
revoke all on public.pin_failures from anon, authenticated;

insert into public.schema_migrations (name) values ('0030_pin_failures') on conflict (name) do nothing;
