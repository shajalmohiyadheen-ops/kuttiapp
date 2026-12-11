-- "Forgot password?" on the sign-in page.
-- The person gets a Supabase reset email, and the request is also recorded here so
-- an admin sees it (bell + Users page) and can reset the password by hand if the
-- email never arrives. Rows are written by the server with the service role key.

create table public.password_reset_requests (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  requested_at  timestamptz not null default now(),
  done_at       timestamptz,
  done_by       uuid references public.profiles (id)
);
-- at most one open request per person, so repeated taps don't flood the admin
create unique index password_reset_requests_one_open on public.password_reset_requests (user_id) where done_at is null;

alter table public.password_reset_requests enable row level security;
create policy password_reset_requests_admin_read on public.password_reset_requests for select to authenticated using (public.is_admin());
create policy password_reset_requests_admin_update on public.password_reset_requests for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
-- no insert policy: only the server (service role) records requests

-- Called by the person right after they set a new password from the email link.
create or replace function public.finish_password_reset()
returns void
language sql security definer set search_path = public
as $$
  update public.password_reset_requests
     set done_at = now(), done_by = auth.uid()
   where user_id = auth.uid() and done_at is null
$$;
revoke execute on function public.finish_password_reset() from public, anon;
grant execute on function public.finish_password_reset() to authenticated;
