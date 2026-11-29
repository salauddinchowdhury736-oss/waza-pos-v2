import { useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { Customer, Sale } from '../lib/types';
import { dateTime, errMsg, money, useLoad } from '../lib/util';
import { ErrorBox, Field, Modal, Spinner, Stat, useToast } from './ui';

export function Customers({ isManager }: { isManager: boolean }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Customer | null>(null);
  const [history, setHistory] = useState<Sale[]>([]);
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');

  const { data, loading, error, reload } = useLoad(async () => {
    const { data, error } = await supabase.from('customers').select('*').order('total_spent', { ascending: false });
    if (error) throw error;
    return data as Customer[];
  }, []);

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data ?? []).filter((c) => !s || c.name.toLowerCase().includes(s) || (c.phone ?? '').includes(s));
  }, [data, q]);
  const repeat = (data ?? []).filter((c) => c.visit_count > 1).length;

  async function show(c: Customer) {
    setOpen(c); setName(c.name); setNotes(c.notes ?? ''); setHistory([]);
    const { data: s } = await supabase.from('sales').select('*, sale_items(*)').eq('customer_id', c.id).order('created_at', { ascending: false }).limit(30);
    setHistory((s ?? []) as unknown as Sale[]);
  }
  async function save() {
    if (!open) return;
    const { error } = await supabase.from('customers').update({ name: name.trim() || open.name, notes: notes.trim() || null }).eq('id', open.id);
    if (error) return toast(errMsg(error), 'err');
    toast('Saved'); setOpen(null); void reload();
  }

  if (loading) return <Spinner />;
  if (error) return <ErrorBox text={error} />;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Customers" value={String(data?.length ?? 0)} />
        <Stat label="Repeat customers" value={String(repeat)} sub={data?.length ? `${Math.round((repeat / data.length) * 100)}% came back` : undefined} />
        <Stat label="Points outstanding" value={String((data ?? []).reduce((s, c) => s + c.points, 0))} sub="1 point earned per ৳100, worth ৳1" />
      </div>
      <input className="input max-w-sm" placeholder="Search name or phone" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[560px]">
          <thead className="border-b bg-gray-50"><tr><th className="th">Customer</th><th className="th">Phone</th><th className="th text-right">Visits</th><th className="th text-right">Spent</th><th className="th text-right">Points</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td className="td text-gray-500" colSpan={5}>No customers yet. Add a phone number during billing to start building history.</td></tr>}
            {rows.map((c) => (
              <tr key={c.id} className="cursor-pointer border-t hover:bg-purple-50" onClick={() => show(c)}>
                <td className="td font-medium">{c.name}</td><td className="td">{c.phone}</td>
                <td className="td text-right">{c.visit_count}</td><td className="td text-right">{money(c.total_spent)}</td><td className="td text-right">{c.points}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {open && (
        <Modal title={open.name} onClose={() => setOpen(null)} wide>
          <div className="mb-3 text-sm text-gray-600">{open.phone} · {open.visit_count} visits · spent {money(open.total_spent)} · {open.points} points · since {dateTime(open.created_at)}</div>
          {isManager && (
            <div className="mb-4 grid gap-3 sm:grid-cols-2">
              <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
              <Field label="Notes (size, taste, birthday…)"><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
              <div className="sm:col-span-2 flex justify-end"><button className="btn-primary" onClick={save}>Save</button></div>
            </div>
          )}
          <div className="max-h-72 overflow-y-auto rounded-lg border">
            {history.length === 0 ? <p className="p-4 text-sm text-gray-500">No purchases found.</p> : history.map((s) => (
              <div key={s.id} className="border-t p-3 text-sm first:border-t-0">
                <div className="flex justify-between"><b>{s.invoice_number}</b><span>{money(s.total)}</span></div>
                <div className="text-xs text-gray-500">{dateTime(s.created_at)} · {s.sale_items?.map((i) => `${i.product_name} (${i.size}) ×${i.quantity}`).join(', ')}</div>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}
