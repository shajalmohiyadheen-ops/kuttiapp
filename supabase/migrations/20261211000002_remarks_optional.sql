-- Remarks are optional on every expense, with or without a bill, in any category (user decision
-- 2026-12-11: never block staff from saving). The bill-limit setting no longer blocks anything.

create or replace function public.guard_expense()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_threshold numeric := public.setting_numeric('invoice_required_above', 100);
  v_category public.categories;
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
    if v_content_new = v_content_old then
      return new;   -- bookkeeping only (check mark, reversal, month, Odoo flags)
    end if;
    if old.checked_by is not null and not public.is_admin() then
      raise exception 'this expense has been checked by accounts; ask finance to correct it';
    end if;
    if new.wallet_id <> old.wallet_id and not exists (select 1 from public.wallets where id = new.wallet_id and active) then
      raise exception 'this card or cash float is inactive';
    end if;
  end if;

  new.project_name := nullif(trim(new.project_name), '');
  -- Bill photo, category, project and remarks are all optional: nothing here blocks an expense.
  return new;
end $$;
