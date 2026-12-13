-- Any posted entry can be corrected (user decision 2026-12-13: "there should be an option to
-- correct the entry once posted, enable it for all the users").
--   * Staff correct their own expenses and their own ATM refills / cash returns, also after
--     accounts ticked them as checked. A correction by staff takes the check mark off, so the
--     entry shows up again on accounts' "Check bills" list.
--   * Accounts (and admins) correct any expense, cash entry or transfer in.
--   * Reversed entries stay read only; nothing can be deleted; the audit log keeps every change.
--   * If the amount or date of an entry matched to a bank statement line changes, the match is
--     removed so the statement check runs again.

-- ---------------------------------------------------------------- expenses
create or replace function public.guard_expense()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  -- everything except bookkeeping columns
  v_content_new jsonb := to_jsonb(new) - 'status' - 'checked_by' - 'checked_at' - 'check_note' - 'reversed_by' - 'reversed_at'
                         - 'reversal_reason' - 'odoo_sync' - 'odoo_bill_id' - 'updated_at' - 'period_month';
  v_content_old jsonb;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'recorded' or new.checked_by is not null then
      raise exception 'new expenses start as recorded and unchecked';
    end if;
    if not exists (select 1 from public.wallets where id = new.wallet_id and active) then
      raise exception 'this card or cash float is inactive';
    end if;
    if new.project_id is not null and not exists (select 1 from public.projects where id = new.project_id and active) then
      raise exception 'project is inactive';
    end if;
  else
    v_content_old := to_jsonb(old) - 'status' - 'checked_by' - 'checked_at' - 'check_note' - 'reversed_by' - 'reversed_at'
                     - 'reversal_reason' - 'odoo_sync' - 'odoo_bill_id' - 'updated_at' - 'period_month';
    if old.status = 'reversed' and (to_jsonb(new) - 'odoo_sync' - 'odoo_bill_id' - 'updated_at' - 'period_month')
                                <> (to_jsonb(old) - 'odoo_sync' - 'odoo_bill_id' - 'updated_at' - 'period_month') then
      raise exception 'expense % is reversed, it is read only', old.external_id;
    end if;
    if new.submitted_by <> old.submitted_by or new.created_at <> old.created_at or new.client_id is distinct from old.client_id then
      raise exception 'submitter and created time are fixed';
    end if;
    -- reversing goes through reverse_expense (finance); checking through set_checked (accounts)
    if new.status is distinct from old.status and not public.is_admin() then
      raise exception 'only finance can reverse an expense';
    end if;
    if (new.checked_by, new.check_note) is distinct from (old.checked_by, old.check_note) and not public.sees_everything() then
      raise exception 'only accounts can tick an expense as checked';
    end if;
    if v_content_new = v_content_old then
      return new;   -- bookkeeping only (check mark, reversal, month, Odoo flags)
    end if;
    if new.wallet_id <> old.wallet_id and not exists (select 1 from public.wallets where id = new.wallet_id and active) then
      raise exception 'this card or cash float is inactive';
    end if;
    -- staff changed something accounts had already checked: back on the "Check bills" list
    if old.checked_by is not null and not public.sees_everything() then
      new.checked_by := null;
      new.checked_at := null;
      new.check_note := 'Corrected by staff after it was checked';
    end if;
    if (new.amount, new.expense_date, new.paid_by) is distinct from (old.amount, old.expense_date, old.paid_by) then
      update public.bank_lines set matched_type = null, matched_id = null, days_late = null
       where matched_type = 'expense' and matched_id = old.id;
    end if;
  end if;

  new.project_name := nullif(trim(new.project_name), '');
  -- Bill photo, category, project and remarks are all optional: nothing here blocks an expense.
  return new;
end $$;

-- staff: their own entries, checked or not, as long as they are not reversed
drop policy if exists expenses_owner_update on public.expenses;
create policy expenses_owner_update on public.expenses for update to authenticated
  using (submitted_by = auth.uid() and status = 'recorded')
  with check (submitted_by = auth.uid() and status = 'recorded'
              and exists (select 1 from public.wallets w where w.id = wallet_id and w.custodian_id = auth.uid()));
-- accounts: any entry
drop policy if exists expenses_accounts_update on public.expenses;
create policy expenses_accounts_update on public.expenses for update to authenticated
  using (public.sees_everything()) with check (public.sees_everything());

-- a bill photo replaced by accounts is stored in their folder: the staff member who owns the
-- expense can still see it
drop policy if exists invoices_read_own_expense on storage.objects;
create policy invoices_read_own_expense on storage.objects for select to authenticated
  using (bucket_id = 'invoices' and exists (
    select 1 from public.expenses e where e.invoice_path = name
      and (e.submitted_by = auth.uid()
           or exists (select 1 from public.wallets w where w.id = e.wallet_id and w.custodian_id = auth.uid()))));

-- ---------------------------------------------------------------- ATM refills, deposits, cash returns
create or replace function public.guard_cash_move()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'posted' or new.checked_by is not null then
      raise exception 'new cash entries start as posted and unchecked';
    end if;
    if not exists (select 1 from public.wallets where id = new.wallet_id and active) then
      raise exception 'this wallet is inactive';
    end if;
    if new.move_date > public.local_today() then
      raise exception 'the date cannot be in the future';
    end if;
    return new;
  end if;
  if old.status = 'reversed' and (to_jsonb(new) - 'odoo_sync' - 'odoo_move_id' - 'period_month')
                              <> (to_jsonb(old) - 'odoo_sync' - 'odoo_move_id' - 'period_month') then
    raise exception 'reversed cash entries are read only';
  end if;
  if (new.wallet_id, new.created_by, new.created_at, new.client_id)
     is distinct from (old.wallet_id, old.created_by, old.created_at, old.client_id) then
    raise exception 'the wallet and who entered it are fixed';
  end if;
  if new.status is distinct from old.status and not public.is_admin() then
    raise exception 'only finance can reverse a cash entry';
  end if;
  if (new.checked_by, new.check_note) is distinct from (old.checked_by, old.check_note) and not public.sees_everything() then
    raise exception 'only accounts can tick a cash entry as checked';
  end if;
  if (new.kind, new.amount, new.move_date, new.notes) is not distinct from (old.kind, old.amount, old.move_date, old.notes) then
    return new;   -- bookkeeping only
  end if;
  if new.move_date > public.local_today() then
    raise exception 'the date cannot be in the future';
  end if;
  if old.checked_by is not null and not public.sees_everything() then
    new.checked_by := null;
    new.checked_at := null;
    new.check_note := 'Corrected by staff after it was checked';
  end if;
  if (new.kind, new.amount, new.move_date) is distinct from (old.kind, old.amount, old.move_date) then
    update public.bank_lines set matched_type = null, matched_id = null, days_late = null
     where matched_type = 'cash_move' and matched_id = old.id;
  end if;
  return new;
end $$;

drop policy if exists cash_moves_owner_update on public.cash_moves;
create policy cash_moves_owner_update on public.cash_moves for update to authenticated
  using (status = 'posted' and (created_by = auth.uid()
         or exists (select 1 from public.wallets w where w.id = wallet_id and w.custodian_id = auth.uid())))
  with check (status = 'posted' and (created_by = auth.uid()
         or exists (select 1 from public.wallets w where w.id = wallet_id and w.custodian_id = auth.uid())));
drop policy if exists cash_moves_accounts_update on public.cash_moves;
create policy cash_moves_accounts_update on public.cash_moves for update to authenticated
  using (public.sees_everything()) with check (public.sees_everything());

-- ---------------------------------------------------------------- transfers in (accounts' job)
create or replace function public.guard_topup_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'reversed'
     and (to_jsonb(new) - 'odoo_sync' - 'odoo_move_id' - 'period_month') <> (to_jsonb(old) - 'odoo_sync' - 'odoo_move_id' - 'period_month') then
    raise exception 'reversed top-ups are read only';
  end if;
  if (new.wallet_id, new.created_by, new.created_at) is distinct from (old.wallet_id, old.created_by, old.created_at) then
    raise exception 'the wallet and who entered it are fixed; reverse and enter it again';
  end if;
  if new.transfer_date > public.local_today() then
    raise exception 'the date cannot be in the future';
  end if;
  if (new.amount, new.transfer_date) is distinct from (old.amount, old.transfer_date) then
    update public.bank_lines set matched_type = null, matched_id = null, days_late = null
     where matched_type = 'topup' and matched_id = old.id;
  end if;
  return new;
end $$;

drop policy if exists topups_accounts_update on public.topups;
create policy topups_accounts_update on public.topups for update to authenticated
  using (public.sees_everything() and status = 'posted') with check (public.sees_everything());
