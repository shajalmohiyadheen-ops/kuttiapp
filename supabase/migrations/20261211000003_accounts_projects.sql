-- Accounts users (not only admins) can add and update projects, including uploading the
-- project list from Excel. Deleting stays admin-only; the app switches projects off instead.

drop policy if exists projects_accounts_insert on public.projects;
create policy projects_accounts_insert on public.projects for insert to authenticated
  with check (public.sees_everything());

drop policy if exists projects_accounts_update on public.projects;
create policy projects_accounts_update on public.projects for update to authenticated
  using (public.sees_everything()) with check (public.sees_everything());
