-- Black Panther project tracker (the Projects module that came from the Claude prototype).
-- The tracker keeps simple JSON documents by path, the same way the prototype did:
--   seed                 the projects imported from the AIED sheets (admin uploads it once)
--   projects/<uid>       edits to one project (stage, flags, amounts, update log)
--   outbox/<id>          hand-over emails waiting to be sent
--   config/team          stage owners and their emails
--   config/access        which tracker tabs each person sees
--   people/<user id>     name, email, birthday shown in the tracker
-- Only admin and accounts can read or write it. Staff (custodians) never see project data.
-- The data is NOT in the repository: it lives here, behind the app's sign-in.

create table if not exists public.tracker_docs (
  path        text primary key check (length(path) between 1 and 300),
  data        jsonb not null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) default auth.uid()
);

alter table public.tracker_docs enable row level security;

drop policy if exists tracker_docs_read on public.tracker_docs;
create policy tracker_docs_read on public.tracker_docs
  for select using (public.sees_everything());

-- admin and accounts edit projects, outbox and people; only the admin replaces the seed or the access settings
drop policy if exists tracker_docs_insert on public.tracker_docs;
create policy tracker_docs_insert on public.tracker_docs
  for insert with check (public.sees_everything() and (public.is_admin() or (path <> 'seed' and path not like 'config/access%')));

drop policy if exists tracker_docs_update on public.tracker_docs;
create policy tracker_docs_update on public.tracker_docs
  for update using (public.sees_everything())
  with check (public.sees_everything() and (public.is_admin() or (path <> 'seed' and path not like 'config/access%')));

drop policy if exists tracker_docs_delete on public.tracker_docs;
create policy tracker_docs_delete on public.tracker_docs
  for delete using (public.is_admin() and path <> 'seed');

create or replace function public.tracker_docs_touch()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;

drop trigger if exists tracker_docs_touch on public.tracker_docs;
create trigger tracker_docs_touch before insert or update on public.tracker_docs
  for each row execute function public.tracker_docs_touch();
