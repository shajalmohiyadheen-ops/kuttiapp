-- Transfers in (top-ups) are the accounts team's job: Accounts users can add and
-- reverse them, not only admins. Editing a posted transfer is still blocked by
-- guard_topup (reverse and re-enter), and nobody can delete one.

drop policy if exists topups_admin_insert on public.topups;
create policy topups_admin_insert on public.topups for insert to authenticated
  with check (public.sees_everything() and status = 'posted' and created_by = auth.uid());

create or replace function public.reverse_topup(p_id uuid, p_reason text)
returns public.topups
language plpgsql security definer set search_path = public
as $$
declare t public.topups;
begin
  if not public.sees_everything() then raise exception 'only accounts and finance can reverse transfers' using errcode = '42501'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'a reason is required'; end if;
  update public.topups set status = 'reversed', reversed_by = auth.uid(), reversed_at = now(), reversal_reason = trim(p_reason)
  where id = p_id and status = 'posted'
  returning * into t;
  if not found then raise exception 'only posted top-ups can be reversed'; end if;
  return t;
end $$;

-- accounts can upload the transfer slip (they could already read it)
drop policy if exists attachments_accounts_upload on storage.objects;
create policy attachments_accounts_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and public.sees_everything() and (storage.foldername(name))[1] = auth.uid()::text);
