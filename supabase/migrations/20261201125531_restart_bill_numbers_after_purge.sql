begin;

-- A reset stores -1 so the existing insert trigger assigns zero to the next bill.
alter table billora_private.bill_counters
  drop constraint bill_counters_last_number_check,
  add constraint bill_counters_last_number_check check (last_number >= -1);

create or replace function billora_private.purge_bills() returns void
language plpgsql security definer set search_path = ''
as $$
declare
  workspace uuid := billora_private.workspace_id();
begin
  if not billora_private.is_owner() then
    raise exception 'Only the workspace owner can delete all bills.' using errcode = '42501';
  end if;

  -- Checkout takes a shared lock on this row before saving a sale.
  perform 1 from public.billora_workspaces where id = workspace for update;
  with deleted as (
    delete from public.billora_bills where workspace_id = workspace returning checkout_id
  )
  insert into billora_private.purged_checkouts (workspace_id, checkout_id)
  select workspace, checkout_id from deleted;

  insert into billora_private.bill_counters (workspace_id, last_number)
  values (workspace, -1)
  on conflict (workspace_id) do update set last_number = excluded.last_number;
end;
$$;

-- Bill numbers can be reused after a reset. Delete specific sales by checkout ID.
create function billora_private.remove_bills_by_checkout(p_checkout_ids uuid[]) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  removed integer;
begin
  if not billora_private.can(array['View bills']::public.billora_permission[]) or
    not billora_private.can(array['Delete bills']::public.billora_permission[]) then
    raise exception 'You do not have permission to delete bills.' using errcode = '42501';
  end if;

  update public.billora_bills set deleted_at = now()
    where workspace_id = billora_private.workspace_id() and deleted_at is null
      and checkout_id = any(p_checkout_ids);
  get diagnostics removed = row_count;
  return removed;
end;
$$;

create function public.billora_remove_bills_by_checkout(p_checkout_ids uuid[]) returns integer
language sql set search_path = '' as $$ select billora_private.remove_bills_by_checkout(p_checkout_ids) $$;

revoke execute on function billora_private.remove_bills_by_checkout(uuid[]), public.billora_remove_bills_by_checkout(uuid[])
  from public, anon, authenticated;
grant execute on function billora_private.remove_bills_by_checkout(uuid[]), public.billora_remove_bills_by_checkout(uuid[])
  to authenticated;

commit;
