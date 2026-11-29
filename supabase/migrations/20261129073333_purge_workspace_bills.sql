begin;

-- Keep only the references needed to reject retries of permanently deleted checkouts.
create table billora_private.purged_checkouts (
  workspace_id uuid not null references public.billora_workspaces(id),
  checkout_id uuid not null,
  primary key (workspace_id, checkout_id)
);
alter table billora_private.purged_checkouts enable row level security;
revoke all on billora_private.purged_checkouts from public, anon, authenticated;

create function billora_private.reject_purged_checkout() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if exists (
    select 1 from billora_private.purged_checkouts
    where workspace_id = new.workspace_id and checkout_id = new.checkout_id
  ) then
    raise exception 'This checkout reference is unavailable.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke execute on function billora_private.reject_purged_checkout() from public, anon, authenticated;
create trigger billora_reject_purged_checkout before insert on public.billora_bills
for each row execute function billora_private.reject_purged_checkout();

create function billora_private.purge_bills() returns void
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
end;
$$;

create function public.billora_purge_bills() returns void
language sql set search_path = '' as $$ select billora_private.purge_bills() $$;

revoke execute on function billora_private.purge_bills(), public.billora_purge_bills() from public, anon, authenticated;
grant execute on function billora_private.purge_bills(), public.billora_purge_bills() to authenticated;

commit;
