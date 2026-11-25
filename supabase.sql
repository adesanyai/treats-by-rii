-- Run in Supabase: SQL Editor. Stores orders only (products live in js/products.js).
create table orders (
  id uuid primary key default gen_random_uuid(),
  order_ref text not null,
  user_id uuid references auth.users(id),
  customer jsonb not null,
  items jsonb not null,
  total integer not null,
  created_at timestamptz default now()
);
alter table orders enable row level security;
create policy "anyone can place an order" on orders for insert to anon, authenticated with check (true);
create policy "users read own orders" on orders for select to authenticated using (auth.uid() = user_id);
