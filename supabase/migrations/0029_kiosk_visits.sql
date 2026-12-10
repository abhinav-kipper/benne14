-- A kiosk visit's diary (lib/visit.ts, docs/visits.md): one row per customer visit, from "Tap to
-- order" to the kiosk going back to its start. Which screens came up and when, where dishes were
-- added from, how the payment screen was left. No name, number or anything typed is kept.
-- Nothing here touches orders, payments or takings: `orders` holds ids only, with no link the
-- database enforces, so an order can never wait on, or fail because of, this table.
-- Run in Supabase → SQL editor after 0028. Safe to run twice.

create table if not exists public.kiosk_visits (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{8,40}$'),
  started_at timestamptz not null,
  secs integer not null check (secs >= 0),
  ended text not null check (ended ~ '^[a-z]{2,12}$'),
  reached text not null check (reached ~ '^[a-z]{2,12}$'),
  orders jsonb not null default '[]'::jsonb,
  total integer not null default 0 check (total >= 0),
  items integer not null default 0 check (items >= 0),
  steps jsonb not null default '[]'::jsonb check (pg_column_size(steps) < 20000),
  at timestamptz not null default now()
);
create index if not exists kiosk_visits_started on public.kiosk_visits (started_at desc);
alter table public.kiosk_visits enable row level security;
revoke all on public.kiosk_visits from anon, authenticated;

insert into public.schema_migrations (name) values ('0029_kiosk_visits') on conflict (name) do nothing;
