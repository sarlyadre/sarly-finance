-- Only the listed household logins may read or write anything.
-- Applied to the live project on 28 Dec 2026. To add someone: sign-up must be
-- done first, then insert their auth.users id into household_members.
create table if not exists public.household_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.household_members enable row level security;
revoke all on public.household_members from anon, authenticated;

create or replace function public.is_household() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.household_members m where m.user_id = (select auth.uid())) $$;
revoke all on function public.is_household() from public, anon;
grant execute on function public.is_household() to authenticated;

do $$
declare t text;
begin
  foreach t in array array[
    'accounts','transactions','commitments','commitment_payments','claims',
    'services','usage_logs','statements','loans','loan_payments'
  ] loop
    execute format('drop policy if exists "household_all" on public.%I;', t);
    execute format('create policy "household_all" on public.%I for all to authenticated using ((select public.is_household())) with check ((select public.is_household()));', t);
  end loop;
end $$;
drop policy if exists "profiles_read" on public.profiles;
drop policy if exists "profiles_write" on public.profiles;
create policy "profiles_read" on public.profiles for select to authenticated using ((select public.is_household()));
create policy "profiles_write" on public.profiles for update to authenticated using ((select public.is_household()) and auth.uid() = id);
