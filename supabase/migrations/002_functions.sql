-- WAZA POS v2 — business logic (all money/stock changes happen here, atomically)

-- Next free product code for a prefix, e.g. RN -> RN-0001
create function public.next_product_code(p_prefix text) returns text
language plpgsql security definer set search_path = public as $$
declare v_p text := upper(btrim(coalesce(p_prefix, ''))); v_n int; v_code text;
begin
  if not public.is_manager() then raise exception 'Not authorised'; end if;
  if v_p !~ '^[A-Z]{1,6}$' then raise exception 'Prefix must be 1-6 letters'; end if;
  loop
    insert into public.code_counters (prefix, last_no) values (v_p, 1)
      on conflict (prefix) do update set last_no = public.code_counters.last_no + 1
      returning last_no into v_n;
    v_code := v_p || '-' || lpad(v_n::text, 4, '0');
    exit when not exists (select 1 from public.products where code = v_code);
  end loop;
  return v_code;
end $$;

-- Receive / adjust stock by scanning a barcode
create function public.adjust_stock(p_barcode text, p_delta int, p_reason text default 'receive')
returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; v_name text; v_new int;
begin
  if not public.is_manager() then raise exception 'Not authorised'; end if;
  if p_delta is null or p_delta = 0 then raise exception 'Quantity cannot be zero'; end if;
  select pv.id, pv.stock, pv.size, pv.barcode, p.name, p.code into r
    from public.product_variants pv join public.products p on p.id = pv.product_id
    where pv.barcode = upper(btrim(p_barcode)) for update of pv;
  if not found then raise exception 'Barcode % not found', p_barcode; end if;
  v_new := r.stock + p_delta;
  if v_new < 0 then raise exception 'Stock cannot go below zero (% has %)', r.barcode, r.stock; end if;
  update public.product_variants set stock = v_new where id = r.id;
  select coalesce(full_name, email) into v_name from public.profiles where id = auth.uid();
  insert into public.stock_movements (variant_id, delta, reason, ref, created_by, created_by_name)
    values (r.id, p_delta, coalesce(nullif(btrim(p_reason), ''), 'adjust'), r.barcode, auth.uid(), v_name);
  if coalesce(p_reason, '') <> 'receive' then
    perform public.log_audit('stock_adjusted', 'variant', r.barcode,
      jsonb_build_object('delta', p_delta, 'old', r.stock, 'new', v_new, 'reason', p_reason));
  end if;
  return jsonb_build_object('barcode', r.barcode, 'code', r.code, 'name', r.name,
                            'size', r.size, 'stock', v_new);
end $$;

