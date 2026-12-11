-- Projects carry work orders: one row per work order (projects.code = the work order number,
-- still unique), so the same project name can appear on several rows. Accounts users (not only
-- admins) can add and update them, including uploading the list from Excel. Deleting stays
-- admin-only; the app switches rows off instead.

alter table public.projects drop constraint if exists projects_name_key;
comment on column public.projects.code is 'Work order number (unique). One project name can have several work orders.';

drop policy if exists projects_accounts_insert on public.projects;
create policy projects_accounts_insert on public.projects for insert to authenticated
  with check (public.sees_everything());

drop policy if exists projects_accounts_update on public.projects;
create policy projects_accounts_update on public.projects for update to authenticated
  using (public.sees_everything()) with check (public.sees_everything());
