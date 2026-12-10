-- Invoice (bill) number. The ZATCA QR code on Saudi bills carries seller, VAT number,
-- time, total and VAT only, never the invoice number, so scanning can't fill it.
-- Staff may type it when saving (optional); accounts type it while checking the bill photo.
-- Accounts can't edit expenses directly, so this RPC lets them set just this one field.

create or replace function public.set_invoice_number(p_id uuid, p_number text)
returns public.expenses
language plpgsql security definer set search_path = public
as $$
declare e public.expenses;
begin
  if not public.sees_everything() then raise exception 'only accounts and finance can set the invoice number' using errcode = '42501'; end if;
  update public.expenses set invoice_number = nullif(trim(p_number), '')
  where id = p_id and status = 'recorded'
  returning * into e;
  if not found then raise exception 'expense not found or reversed'; end if;
  return e;
end $$;
