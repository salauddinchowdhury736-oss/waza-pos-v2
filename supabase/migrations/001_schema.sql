-- WAZA POS v2 — schema, roles, row level security

create type public.user_role as enum ('owner', 'manager', 'cashier');

-- Emails that become active owners the moment they sign up. Everyone else
-- signs up as an inactive cashier and must be approved by an owner.
create table public.owner_emails (email text primary key);
insert into public.owner_emails (email) values
  ('sayemakil456@gmail.com'),
  ('salauddinchowdhury736@gmail.com');
alter table public.owner_emails enable row level security; -- no policies: API cannot read it

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text,
  role public.user_role not null default 'cashier',
  active boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_owner boolean;
begin
  v_owner := exists (select 1 from public.owner_emails where lower(email) = lower(new.email));
  insert into public.profiles (id, email, full_name, role, active)
  values (new.id, new.email,
          coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(new.email, '@', 1)),
          case when v_owner then 'owner'::public.user_role else 'cashier'::public.user_role end,
          v_owner);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- role helpers (used by RLS and RPCs)
create function public.auth_role() returns public.user_role
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and active
$$;
create function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select public.auth_role() is not null
$$;
create function public.is_manager() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.auth_role() in ('owner', 'manager'), false)
$$;
create function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.auth_role() = 'owner', false)
$$;

-- ---------- catalogue ----------
create table public.products (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z]{1,6}-[0-9]{1,6}$'),
  prefix text generated always as (split_part(code, '-', 1)) stored,
  name text not null,
  category text not null default 'dress',
  source text,
  color text,
  selling_price numeric(12,2) not null check (selling_price >= 0),
  low_stock_threshold int not null default 3,
  image text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index products_prefix_idx on public.products (prefix);

-- cost price lives apart so cashiers can never read it
create table public.product_costs (
  product_id uuid primary key references public.products (id) on delete cascade,
  cost_price numeric(12,2) not null check (cost_price >= 0)
);

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  size text not null,
  barcode text not null unique,
  stock int not null default 0 check (stock >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (product_id, size)
);
create index variants_product_idx on public.product_variants (product_id);

create table public.code_counters (
  prefix text primary key,
  last_no int not null default 0
);
alter table public.code_counters enable row level security;

create function public.set_variant_barcode() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_code text;
begin
  select code into v_code from public.products where id = new.product_id;
  new.size := btrim(new.size);
  new.barcode := v_code || '-' || upper(regexp_replace(new.size, '[^A-Za-z0-9]', '', 'g'));
  return new;
end $$;
create trigger variant_barcode before insert on public.product_variants
  for each row execute function public.set_variant_barcode();

create function public.protect_product_code() returns trigger
language plpgsql as $$
begin
  if new.code <> old.code then raise exception 'Product code cannot be changed'; end if;
  new.updated_at := now();
  return new;
end $$;
create trigger product_code_guard before update on public.products
  for each row execute function public.protect_product_code();

-- ---------- customers ----------
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text unique,
  points int not null default 0 check (points >= 0),
  total_spent numeric(12,2) not null default 0,
  visit_count int not null default 0,
  notes text,
  created_at timestamptz not null default now()
);

-- ---------- sales ----------
create sequence public.invoice_seq start 1;

create table public.sales (
  id uuid primary key default gen_random_uuid(),
  invoice_number text not null unique,
  customer_id uuid references public.customers (id),
  customer_name text,
  customer_phone text,
  subtotal numeric(12,2) not null,
  discount numeric(12,2) not null default 0,
  points_discount numeric(12,2) not null default 0,
  credit_applied numeric(12,2) not null default 0,
  total numeric(12,2) not null,
  payment_method text not null check (payment_method in ('cash', 'card', 'mfs')),
  payment_details text,
  order_type text not null default 'offline' check (order_type in ('online', 'offline')),
  created_by uuid references auth.users (id),
  cashier_name text,
  created_at timestamptz not null default now()
);
create index sales_created_idx on public.sales (created_at);

create table public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales (id) on delete cascade,
  variant_id uuid references public.product_variants (id),
  product_id uuid references public.products (id),
  product_code text not null,
  product_name text not null,
  size text not null,
  barcode text not null,
  quantity int not null check (quantity > 0),
  price numeric(12,2) not null,
  total numeric(12,2) not null
);
create index sale_items_sale_idx on public.sale_items (sale_id);
create index sale_items_code_idx on public.sale_items (product_code text_pattern_ops);

create table public.sale_item_costs (
  sale_item_id uuid primary key references public.sale_items (id) on delete cascade,
  cost_price numeric(12,2) not null
);

-- ---------- returns ----------
create table public.returns (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales (id),
  type text not null check (type in ('refund', 'exchange')),
  reason text,
  refund_amount numeric(12,2) not null default 0,
  credit_used boolean not null default false,
  credit_sale_id uuid references public.sales (id),
  created_by uuid references auth.users (id),
  created_by_name text,
  created_at timestamptz not null default now()
);

create table public.return_items (
  id uuid primary key default gen_random_uuid(),
  return_id uuid not null references public.returns (id) on delete cascade,
  sale_item_id uuid not null references public.sale_items (id),
  variant_id uuid references public.product_variants (id),
  product_code text not null,
  quantity int not null check (quantity > 0),
  restock boolean not null default true,
  refund_amount numeric(12,2) not null
);

-- ---------- stock + audit ----------
create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid not null references public.product_variants (id) on delete cascade,
  delta int not null,
  reason text not null,
  ref text,
  created_by uuid,
  created_by_name text,
  created_at timestamptz not null default now()
);
create index stock_mov_variant_idx on public.stock_movements (variant_id, created_at desc);

