-- The open offer: one discount code the kiosk shows and applies by itself, with nothing typed, once
-- an order reaches the code's minimum. Run in Supabase → SQL editor after 0019. Safe to run twice.

alter table public.discount_codes add column if not exists auto boolean not null default false;

-- Only one code can be the open offer.
create unique index if not exists discount_codes_one_auto on public.discount_codes (auto) where auto;

-- Making a code the open offer takes it off the code that was, in the same statement, so the owner
-- app saves one code and there is never a moment with two (or with the save refused by the index).
create or replace function public.discount_codes_one_auto() returns trigger
language plpgsql as $$
begin
  if new.auto then
    update public.discount_codes set auto = false where auto and code <> new.code;
  end if;
  return new;
end;
$$;

drop trigger if exists discount_codes_one_auto on public.discount_codes;
create trigger discount_codes_one_auto before insert or update on public.discount_codes
  for each row execute function public.discount_codes_one_auto();
revoke execute on function public.discount_codes_one_auto() from public, anon, authenticated;

insert into public.schema_migrations (name) values ('0020_open_offer') on conflict (name) do nothing;
