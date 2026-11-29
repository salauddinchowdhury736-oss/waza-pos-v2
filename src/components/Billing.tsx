import { useEffect, useMemo, useState } from 'react';
import { Minus, Plus, Printer, Trash2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { Customer, Product, ReturnRow, Role, Sale, Variant } from '../lib/types';
import { beep, dateTime, errMsg, money, useLoad } from '../lib/util';
import { ErrorBox, Field, PrintArea, ScanInput, Spinner, useToast } from './ui';

interface Line { variant: Variant; product: Product; qty: number }

export function Billing({ role }: { role: Role }) {
  const toast = useToast();
  const [cart, setCart] = useState<Line[]>([]);
  const [q, setQ] = useState('');
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [found, setFound] = useState<Customer | null>(null);
  const [discMode, setDiscMode] = useState<'amount' | 'percent'>('amount');
  const [discVal, setDiscVal] = useState('');
  const [redeem, setRedeem] = useState('');
  const [creditId, setCreditId] = useState('');
  const [method, setMethod] = useState<'cash' | 'card' | 'mfs'>('cash');
  const [details, setDetails] = useState('');
  const [orderType, setOrderType] = useState<'offline' | 'online'>('offline');
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<Sale | null>(null);

  const { data, loading, error, reload } = useLoad(async () => {
    const [p, c] = await Promise.all([
      supabase.from('products').select('*, product_variants(*)').eq('is_active', true),
      supabase.from('returns').select('*, sales!returns_sale_id_fkey(invoice_number)').eq('type', 'exchange').eq('credit_used', false),
    ]);
    if (p.error) throw p.error;
    if (c.error) throw c.error;
    return { products: p.data as unknown as Product[], credits: c.data as unknown as ReturnRow[] };
  }, []);

  const byBarcode = useMemo(() => {
    const m = new Map<string, Line>();
    for (const p of data?.products ?? []) for (const v of p.product_variants) if (v.is_active) m.set(v.barcode, { variant: v, product: p, qty: 0 });
    return m;
  }, [data]);

  function addVariant(variant: Variant, product: Product) {
    const inCart = cart.find((l) => l.variant.id === variant.id)?.qty ?? 0;
    if (inCart + 1 > variant.stock) { beep(false); return toast(`Only ${variant.stock} in stock for ${product.name} (${variant.size})`, 'err'); }
    beep(true);
    setCart((c) => c.some((l) => l.variant.id === variant.id) ? c.map((l) => (l.variant.id === variant.id ? { ...l, qty: l.qty + 1 } : l)) : [...c, { variant, product, qty: 1 }]);
  }
  function onScan(code: string) {
    const hit = byBarcode.get(code);
    if (!hit) { beep(false); return toast(`Barcode ${code} not found`, 'err'); }
    addVariant(hit.variant, hit.product);
  }
  const setQty = (id: string, qty: number) =>
    setCart((c) => c.flatMap((l) => {
      if (l.variant.id !== id) return [l];
      if (qty <= 0) return [];
      if (qty > l.variant.stock) { toast(`Only ${l.variant.stock} in stock`, 'err'); return [l]; }
      return [{ ...l, qty }];
    }));

  async function lookupCustomer() {
    const ph = phone.trim();
    if (!ph) return setFound(null);
    const { data: c } = await supabase.from('customers').select('*').eq('phone', ph).maybeSingle();
    setFound((c as Customer | null) ?? null);
    if (c && !name) setName((c as Customer).name);
  }

  const subtotal = cart.reduce((s, l) => s + l.qty * l.product.selling_price, 0);
  const discount = Math.min(subtotal, Math.max(0, discMode === 'percent' ? Math.round((subtotal * (Number(discVal) || 0)) / 100) : Number(discVal) || 0));
  const credit = data?.credits.find((c) => c.id === creditId)?.refund_amount ?? 0;
  const maxRedeem = Math.max(0, Math.min(found?.points ?? 0, subtotal - discount - credit));
  const points = Math.min(maxRedeem, Math.max(0, Math.floor(Number(redeem) || 0)));
  const total = subtotal - discount - points - credit;
  const cashierOverLimit = role === 'cashier' && discount > subtotal * 0.1;

  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return (data?.products ?? []).filter((p) => p.code.toLowerCase().includes(s) || p.name.toLowerCase().includes(s)).slice(0, 6);
  }, [q, data]);

  async function checkout() {
    if (!cart.length) return toast('Cart is empty', 'err');
    if (credit > subtotal - discount - points) return toast('The exchange credit is bigger than this purchase', 'err');
    setBusy(true);
    const { data: id, error: e } = await supabase.rpc('create_sale', {
      p_customer_name: name, p_customer_phone: phone, p_items: cart.map((l) => ({ variant_id: l.variant.id, quantity: l.qty })),
      p_discount: discount, p_payment_method: method, p_payment_details: details, p_order_type: orderType,
      p_redeem_points: points, p_return_id: creditId || null,
    });
    setBusy(false);
    if (e) { beep(false); return toast(errMsg(e), 'err'); }
    const { data: sale } = await supabase.from('sales').select('*, sale_items(*)').eq('id', id as string).single();
    toast('Sale completed');
    setReceipt(sale as unknown as Sale);
    setCart([]); setPhone(''); setName(''); setFound(null); setDiscVal(''); setRedeem(''); setCreditId(''); setDetails(''); setOrderType('offline');
    void reload();
    setTimeout(() => window.print(), 300);
  }

  if (loading) return <Spinner />;
  if (error || !data) return <ErrorBox text={error ?? 'Failed to load'} />;

  return (
    <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
      <div className="space-y-3">
        <div className="card space-y-2 p-4">
          <div className="text-sm font-semibold">Scan items</div>
          <ScanInput onScan={onScan} />
          <input className="input" placeholder="…or search by code or name" value={q} onChange={(e) => setQ(e.target.value)} />
          {matches.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-2 rounded-lg border p-2 text-sm">
              <div><b className="font-mono">{p.code}</b> {p.name} <span className="text-gray-500">{money(p.selling_price)}</span></div>
              <div className="flex flex-wrap gap-1">
                {p.product_variants.filter((v) => v.is_active).map((v) => (
                  <button key={v.id} disabled={v.stock <= 0} className="btn-secondary px-2 py-1 text-xs" onClick={() => addVariant(v, p)}>{v.size} ({v.stock})</button>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="card overflow-hidden">
          <div className="border-b p-3 text-sm font-semibold">Cart ({cart.reduce((s, l) => s + l.qty, 0)} items)</div>
          {cart.length === 0 ? <p className="p-6 text-center text-sm text-gray-500">Scan a sticker to start a sale.</p> : (
            <table className="w-full"><tbody>
              {cart.map((l) => (
                <tr key={l.variant.id} className="border-t">
                  <td className="td"><div className="font-medium">{l.product.name}</div><div className="font-mono text-xs text-gray-500">{l.variant.barcode}</div></td>
                  <td className="td">
                    <div className="flex items-center gap-1">
                      <button className="btn-secondary px-1.5 py-1" onClick={() => setQty(l.variant.id, l.qty - 1)}><Minus size={13} /></button>
                      <span className="w-7 text-center">{l.qty}</span>
                      <button className="btn-secondary px-1.5 py-1" onClick={() => setQty(l.variant.id, l.qty + 1)}><Plus size={13} /></button>
                    </div>
                  </td>
                  <td className="td text-right">{money(l.qty * l.product.selling_price)}</td>
                  <td className="td"><button className="text-red-600" onClick={() => setQty(l.variant.id, 0)}><Trash2 size={15} /></button></td>
                </tr>
              ))}
            </tbody></table>
          )}
        </div>
      </div>

      <div className="card space-y-3 p-4">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Customer phone"><input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} onBlur={lookupCustomer} placeholder="optional" /></Field>
          <Field label="Customer name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="optional" /></Field>
        </div>
        {found && <div className="rounded-lg bg-purple-50 p-2 text-xs text-purple-900">Returning customer · {found.visit_count} visits · spent {money(found.total_spent)} · <b>{found.points} points</b> (1 point = ৳1)</div>}

        <div className="grid grid-cols-2 gap-2">
          <Field label={`Discount ${discMode === 'percent' ? '(%)' : '(৳)'}`}>
            <div className="flex gap-1">
              <input className="input" type="number" min="0" value={discVal} onChange={(e) => setDiscVal(e.target.value)} />
              <button type="button" className="btn-secondary px-2" onClick={() => setDiscMode(discMode === 'amount' ? 'percent' : 'amount')}>{discMode === 'amount' ? '৳' : '%'}</button>
            </div>
          </Field>
          <Field label={`Redeem points (max ${maxRedeem})`}><input className="input" type="number" min="0" max={maxRedeem} value={redeem} onChange={(e) => setRedeem(e.target.value)} disabled={!maxRedeem} /></Field>
        </div>
        {cashierOverLimit && <div className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800">Cashiers can give at most 10% off. A manager must make this sale.</div>}
        {data.credits.length > 0 && (
          <Field label="Exchange credit">
            <select className="input" value={creditId} onChange={(e) => setCreditId(e.target.value)}>
              <option value="">None</option>
              {data.credits.map((c) => <option key={c.id} value={c.id}>{c.sales?.invoice_number} · {money(c.refund_amount)} · {dateTime(c.created_at)}</option>)}
            </select>
          </Field>
        )}

        <div className="grid grid-cols-2 gap-2">
          <Field label="Payment">
            <select className="input" value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
              <option value="cash">Cash</option><option value="card">Card</option><option value="mfs">bKash / Nagad</option>
            </select>
          </Field>
          <Field label="Order type">
            <select className="input" value={orderType} onChange={(e) => setOrderType(e.target.value as typeof orderType)}>
              <option value="offline">In store</option><option value="online">Online</option>
            </select>
          </Field>
        </div>
        {method !== 'cash' && <Field label={method === 'card' ? 'Card last 4 digits' : 'Transaction ID'}><input className="input" value={details} onChange={(e) => setDetails(e.target.value)} /></Field>}

        <div className="space-y-1 border-t pt-3 text-sm">
          <Row l="Subtotal" v={money(subtotal)} />
          {discount > 0 && <Row l="Discount" v={'− ' + money(discount)} />}
          {points > 0 && <Row l="Points" v={'− ' + money(points)} />}
          {credit > 0 && <Row l="Exchange credit" v={'− ' + money(credit)} />}
          <div className="flex justify-between text-xl font-bold"><span>Total</span><span>{money(total)}</span></div>
        </div>
        <button className="btn-primary w-full py-3" disabled={busy || !cart.length || cashierOverLimit} onClick={checkout}><Printer size={16} /> {busy ? 'Saving…' : 'Complete sale & print receipt'}</button>
        {receipt && <button className="btn-secondary w-full" onClick={() => window.print()}>Reprint last receipt ({receipt.invoice_number})</button>}
      </div>

      {receipt && <Receipt sale={receipt} />}
    </div>
  );
}

const Row = ({ l, v }: { l: string; v: string }) => <div className="flex justify-between text-gray-600"><span>{l}</span><span>{v}</span></div>;

function Receipt({ sale }: { sale: Sale }) {
  useEffect(() => { /* receipt mounts hidden; printing is triggered by the caller */ }, []);
  return (
    <PrintArea pageCss="@page { size: 80mm auto; margin: 3mm; }">
      <div style={{ width: '72mm', fontFamily: 'monospace', fontSize: '11px', color: '#000' }}>
        <div style={{ textAlign: 'center', fontWeight: 700, fontSize: '16px' }}>WAZA</div>
        <div style={{ textAlign: 'center', fontSize: '10px' }}>By Wafika · The weave of luxury</div>
        <hr />
        <div>Invoice: {sale.invoice_number}</div>
        <div>{dateTime(sale.created_at)}</div>
        {sale.customer_name && <div>Customer: {sale.customer_name} {sale.customer_phone}</div>}
        <div>Served by: {sale.cashier_name}</div>
        <hr />
        {sale.sale_items?.map((i) => (
          <div key={i.id} style={{ marginBottom: 3 }}>
            <div>{i.product_name} ({i.size})</div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>{i.quantity} × {money(i.price)}</span><span>{money(i.total)}</span></div>
          </div>
        ))}
        <hr />
        <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Subtotal</span><span>{money(sale.subtotal)}</span></div>
        {sale.discount > 0 && <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Discount</span><span>-{money(sale.discount)}</span></div>}
        {sale.points_discount > 0 && <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Points</span><span>-{money(sale.points_discount)}</span></div>}
        {sale.credit_applied > 0 && <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Exchange credit</span><span>-{money(sale.credit_applied)}</span></div>}
        <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, fontSize: '14px' }}><span>TOTAL</span><span>{money(sale.total)}</span></div>
        <div>Paid by: {sale.payment_method.toUpperCase()}</div>
        <hr />
        <div style={{ textAlign: 'center' }}>Thank you for shopping with WAZA!</div>
      </div>
    </PrintArea>
  );
}
