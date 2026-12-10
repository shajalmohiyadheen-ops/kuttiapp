-- Accounts users (not only admins) can add categories, rename them, change
-- "bill required" and switch them off. Deleting stays admin-only; the app never
-- deletes, it switches a category off instead.

drop policy if exists categories_accounts_insert on public.categories;
create policy categories_accounts_insert on public.categories for insert to authenticated
  with check (public.sees_everything());

drop policy if exists categories_accounts_update on public.categories;
create policy categories_accounts_update on public.categories for update to authenticated
  using (public.sees_everything()) with check (public.sees_everything());
