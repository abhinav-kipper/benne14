-- How many customers open the menu from the table card (owner app → System → Table cards; lib/seen.ts).
-- One row per phone per day: when, and which link ("menu" is the printed card). No name, number,
-- address or device id is kept. Nothing here touches orders, payments or takings.
-- Run in Supabase → SQL editor after 0027. Safe to run twice.

create table if not exists public.page_opens (
  id bigserial primary key,
  at timestamptz not null default now(),
  what text not null check (what ~ '^[a-z][a-z-]{1,23}$')
);
create index if not exists page_opens_at on public.page_opens (at desc);
alter table public.page_opens enable row level security;
revoke all on public.page_opens from anon, authenticated;

insert into public.schema_migrations (name) values ('0028_page_opens') on conflict (name) do nothing;
