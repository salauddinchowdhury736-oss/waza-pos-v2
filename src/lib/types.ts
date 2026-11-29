export type Role = 'owner' | 'manager' | 'cashier';

export interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  role: Role;
  active: boolean;
}

export interface Variant {
  id: string;
  product_id: string;
  size: string;
  barcode: string;
  stock: number;
  is_active: boolean;
}

export interface Product {
  id: string;
  code: string;
  prefix: string;
  name: string;
  category: string;
  source: string | null;
  color: string | null;
  selling_price: number;
  low_stock_threshold: number;
  image: string | null;
  is_active: boolean;
  product_variants: Variant[];
  product_costs: { cost_price: number } | null;
}

export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  points: number;
  total_spent: number;
  visit_count: number;
  notes: string | null;
  created_at: string;
}

export interface SaleItem {
  id: string;
  sale_id: string;
  variant_id: string | null;
  product_code: string;
  product_name: string;
  size: string;
  barcode: string;
  quantity: number;
  price: number;
  total: number;
}

export interface Sale {
  id: string;
  invoice_number: string;
  customer_id: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  subtotal: number;
  discount: number;
  points_discount: number;
  credit_applied: number;
  total: number;
  payment_method: 'cash' | 'card' | 'mfs';
  payment_details: string | null;
  order_type: 'online' | 'offline';
  cashier_name: string | null;
  created_at: string;
  sale_items?: SaleItem[];
}

export interface ReturnRow {
  id: string;
  sale_id: string;
  type: 'refund' | 'exchange';
  reason: string | null;
  refund_amount: number;
  credit_used: boolean;
  created_by_name: string | null;
  created_at: string;
  sales?: { invoice_number: string } | null;
}

export interface AuditRow {
  id: number;
  user_name: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
}

export interface ReportTotals {
  units_sold: number;
  units_returned: number;
  orders: number;
  gross_revenue: number;
  refunds: number;
  net_revenue: number;
  cogs: number;
  profit: number;
  margin_pct: number;
}

export interface Report {
  prefix: string;
  totals: ReportTotals;
  stock: { units: number; at_cost: number; at_retail: number };
  products: { code: string; name: string; units: number; returned: number; revenue: number; profit: number; stock_left: number }[];
  by_size: { size: string; units: number; revenue: number }[];
  by_day: { d: string; units: number; revenue: number; profit: number }[];
  by_prefix: { prefix: string; units: number; revenue: number; profit: number; returned: number; stock_left: number }[];
}
