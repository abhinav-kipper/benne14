-- The nightly closing checklist (owner app → Today → Closing, docs/closing.md): the owner's changes
-- to the list, who ticked what each night, and which of the two notifications went out. The usual
-- lines are in the app's code (lib/closing.ts). Nothing here touches orders, payments or takings.
-- Run in Supabase → SQL editor after 0026. Safe to run twice.

-- Lines the owner added, and changes to the usual ones (same id): renamed, moved, deleted.
create table if not exists public.closing_lines (
  id text primary key check (id ~ '^[a-z0-9-]{2,24}$'),
  name text not null check (length(name) between 1 and 60),
  grp text not null check (grp in ('kitchen', 'shop')),
  pos int not null default 0 check (pos between 0 and 999),
  hidden boolean not null default false,
  updated_at timestamptz not null default now()
);

-- A line ticked on a night (the IST day), by whom and when. The first tick stands.
create table if not exists public.closing_ticks (
  day date not null,
  line_id text not null check (line_id ~ '^[a-z0-9-]{2,24}$'),
  by text not null check (length(by) between 1 and 24),
  at timestamptz not null default now(),
  primary key (day, line_id)
);

-- Each notification goes once a night, whichever server sends it.
create table if not exists public.closing_sent (
  day date not null,
  kind text not null check (kind in ('start', 'late')),
  at timestamptz not null default now(),
  primary key (day, kind)
);

alter table public.closing_lines enable row level security;
alter table public.closing_ticks enable row level security;
alter table public.closing_sent enable row level security;
revoke all on public.closing_lines, public.closing_ticks, public.closing_sent from anon, authenticated;

insert into public.schema_migrations (name) values ('0027_closing') on conflict (name) do nothing;
