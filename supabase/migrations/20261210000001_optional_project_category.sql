-- Projects and categories are no longer required on an expense.
-- Staff type or speak the project name ("project_name"); accounts read it and
-- enter it in Odoo. There is no project master to maintain first, and an empty
-- project or category list never blocks an expense.

alter table public.expenses alter column project_id drop not null;
alter table public.expenses alter column category_id drop not null;
alter table public.expenses add column if not exists project_name text;   -- as typed or spoken by staff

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

  if new.category_id is null then
    -- No category chosen: a bill photo or a few words of remarks is enough.
    if new.amount > v_threshold and coalesce(new.invoice_path, '') = '' and coalesce(trim(new.description), '') = '' then
      raise exception 'add a bill photo or write remarks for expenses above % SAR', v_threshold using errcode = 'P0001';
    end if;
    return new;
  end if;

  select * into v_category from public.categories where id = new.category_id;
  if v_category.receipt_required and new.amount > v_threshold and coalesce(new.invoice_path, '') = '' then
    raise exception 'a bill photo is required for expenses above % SAR', v_threshold using errcode = 'P0001';
  end if;
  if not v_category.receipt_required and coalesce(trim(new.description), '') = '' then
    raise exception 'remarks are required for % (no bill), e.g. which project and who was paid', v_category.name using errcode = 'P0001';
  end if;
  return new;
end $$;

-- Spend by project now also groups the typed project names (case and spaces ignored).
create or replace function public.spend_breakdown(
  p_group text,                -- 'project' | 'category' | 'wallet' | 'custodian' | 'month'
  p_from date default null,
  p_to date default null,
  p_wallet_id uuid default null,
  p_project_id uuid default null,
  p_month date default null
)
returns table (key text, label text, spent numeric, expense_count bigint)
language sql stable security invoker set search_path = public
as $$
  select
    case p_group
      when 'project' then coalesce(pr.id::text, 'name:' || lower(regexp_replace(trim(e.project_name), '\s+', ' ', 'g')), 'none')
      when 'category' then coalesce(c.id::text, 'none')
      when 'wallet' then w.id::text when 'custodian' then pf.id::text
      else to_char(e.period_month, 'YYYY-MM') end as key,
    min(case p_group
      when 'project' then coalesce(pr.name, trim(e.project_name), 'No project')
      when 'category' then coalesce(c.name, 'No category')
      when 'wallet' then w.name when 'custodian' then pf.full_name
      else to_char(e.period_month, 'YYYY-MM') end) as label,
    sum(e.amount)::numeric(14,2),
    count(*)
  from public.expenses e
  left join public.projects pr on pr.id = e.project_id
  left join public.categories c on c.id = e.category_id
  join public.wallets w on w.id = e.wallet_id
  join public.profiles pf on pf.id = e.submitted_by
  where e.status = 'recorded'
    and (p_wallet_id is null or e.wallet_id = p_wallet_id)
    and (p_project_id is null or e.project_id = p_project_id)
    and (p_month is null or e.period_month = p_month)
    and (p_from is null or e.expense_date >= p_from)
    and (p_to is null or e.expense_date <= p_to)
  group by 1
  order by 3 desc, 2
$$;
