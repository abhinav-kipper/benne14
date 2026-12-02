-- The owner can rename or take off the list any item in "Add what you bought", the ones that come
-- with the app included: a row with such an item's id is the owner's change to it. Nothing is
-- deleted; past purchases keep the name they were bought under.
-- Run in Supabase → SQL editor after 0021. Safe to run twice.

alter table public.spend_items add column if not exists hidden boolean not null default false;
alter table public.spend_items drop constraint if exists spend_items_id_check;
alter table public.spend_items add constraint spend_items_id_check
  check (id ~ '^i-[a-z0-9]{6,12}$' or id ~ '^[a-z][a-z-]{1,23}$');

insert into public.schema_migrations (name) values ('0022_money_items') on conflict (name) do nothing;
