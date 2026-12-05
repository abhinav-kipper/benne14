-- Customers' WhatsApp messages and the owner's replies (lib/inbox.ts; owner app → Today → Customer
-- messages). Nothing existing is changed. Run in Supabase → SQL editor after 0025. Safe to run twice.

-- One row per message, either way. The id is Meta's own, so a message delivered twice is kept once.
create table if not exists public.wa_inbox (
  id text primary key check (char_length(id) between 1 and 200),
  phone text not null check (phone ~ '^([6-9][0-9]{9}|[+][0-9]{7,15})$'),
  dir text not null check (dir in ('in', 'out')),
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists wa_inbox_created on public.wa_inbox (created_at);
create index if not exists wa_inbox_phone on public.wa_inbox (phone, created_at);

-- When the owner put a number's messages aside without replying.
create table if not exists public.wa_threads (
  phone text primary key,
  done_at timestamptz not null
);

alter table public.wa_inbox enable row level security;
alter table public.wa_threads enable row level security;
revoke all on public.wa_inbox, public.wa_threads from anon, authenticated;

insert into public.schema_migrations (name) values ('0026_wa_inbox') on conflict (name) do nothing;