create table public.audit_log (
  id bigserial primary key,
  user_id uuid,
  user_name text,
  action text not null,
  entity text not null,
  entity_id text,
  details jsonb,
  created_at timestamptz not null default now()
);
create index audit_created_idx on public.audit_log (created_at desc);

create function public.log_audit(p_action text, p_entity text, p_entity_id text, p_details jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  select coalesce(full_name, email) into v_name from public.profiles where id = auth.uid();
  insert into public.audit_log (user_id, user_name, action, entity, entity_id, details)
  values (auth.uid(), coalesce(v_name, 'system'), p_action, p_entity, p_entity_id, p_details);
end $$;

-- audit triggers for direct catalogue edits
create function public.audit_products() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.log_audit('product_created', 'product', new.code,
      jsonb_build_object('name', new.name, 'price', new.selling_price));
  elsif tg_op = 'UPDATE' then
    if new.selling_price is distinct from old.selling_price
       or new.name is distinct from old.name
       or new.is_active is distinct from old.is_active then
      perform public.log_audit('product_updated', 'product', new.code,
        jsonb_build_object('name', new.name,
          'old_price', old.selling_price, 'new_price', new.selling_price,
          'old_active', old.is_active, 'new_active', new.is_active));
    end if;
  end if;
  return new;
end $$;
create trigger products_audit after insert or update on public.products
  for each row execute function public.audit_products();

create function public.audit_costs() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_code text;
begin
  select code into v_code from public.products where id = new.product_id;
  if tg_op = 'INSERT' then
    perform public.log_audit('cost_set', 'product', v_code, jsonb_build_object('cost', new.cost_price));
  elsif new.cost_price is distinct from old.cost_price then
    perform public.log_audit('cost_changed', 'product', v_code,
      jsonb_build_object('old_cost', old.cost_price, 'new_cost', new.cost_price));
  end if;
  return new;
end $$;
create trigger costs_audit after insert or update on public.product_costs
  for each row execute function public.audit_costs();

create function public.variant_initial_stock() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if new.stock > 0 then
    select coalesce(full_name, email) into v_name from public.profiles where id = auth.uid();
    insert into public.stock_movements (variant_id, delta, reason, ref, created_by, created_by_name)
    values (new.id, new.stock, 'initial', new.barcode, auth.uid(), v_name);
  end if;
  return new;
end $$;
create trigger variants_initial_stock after insert on public.product_variants
  for each row execute function public.variant_initial_stock();

-- ---------- grants ----------
revoke all on all tables in schema public from anon;
revoke insert, update, delete on all tables in schema public from authenticated;
grant select on public.profiles, public.products, public.product_variants, public.customers,
  public.sales, public.sale_items, public.returns, public.return_items to authenticated;
grant select on public.product_costs, public.sale_item_costs, public.stock_movements,
  public.audit_log to authenticated;
grant insert, update on public.products to authenticated;
grant insert, update on public.product_costs to authenticated;
grant insert (product_id, size, stock) on public.product_variants to authenticated;
grant update (size, is_active) on public.product_variants to authenticated;
grant update (name, notes) on public.customers to authenticated;

-- ---------- row level security ----------
alter table public.products enable row level security;
alter table public.product_costs enable row level security;
alter table public.product_variants enable row level security;
alter table public.customers enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.sale_item_costs enable row level security;
alter table public.returns enable row level security;
alter table public.return_items enable row level security;
alter table public.stock_movements enable row level security;
alter table public.audit_log enable row level security;

create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_manager());

create policy products_read on public.products for select to authenticated using (public.is_staff());
create policy products_insert on public.products for insert to authenticated with check (public.is_manager());
create policy products_update on public.products for update to authenticated
  using (public.is_manager()) with check (public.is_manager());

create policy costs_read on public.product_costs for select to authenticated using (public.is_manager());
create policy costs_insert on public.product_costs for insert to authenticated with check (public.is_manager());
create policy costs_update on public.product_costs for update to authenticated
  using (public.is_manager()) with check (public.is_manager());

create policy variants_read on public.product_variants for select to authenticated using (public.is_staff());
create policy variants_insert on public.product_variants for insert to authenticated with check (public.is_manager());
create policy variants_update on public.product_variants for update to authenticated
  using (public.is_manager()) with check (public.is_manager());

create policy customers_read on public.customers for select to authenticated using (public.is_staff());
create policy customers_update on public.customers for update to authenticated
  using (public.is_manager()) with check (public.is_manager());

create policy sales_read on public.sales for select to authenticated using (public.is_staff());
create policy sale_items_read on public.sale_items for select to authenticated using (public.is_staff());
create policy sale_costs_read on public.sale_item_costs for select to authenticated using (public.is_manager());
create policy returns_read on public.returns for select to authenticated using (public.is_staff());
create policy return_items_read on public.return_items for select to authenticated using (public.is_staff());
create policy stock_mov_read on public.stock_movements for select to authenticated using (public.is_manager());
create policy audit_read on public.audit_log for select to authenticated using (public.is_manager());

-- ---------- product image storage ----------
insert into storage.buckets (id, name, public) values ('product-images', 'product-images', true)
  on conflict (id) do nothing;
create policy product_images_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and public.is_manager());
create policy product_images_update on storage.objects for update to authenticated
  using (bucket_id = 'product-images' and public.is_manager());
create policy product_images_delete on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and public.is_manager());
