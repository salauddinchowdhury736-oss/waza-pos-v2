import { useState } from 'react';
import { RotateCcw, Search } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { ReturnRow, Sale } from '../lib/types';
import { dateTime, errMsg, money, useLoad } from '../lib/util';
import { Field, Spinner, useToast } from './ui';

export function Returns() {
  const toast = useToast();
  const [invoice, setInvoice] = useState('');
  const [sale, setSale] = useState<Sale | null>(null);
  const [done, setDone] = useState<Record<string, number>>({});
  const [qty, setQty] = useState<Record<string, number>>({});
  const [restock, setRestock] = useState<Record<string, boolean>>({});
  const [type, setType] = useState<'refund' | 'exchange'>('refund');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const recent = useLoad(async () => {
    const { data, error } = await supabase.from('returns').select('*, sales!returns_sale_id_fkey(invoice_number)').order('created_at', { ascending: false }).limit(15);
    if (error) throw error;
    return data as unknown as ReturnRow[];
  }, []);

  async function find() {
    let inv = invoice.trim().toUpperCase();
    if (/^\d+$/.test(inv)) inv = 'WAZA-' + inv.padStart(4, '0');
    const { data, error } = await supabase.from('sales').select('*, sale_items(*)').eq('invoice_number', inv).maybeSingle();
    if (error) return toast(errMsg(error), 'err');
    if (!data) { setSale(null); return toast(`Invoice ${inv} not found`, 'err'); }
    const s = data as unknown as Sale;
    const ids = (s.sale_items ?? []).map((i) => i.id);
    const { data: ri } = await supabase.from('return_items').select('sale_item_id, quantity').in('sale_item_id', ids);
    const d: Record<string, number> = {};
    for (const r of ri ?? []) d[r.sale_item_id as string] = (d[r.sale_item_id as string] ?? 0) + (r.quantity as number);
    setDone(d); setSale(s); setQty({}); setRestock({}); setReason('');
  }

  const ratio = sale && sale.subtotal > 0 ? sale.total / sale.subtotal : 0;
  const lines = (sale?.sale_items ?? []).filter((i) => (qty[i.id] ?? 0) > 0);
  const amount = lines.reduce((s, i) => s + Math.round(i.price * (qty[i.id] ?? 0) * ratio * 100) / 100, 0);

  async function submit() {
    if (!sale || !lines.length) return toast('Choose at least one item to return', 'err');
    setBusy(true);
    const { error } = await supabase.rpc('process_return', {
      p_sale_id: sale.id, p_type: type, p_reason: reason,
      p_items: lines.map((i) => ({ sale_item_id: i.id, quantity: qty[i.id], restock: restock[i.id] ?? true })),
    });
    setBusy(false);
    if (error) return toast(errMsg(error), 'err');
    toast(type === 'refund' ? `Refund of ${money(amount)} recorded. Hand the cash back to the customer.` : `Exchange credit of ${money(amount)} created. Apply it in Billing.`);
    setSale(null); setInvoice('');
    void recent.reload();
  }

  return (
    <div className="space-y-4">
      <div className="card space-y-3 p-4">
        <div className="font-semibold">Return or exchange</div>
        <div className="flex gap-2">
          <input className="input max-w-xs" placeholder="Invoice number, e.g. WAZA-0012 or just 12" value={invoice} onChange={(e) => setInvoice(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && find()} />
          <button className="btn-primary" onClick={find}><Search size={15} /> Find sale</button>
        </div>

        {sale && (
          <div className="space-y-3">
            <div className="rounded-lg bg-gray-50 p-3 text-sm">
              <b>{sale.invoice_number}</b> · {dateTime(sale.created_at)} · {sale.customer_name ?? 'Walk-in'} {sale.customer_phone} · total {money(sale.total)}
              {sale.discount + sale.points_discount + sale.credit_applied > 0 && <span className="text-gray-500"> (discounts are shared out proportionally in refunds)</span>}
            </div>
            <table className="w-full">
              <thead><tr><th className="th">Item</th><th className="th text-right">Sold</th><th className="th text-right">Already returned</th><th className="th text-right">Return qty</th><th className="th">Back to stock?</th></tr></thead>
              <tbody>
                {sale.sale_items?.map((i) => {
                  const left = i.quantity - (done[i.id] ?? 0);
                  return (
                    <tr key={i.id} className="border-t">
                      <td className="td">{i.product_name} · {i.size} <span className="font-mono text-xs text-gray-500">{i.barcode}</span></td>
                      <td className="td text-right">{i.quantity}</td>
                      <td className="td text-right">{done[i.id] ?? 0}</td>
                      <td className="td text-right"><input className="input w-20 text-right" type="number" min="0" max={left} disabled={left === 0} value={qty[i.id] ?? ''} onChange={(e) => setQty({ ...qty, [i.id]: Math.min(left, Math.max(0, Math.floor(Number(e.target.value) || 0))) })} /></td>
                      <td className="td"><label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={restock[i.id] ?? true} onChange={(e) => setRestock({ ...restock, [i.id]: e.target.checked })} /> resellable</label></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="What does the customer want?">
                <select className="input" value={type} onChange={(e) => setType(e.target.value as typeof type)}>
                  <option value="refund">Refund (money back)</option><option value="exchange">Exchange (credit for a new sale)</option>
                </select>
              </Field>
              <div className="sm:col-span-2"><Field label="Reason"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="wrong size, defect, changed mind…" /></Field></div>
            </div>
            <div className="flex items-center justify-between">
              <div className="text-lg font-semibold">{type === 'refund' ? 'Refund' : 'Credit'}: {money(amount)}</div>
              <button className="btn-primary" disabled={busy || !lines.length} onClick={submit}><RotateCcw size={15} /> {busy ? 'Saving…' : 'Confirm'}</button>
            </div>
          </div>
        )}
      </div>

      <div className="card overflow-hidden">
        <div className="border-b p-3 text-sm font-semibold">Recent returns</div>
        {recent.loading ? <Spinner /> : (
          <table className="w-full"><thead><tr><th className="th">Invoice</th><th className="th">Type</th><th className="th">Reason</th><th className="th">By</th><th className="th">When</th><th className="th text-right">Amount</th></tr></thead>
            <tbody>
              {(recent.data ?? []).length === 0 && <tr><td className="td text-gray-500" colSpan={6}>No returns yet.</td></tr>}
              {(recent.data ?? []).map((r) => (
                <tr key={r.id} className="border-t">
                  <td className="td font-medium">{r.sales?.invoice_number}</td>
                  <td className="td capitalize">{r.type}{r.type === 'exchange' && <span className="ml-1 text-xs text-gray-500">({r.credit_used ? 'credit used' : 'credit open'})</span>}</td>
                  <td className="td text-gray-600">{r.reason}</td><td className="td">{r.created_by_name}</td>
                  <td className="td text-xs text-gray-500">{dateTime(r.created_at)}</td><td className="td text-right">{money(r.refund_amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
