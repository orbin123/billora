begin;

-- Category choices are reusable names. A food prices any subset of those
-- choices and can define its own named choices with the same price format.
create function billora_private.valid_menu_options(options jsonb, priced boolean)
returns boolean language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(options) = 'array' then
    jsonb_array_length(options) <= 24
    and (select count(distinct choice->>'id') = count(*)
      and count(distinct lower(choice->>'name')) = count(choice->>'name')
      and coalesce(bool_and(
        jsonb_typeof(choice) = 'object'
        and coalesce(choice->>'id', '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        and case when priced and not choice ? 'name' then true else
          coalesce(jsonb_typeof(choice->'name') = 'string'
            and length(btrim(choice->>'name')) between 1 and 40
            and choice->>'name' = btrim(choice->>'name'), false)
        end
        and case when priced then
          coalesce(jsonb_typeof(choice->'pricePaise') = 'number' and (choice->>'pricePaise') ~ '^[1-9][0-9]{0,7}$', false)
        else not choice ? 'pricePaise' end
      ), true) from jsonb_array_elements(options) as choices(choice))
  else false end;
$$;

revoke execute on function billora_private.valid_menu_options(jsonb, boolean) from public, anon, authenticated;
grant execute on function billora_private.valid_menu_options(jsonb, boolean) to authenticated;

alter table public.billora_categories
  add column menu_options jsonb not null default '[]' check (billora_private.valid_menu_options(menu_options, false));
alter table public.billora_foods
  add column menu_options jsonb not null default '[]' check (billora_private.valid_menu_options(menu_options, true));

grant insert (menu_options), update (menu_options) on public.billora_categories to authenticated;
grant insert (menu_options), update (menu_options) on public.billora_foods to authenticated;

create function billora_private.check_food_options() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  category_options jsonb;
  min_price integer;
begin
  if new.menu_options = '[]' or not billora_private.valid_menu_options(new.menu_options, true) then
    return new;
  end if;
  if (select auth.uid()) is not null and new.workspace_id is distinct from billora_private.workspace_id() then
    raise exception 'The selected category is unavailable.' using errcode = '42501';
  end if;

  -- A concurrent category edit cannot remove choices while a food links them.
  select menu_options into category_options from public.billora_categories
    where workspace_id = new.workspace_id and id = new.category_id for share;
  if not found then return new; end if;

  if exists (
    select 1 from jsonb_array_elements(new.menu_options) as priced(choice)
    where not choice ? 'name'
      and not category_options @> jsonb_build_array(jsonb_build_object('id', choice->>'id'))
  ) then
    raise exception 'A category option changed. Reload the food and try again.' using errcode = 'P0001';
  end if;
  select min((choice->>'pricePaise')::integer) into min_price
    from jsonb_array_elements(new.menu_options) as priced(choice);
  new.price_paise := min_price;
  return new;
end;
$$;

create trigger billora_food_options
before insert or update of category_id, price_paise, menu_options on public.billora_foods
for each row execute function billora_private.check_food_options();

create function billora_private.check_category_options() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.menu_options is distinct from old.menu_options
    and billora_private.valid_menu_options(new.menu_options, false)
    and exists (
      select 1 from jsonb_array_elements(old.menu_options) as previous(choice)
      where not new.menu_options @> jsonb_build_array(jsonb_build_object('id', choice->>'id'))
        and exists (
          select 1 from public.billora_foods f
          cross join lateral jsonb_array_elements(f.menu_options) as priced(option)
          where f.workspace_id = old.workspace_id and f.category_id = old.id
            and not option ? 'name' and option->>'id' = choice->>'id'
        )
    ) then
    raise exception 'Remove the price for this option from its foods before deleting it.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger billora_category_options
before update of menu_options on public.billora_categories
for each row execute function billora_private.check_category_options();

revoke execute on function billora_private.check_food_options(), billora_private.check_category_options()
  from public, anon, authenticated;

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
  selected_option jsonb;
  option_name text;
  unit_price integer;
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
  for item in select * from jsonb_to_recordset(p_lines) as input(id integer, quantity integer, "pricePaise" integer, "optionId" uuid) order by id, "optionId"
  loop
    if item.id is null or item.quantity is null or item.quantity not between 1 and 999999
      or item."pricePaise" is null or saved_lines @> jsonb_build_array(jsonb_strip_nulls(
        jsonb_build_object('id', item.id, 'optionId', item."optionId"))) then
      raise exception 'The bill contains invalid or duplicate items.' using errcode = 'P0001';
    end if;
    select f.name, f.price_paise, f.quantity, f.menu_options, c.menu_options as category_options
      into product
      from public.billora_foods f
      join public.billora_categories c on c.workspace_id = f.workspace_id and c.id = f.category_id
      where f.workspace_id = member.workspace_id and f.id = item.id and f.status = 'Available' and c.status = 'Active'
      for update of f for share of c;
    if not found or (product.quantity is not null and product.quantity < item.quantity) then
      raise exception 'An item is unavailable or there is not enough stock. Review the bill and try again.' using errcode = 'P0001';
    end if;
    option_name := null;
    unit_price := product.price_paise;
    if product.menu_options <> '[]' then
      select choice into selected_option from jsonb_array_elements(product.menu_options) as priced(choice)
        where choice->>'id' = item."optionId"::text;
      if found then
        unit_price := (selected_option->>'pricePaise')::integer;
        option_name := selected_option->>'name';
        if option_name is null then
          select choice->>'name' into option_name from jsonb_array_elements(product.category_options) as choices(choice)
            where choice->>'id' = item."optionId"::text;
        end if;
      end if;
      if option_name is null then
        raise exception 'Choose an available option for % and try again.', product.name using errcode = 'P0001';
      end if;
    elsif item."optionId" is not null then
      raise exception 'An option for % is no longer available. Review the bill and try again.', product.name using errcode = 'P0001';
    end if;
    if unit_price <> item."pricePaise" then
      raise exception 'A food price changed. Review the updated price before checkout.' using errcode = 'P0001';
    end if;
    update public.billora_foods set quantity = quantity - item.quantity
      where workspace_id = member.workspace_id and id = item.id and quantity is not null;
    subtotal := subtotal + unit_price::bigint * item.quantity;
    saved_lines := saved_lines || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'id', item.id, 'name', product.name, 'price', unit_price / 100.0, 'quantity', item.quantity,
      'optionId', item."optionId", 'optionName', option_name)));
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