-- Complete a sale. Prices come from the database, never from the browser.
create function public.create_sale(
  p_customer_name text, p_customer_phone text, p_items jsonb, p_discount numeric,
  p_payment_method text, p_payment_details text, p_order_type text,
  p_redeem_points int default 0, p_return_id uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_role public.user_role := public.auth_role();
  v_uid uuid := auth.uid();
  v_name text; it jsonb; v_var record;
  v_qty int; v_sub numeric := 0; v_disc numeric := coalesce(p_discount, 0);
  v_redeem int := coalesce(p_redeem_points, 0);
  v_points_disc numeric := 0; v_credit numeric := 0; v_total numeric;
  v_cust uuid; v_cust_points int := 0; v_sale uuid; v_inv text; v_item uuid;
  v_phone text := nullif(btrim(coalesce(p_customer_phone, '')), '');
  v_cname text := nullif(btrim(coalesce(p_customer_name, '')), '');
begin
  if v_role is null then raise exception 'Not authorised'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Cart is empty';
  end if;
  if p_payment_method not in ('cash', 'card', 'mfs') then raise exception 'Invalid payment method'; end if;
  if p_order_type not in ('online', 'offline') then raise exception 'Invalid order type'; end if;
  if v_disc < 0 or v_redeem < 0 then raise exception 'Invalid discount'; end if;

  for it in select * from jsonb_array_elements(p_items) loop
    v_qty := (it ->> 'quantity')::int;
    if v_qty is null or v_qty <= 0 then raise exception 'Invalid quantity'; end if;
    select p.selling_price into v_var
      from public.product_variants v join public.products p on p.id = v.product_id
      where v.id = (it ->> 'variant_id')::uuid and v.is_active and p.is_active;
    if not found then raise exception 'An item in the cart is no longer available'; end if;
    v_sub := v_sub + v_var.selling_price * v_qty;
  end loop;

  if v_disc > v_sub then raise exception 'Discount exceeds subtotal'; end if;
  if v_role = 'cashier' and v_disc > round(v_sub * 0.10, 2) then
    raise exception 'Cashiers can give up to 10%% discount. Ask a manager for more.';
  end if;

  if v_phone is not null then
    insert into public.customers (name, phone) values (coalesce(v_cname, 'Customer'), v_phone)
      on conflict (phone) do update set phone = excluded.phone
      returning id, points into v_cust, v_cust_points;
  end if;

  if v_redeem > 0 then
    if v_cust is null then raise exception 'Customer phone is needed to redeem points'; end if;
    if v_redeem > v_cust_points then raise exception 'Customer only has % points', v_cust_points; end if;
    v_points_disc := v_redeem;
    if v_points_disc > v_sub - v_disc then raise exception 'Too many points for this sale'; end if;
  end if;

  if p_return_id is not null then
    select refund_amount into v_credit from public.returns
      where id = p_return_id and type = 'exchange' and not credit_used for update;
    if not found then raise exception 'Exchange credit not found or already used'; end if;
    if v_credit > v_sub - v_disc - v_points_disc then
      raise exception 'Exchange credit is larger than this purchase; add more items or refund instead';
    end if;
  end if;

  v_total := v_sub - v_disc - v_points_disc - v_credit;
  select coalesce(full_name, email) into v_name from public.profiles where id = v_uid;
  v_inv := 'WAZA-' || lpad(nextval('public.invoice_seq')::text, 4, '0');

  insert into public.sales (invoice_number, customer_id, customer_name, customer_phone, subtotal, discount,
      points_discount, credit_applied, total, payment_method, payment_details, order_type, created_by, cashier_name)
    values (v_inv, v_cust, v_cname, v_phone, v_sub, v_disc, v_points_disc, v_credit, v_total,
      p_payment_method, nullif(btrim(coalesce(p_payment_details, '')), ''), p_order_type, v_uid, v_name)
    returning id into v_sale;

  for it in select * from jsonb_array_elements(p_items) loop
    v_qty := (it ->> 'quantity')::int;
    select v.id vid, v.barcode, v.size, p.id pid, p.code, p.name, p.selling_price, pc.cost_price into v_var
      from public.product_variants v join public.products p on p.id = v.product_id
      left join public.product_costs pc on pc.product_id = p.id
      where v.id = (it ->> 'variant_id')::uuid;
    update public.product_variants set stock = stock - v_qty where id = v_var.vid and stock >= v_qty;
    if not found then raise exception 'Not enough stock for % (size %)', v_var.name, v_var.size; end if;
    insert into public.sale_items (sale_id, variant_id, product_id, product_code, product_name, size, barcode,
        quantity, price, total)
      values (v_sale, v_var.vid, v_var.pid, v_var.code, v_var.name, v_var.size, v_var.barcode,
        v_qty, v_var.selling_price, v_var.selling_price * v_qty)
      returning id into v_item;
    insert into public.sale_item_costs (sale_item_id, cost_price) values (v_item, coalesce(v_var.cost_price, 0));
    insert into public.stock_movements (variant_id, delta, reason, ref, created_by, created_by_name)
      values (v_var.vid, -v_qty, 'sale', v_inv, v_uid, v_name);
  end loop;

  if v_cust is not null then
    update public.customers set total_spent = total_spent + v_total, visit_count = visit_count + 1,
      points = points - v_redeem + floor(v_total / 100)::int where id = v_cust;
  end if;
  if v_credit > 0 then
    update public.returns set credit_used = true, credit_sale_id = v_sale where id = p_return_id;
  end if;
  if v_disc > 0 or v_redeem > 0 or v_credit > 0 then
    perform public.log_audit('sale_discounted', 'sale', v_inv,
      jsonb_build_object('subtotal', v_sub, 'discount', v_disc, 'points', v_redeem, 'credit', v_credit, 'total', v_total));
  end if;
  return v_sale;
end $$;

-- Refund or exchange items from a past sale (managers and owners only)
create function public.process_return(p_sale_id uuid, p_items jsonb, p_type text, p_reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_sale record; v_si record; it jsonb; v_ret uuid; v_name text;
  v_qty int; v_done int; v_ratio numeric; v_line numeric; v_sum numeric := 0; v_restock boolean;
begin
  if not public.is_manager() then raise exception 'Only a manager or owner can process returns'; end if;
  if p_type not in ('refund', 'exchange') then raise exception 'Invalid return type'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Select at least one item';
  end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then raise exception 'Sale not found'; end if;
  v_ratio := case when v_sale.subtotal > 0 then v_sale.total / v_sale.subtotal else 0 end;
  select coalesce(full_name, email) into v_name from public.profiles where id = auth.uid();
  insert into public.returns (sale_id, type, reason, created_by, created_by_name)
    values (p_sale_id, p_type, nullif(btrim(coalesce(p_reason, '')), ''), auth.uid(), v_name)
    returning id into v_ret;

  for it in select * from jsonb_array_elements(p_items) loop
    select * into v_si from public.sale_items where id = (it ->> 'sale_item_id')::uuid and sale_id = p_sale_id;
    if not found then raise exception 'Item does not belong to this sale'; end if;
    v_qty := (it ->> 'quantity')::int;
    if v_qty is null or v_qty <= 0 then raise exception 'Invalid quantity'; end if;
    select coalesce(sum(quantity), 0) into v_done from public.return_items where sale_item_id = v_si.id;
    if v_qty > v_si.quantity - v_done then
      raise exception 'Cannot return more than was sold (% already returned)', v_done;
    end if;
    v_line := round(v_si.price * v_qty * v_ratio, 2);
    v_restock := coalesce((it ->> 'restock')::boolean, true);
    insert into public.return_items (return_id, sale_item_id, variant_id, product_code, quantity, restock, refund_amount)
      values (v_ret, v_si.id, v_si.variant_id, v_si.product_code, v_qty, v_restock, v_line);
    if v_restock and v_si.variant_id is not null then
      update public.product_variants set stock = stock + v_qty where id = v_si.variant_id;
      insert into public.stock_movements (variant_id, delta, reason, ref, created_by, created_by_name)
        values (v_si.variant_id, v_qty, 'return', v_sale.invoice_number, auth.uid(), v_name);
    end if;
    v_sum := v_sum + v_line;
  end loop;

  update public.returns set refund_amount = v_sum where id = v_ret;
  if p_type = 'refund' and v_sale.customer_id is not null then
    update public.customers set total_spent = greatest(total_spent - v_sum, 0),
      points = greatest(points - floor(v_sum / 100)::int, 0) where id = v_sale.customer_id;
  end if;
  perform public.log_audit('return_' || p_type, 'sale', v_sale.invoice_number,
    jsonb_build_object('amount', v_sum, 'reason', p_reason));
  return v_ret;
end $$;

-- Owner approves staff and sets their role
create function public.set_user_access(p_user uuid, p_role public.user_role, p_active boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_email text;
begin
  if not public.is_owner() then raise exception 'Only the owner can manage staff'; end if;
  if p_user = auth.uid() then raise exception 'You cannot change your own access'; end if;
  update public.profiles set role = p_role, active = p_active where id = p_user returning email into v_email;
  if not found then raise exception 'User not found'; end if;
  perform public.log_audit('staff_access', 'user', v_email,
    jsonb_build_object('role', p_role, 'active', p_active));
end $$;

-- Sales / profit report, optionally limited to a code prefix such as RN
create function public.get_report(p_prefix text, p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_pref text := upper(regexp_replace(coalesce(p_prefix, ''), '[^A-Za-z0-9-]', '', 'g'));
  v_res jsonb;
begin
  if not public.is_manager() then raise exception 'Not authorised'; end if;
  with li as (
    select si.product_code, si.product_name, si.size, si.quantity, s.id sale_id, s.created_at,
           case when s.subtotal > 0 then round(si.total * s.total / s.subtotal, 2) else 0 end net,
           coalesce(c.cost_price, 0) * si.quantity cost
    from public.sale_items si
    join public.sales s on s.id = si.sale_id
    left join public.sale_item_costs c on c.sale_item_id = si.id
    where s.created_at >= p_from and s.created_at < p_to and si.product_code like v_pref || '%'
  ),
  ri as (
    select x.product_code, x.quantity,
           case when r.type = 'refund' then x.refund_amount else 0 end cash_refund,
           case when x.restock then coalesce(c.cost_price, 0) * x.quantity else 0 end recovered
    from public.return_items x
    join public.returns r on r.id = x.return_id
    left join public.sale_item_costs c on c.sale_item_id = x.sale_item_id
    where r.created_at >= p_from and r.created_at < p_to and x.product_code like v_pref || '%'
  ),
  tot as (select coalesce(sum(quantity), 0) units, count(distinct sale_id) orders,
                 coalesce(sum(net), 0) gross, coalesce(sum(cost), 0) cogs from li),
  rt as (select coalesce(sum(quantity), 0) units, coalesce(sum(cash_refund), 0) refunds,
                coalesce(sum(recovered), 0) recovered from ri),
  byp as (select product_code code, max(product_name) name, sum(quantity) units, sum(net) gross, sum(cost) cogs
          from li group by product_code),
  bypr as (select product_code code, sum(quantity) units, sum(cash_refund) refunds, sum(recovered) recovered
           from ri group by product_code),
  pf as (
    select b.code, b.name, b.units, coalesce(r.units, 0) returned,
           b.gross - coalesce(r.refunds, 0) revenue,
           (b.gross - coalesce(r.refunds, 0)) - (b.cogs - coalesce(r.recovered, 0)) profit,
           (select coalesce(sum(v.stock), 0) from public.product_variants v
              join public.products p on p.id = v.product_id where p.code = b.code) stock_left
    from byp b left join bypr r on r.code = b.code
  ),
  bys as (select size, sum(quantity) units, sum(net) revenue from li group by size),
  byd as (select (created_at at time zone 'Asia/Dhaka')::date d, sum(quantity) units, sum(net) revenue,
                 sum(net) - sum(cost) profit from li group by 1),
  xs as (select split_part(code, '-', 1) prefix, sum(units) units, sum(revenue) revenue, sum(profit) profit,
                sum(returned) returned from pf group by 1),
  kp as (select p.prefix, sum(v.stock) stock_left from public.product_variants v
           join public.products p on p.id = v.product_id
           where p.is_active and p.code like v_pref || '%' group by p.prefix),
  px as (select coalesce(xs.prefix, kp.prefix) prefix, coalesce(xs.units, 0) units, coalesce(xs.revenue, 0) revenue,
                coalesce(xs.profit, 0) profit, coalesce(xs.returned, 0) returned, coalesce(kp.stock_left, 0) stock_left
         from xs full join kp on kp.prefix = xs.prefix),
  stk as (select coalesce(sum(v.stock), 0) units, coalesce(sum(v.stock * coalesce(pc.cost_price, 0)), 0) at_cost,
                 coalesce(sum(v.stock * p.selling_price), 0) at_retail
          from public.product_variants v join public.products p on p.id = v.product_id
          left join public.product_costs pc on pc.product_id = p.id
          where p.is_active and v.is_active and p.code like v_pref || '%')
  select jsonb_build_object(
    'prefix', v_pref, 'from', p_from, 'to', p_to,
    'totals', jsonb_build_object(
      'units_sold', t.units, 'units_returned', r.units, 'orders', t.orders,
      'gross_revenue', t.gross, 'refunds', r.refunds, 'net_revenue', t.gross - r.refunds,
      'cogs', t.cogs - r.recovered,
      'profit', (t.gross - r.refunds) - (t.cogs - r.recovered),
      'margin_pct', case when t.gross - r.refunds > 0
        then round(100 * ((t.gross - r.refunds) - (t.cogs - r.recovered)) / (t.gross - r.refunds), 1) else 0 end),
    'stock', jsonb_build_object('units', k.units, 'at_cost', k.at_cost, 'at_retail', k.at_retail),
    'products', coalesce((select jsonb_agg(to_jsonb(x)) from
        (select * from pf order by revenue desc limit 50) x), '[]'::jsonb),
    'by_size', coalesce((select jsonb_agg(to_jsonb(x)) from
        (select * from bys order by units desc) x), '[]'::jsonb),
    'by_day', coalesce((select jsonb_agg(to_jsonb(x)) from
        (select * from byd order by d) x), '[]'::jsonb),
    'by_prefix', coalesce((select jsonb_agg(to_jsonb(x)) from
        (select * from px order by revenue desc limit 50) x), '[]'::jsonb)
  ) into v_res
  from tot t, rt r, stk k;
  return v_res;
end $$;

-- Business snapshot used by the AI assistant (manager/owner only)
create function public.ai_snapshot() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_now timestamptz := now(); v_cur jsonb; v_prev jsonb;
begin
  if not public.is_manager() then raise exception 'Not authorised'; end if;
  v_cur := public.get_report('', v_now - interval '30 days', v_now + interval '1 minute');
  v_prev := public.get_report('', v_now - interval '60 days', v_now - interval '30 days');
  return jsonb_build_object(
    'generated_at', v_now,
    'currency', 'BDT (৳)',
    'last_30_days', v_cur,
    'previous_30_days_totals', v_prev -> 'totals',
    'low_stock', coalesce((select jsonb_agg(to_jsonb(x)) from (
        select p.code, p.name, v.size, v.stock from public.product_variants v
        join public.products p on p.id = v.product_id
        where p.is_active and v.is_active and v.stock <= p.low_stock_threshold
        order by v.stock, p.code limit 30) x), '[]'::jsonb),
    'unsold_30_days_with_stock', coalesce((select jsonb_agg(to_jsonb(x)) from (
        select p.code, p.name, sum(v.stock) units,
               round(sum(v.stock * coalesce(pc.cost_price, 0))) value_at_cost
        from public.products p
        join public.product_variants v on v.product_id = p.id
        left join public.product_costs pc on pc.product_id = p.id
        where p.is_active and not exists (
          select 1 from public.sale_items si join public.sales s on s.id = si.sale_id
          where si.product_id = p.id and s.created_at > v_now - interval '30 days')
        group by p.code, p.name having sum(v.stock) > 0
        order by 4 desc limit 15) x), '[]'::jsonb),
    'top_customers', coalesce((select jsonb_agg(to_jsonb(x)) from (
        select name, visit_count visits, total_spent, points from public.customers
        order by total_spent desc limit 10) x), '[]'::jsonb),
    'weekday_pattern_60_days', coalesce((select jsonb_agg(to_jsonb(x)) from (
        select to_char(created_at at time zone 'Asia/Dhaka', 'Dy') weekday, count(*) orders, sum(total) revenue
        from public.sales where created_at > v_now - interval '60 days'
        group by 1) x), '[]'::jsonb),
    'payment_mix_30_days', coalesce((select jsonb_agg(to_jsonb(x)) from (
        select payment_method, count(*) orders, sum(total) revenue from public.sales
        where created_at > v_now - interval '30 days' group by 1) x), '[]'::jsonb),
    'order_type_mix_30_days', coalesce((select jsonb_agg(to_jsonb(x)) from (
        select order_type, count(*) orders, sum(total) revenue from public.sales
        where created_at > v_now - interval '30 days' group by 1) x), '[]'::jsonb)
  );
end $$;

-- only signed-in users may call these
revoke execute on all functions in schema public from public, anon;
grant execute on function public.auth_role(), public.is_staff(), public.is_manager(), public.is_owner(),
  public.next_product_code(text), public.adjust_stock(text, int, text),
  public.create_sale(text, text, jsonb, numeric, text, text, text, int, uuid),
  public.process_return(uuid, jsonb, text, text),
  public.set_user_access(uuid, public.user_role, boolean),
  public.get_report(text, timestamptz, timestamptz), public.ai_snapshot()
  to authenticated;
