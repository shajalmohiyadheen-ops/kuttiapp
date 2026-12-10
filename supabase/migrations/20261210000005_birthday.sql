-- Birthday (day and month only, no year) so the app can wish people on their birthday.
-- Each person sets their own from the phone/desktop menu (profiles_self_update already allows it).
-- Both empty = not given yet. 29 February is allowed; the app celebrates it on 28 February in other years.

alter table public.profiles
  add column if not exists birth_day   smallint,
  add column if not exists birth_month smallint;

alter table public.profiles drop constraint if exists profiles_birthday_valid;
alter table public.profiles add constraint profiles_birthday_valid check (
  (birth_day is null and birth_month is null)
  or (
    birth_day is not null and birth_month is not null and birth_month between 1 and 12
    and birth_day between 1 and (case when birth_month = 2 then 29 when birth_month in (4, 6, 9, 11) then 30 else 31 end)
  )
);
