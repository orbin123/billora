begin;

-- A missing quantity means availability is managed by status alone.
alter table public.billora_foods alter column quantity drop not null;

create or replace function billora_private.checkout(
  p_key uuid, p_lines jsonb, p_customer text, p_order_type text, p_payment text, p_received bigint, p_currency text, p_gst_bps integer
) returns public.billora_bills
language plpgsql security definer set search_path = ''
as $$
declare
  member public.billora_members;
  shop public.billora_workspaces;
  completed public.billora_bills;
  item record;
  product record;
  line_count integer := 0;
  saved_lines jsonb := '[]';
  subtotal bigint := 0;
  raw_component bigint;
  tax_component bigint;
  before_round bigint;
  charged bigint;
begin
  select * into member from public.billora_members
    where auth_user_id = (select auth.uid()) and active;
  if member.id is null or not billora_private.can(array['Create bills']::public.billora_permission[]) then
    raise exception 'You do not have permission to create bills.' using errcode = '42501';
  end if;
  if p_key is null or p_lines is null or jsonb_typeof(p_lines) <> 'array'
    or jsonb_array_length(p_lines) not between 1 and 200 then
    raise exception 'Add between 1 and 200 items before checkout.' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(member.workspace_id::text || ':' || p_key::text, 1));
  select * into completed from public.billora_bills where workspace_id = member.workspace_id and checkout_id = p_key;
  if found then
    if completed.cashier_id <> member.id or completed.deleted_at is not null then
      raise exception 'This checkout reference is unavailable.' using errcode = 'P0001';
    end if;
    return completed;
  end if;

  select * into shop from public.billora_workspaces where id = member.workspace_id for share;
  if p_currency is distinct from shop.currency or p_gst_bps is distinct from shop.gst_component_bps then
    raise exception 'Tax or currency settings changed. Review the updated total before checkout.' using errcode = 'P0001';
  end if;

  -- Lock in item order so simultaneous checkouts cannot oversell or deadlock each other.
  for item in select * from jsonb_to_recordset(p_lines) as input(id integer, quantity integer, "pricePaise" integer) order by id
  loop
    if item.id is null or item.quantity is null or item.quantity not between 1 and 999999
      or item."pricePaise" is null or saved_lines @> jsonb_build_array(jsonb_build_object('id', item.id)) then
      raise exception 'The bill contains invalid or duplicate items.' using errcode = 'P0001';
    end if;
    select f.name, f.price_paise, f.quantity into product
      from public.billora_foods f
      join public.billora_categories c on c.workspace_id = f.workspace_id and c.id = f.category_id
      where f.workspace_id = member.workspace_id and f.id = item.id and f.status = 'Available' and c.status = 'Active'
      for update of f for share of c;
    if not found or (product.quantity is not null and product.quantity < item.quantity) then
      raise exception 'An item is unavailable or there is not enough stock. Review the bill and try again.' using errcode = 'P0001';
    end if;
    if product.price_paise <> item."pricePaise" then
      raise exception 'A food price changed. Review the updated price before checkout.' using errcode = 'P0001';
    end if;
    update public.billora_foods set quantity = quantity - item.quantity
      where workspace_id = member.workspace_id and id = item.id and quantity is not null;
    subtotal := subtotal + product.price_paise::bigint * item.quantity;
    saved_lines := saved_lines || jsonb_build_array(jsonb_build_object(
      'id', item.id, 'name', product.name, 'price', product.price_paise / 100.0, 'quantity', item.quantity));
    line_count := line_count + 1;
  end loop;

  if line_count = 0 or subtotal > 99999999999 then
    raise exception 'This bill exceeds the supported checkout amount.' using errcode = 'P0001';
  end if;
  raw_component := subtotal * shop.gst_component_bps;
  tax_component := raw_component / 10000;
  if raw_component % 10000 > 5000 or (raw_component % 10000 = 5000 and tax_component % 2 = 1) then
    tax_component := tax_component + 1;
  end if;
  before_round := subtotal + 2 * tax_component;
  charged := case when shop.currency = 'INR' then ((before_round + 50) / 100) * 100 else before_round end;

  if p_payment = 'Cash' and (p_received is null or p_received < charged or p_received > 999999999999) then
    raise exception 'Enter a valid cash amount that covers the bill total.' using errcode = 'P0001';
  end if;
  insert into public.billora_bills (
    workspace_id, checkout_id, cashier_id, cashier, business_day, customer_name, order_type, payment, lines,
    subtotal_paise, tax_component_paise, round_off_paise, total_paise, received_paise, receipt_profile
  ) values (
    member.workspace_id, p_key, member.id, member.name, (now() at time zone shop.time_zone)::date,
    btrim(p_customer), p_order_type, p_payment, saved_lines, subtotal, tax_component, charged - before_round, charged,
    case when p_payment = 'Cash' then p_received end,
    jsonb_build_object('name', shop.name, 'addressLines', shop.address_lines, 'gstin', shop.gstin,
      'phone', shop.phone, 'fssaiLicense', shop.fssai_license, 'currency', shop.currency, 'timeZone', shop.time_zone,
      'gstComponentRate', shop.gst_component_bps / 100.0)
  ) returning * into completed;

  delete from public.billora_held_bills where member_id = member.id;
  return completed;
end;
$$;

commit;
