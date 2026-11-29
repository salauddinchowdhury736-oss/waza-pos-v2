import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { supabase } from '../lib/supabase';
import type { Report } from '../lib/types';
import { daysAgo, downloadCsv, money, startOfToday, useLoad } from '../lib/util';
import { ErrorBox, Spinner, Stat } from './ui';

type Range = 'today' | '7' | '30' | 'month' | 'all' | 'custom';

export function Reports() {
  const [prefixInput, setPrefixInput] = useState('');
  const [range, setRange] = useState<Range>('30');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  // letters only (e.g. "RN") means that exact collection; anything else is a plain "starts with"
  const filter = /^[A-Za-z]+$/.test(prefixInput.trim()) ? prefixInput.trim().toUpperCase() + '-' : prefixInput.trim().toUpperCase();

  const [pFrom, pTo] = useMemo((): [Date, Date] => {
    const end = new Date(Date.now() + 60_000);
    if (range === 'today') return [startOfToday(), end];
    if (range === '7') return [daysAgo(6), end];
    if (range === '30') return [daysAgo(29), end];
    if (range === 'month') { const d = startOfToday(); d.setDate(1); return [d, end]; }
    if (range === 'custom' && from) {
      const e = to ? new Date(to + 'T00:00:00') : startOfToday();
      e.setDate(e.getDate() + 1);
      return [new Date(from + 'T00:00:00'), e];
    }
    return [new Date('2020-01-01'), end];
  }, [range, from, to]);

  const prefixes = useLoad(async () => {
    const { data } = await supabase.from('products').select('prefix');
    return [...new Set((data ?? []).map((r) => r.prefix as string))].sort();
  }, []);

  const { data: r, loading, error } = useLoad(async () => {
    const res = await supabase.rpc('get_report', { p_prefix: filter, p_from: pFrom.toISOString(), p_to: pTo.toISOString() });
    if (res.error) throw res.error;
    return res.data as Report;
  }, [filter, pFrom, pTo]);

  function exportCsv() {
    if (!r) return;
    downloadCsv(`waza-report-${filter || 'all'}.csv`, [
      ['Code', 'Name', 'Units sold', 'Returned', 'Revenue', 'Profit', 'Stock left'],
      ...r.products.map((p) => [p.code, p.name, p.units, p.returned, p.revenue, p.profit, p.stock_left]),
    ]);
  }

  const t = r?.totals;
  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-end gap-3 p-4">
        <div>
          <div className="mb-1 text-xs font-medium text-gray-600">Collection / code prefix</div>
          <input className="input w-56 font-mono uppercase" list="prefixes" placeholder="All products — or type RN" value={prefixInput} onChange={(e) => setPrefixInput(e.target.value)} />
          <datalist id="prefixes">{(prefixes.data ?? []).map((p) => <option key={p} value={p} />)}</datalist>
        </div>
        <div>
          <div className="mb-1 text-xs font-medium text-gray-600">Period</div>
          <select className="input" value={range} onChange={(e) => setRange(e.target.value as Range)}>
            <option value="today">Today</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option>
            <option value="month">This month</option><option value="all">All time</option><option value="custom">Custom…</option>
          </select>
        </div>
        {range === 'custom' && (
          <>
            <div><div className="mb-1 text-xs font-medium text-gray-600">From</div><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
            <div><div className="mb-1 text-xs font-medium text-gray-600">To</div><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          </>
        )}
        <button className="btn-secondary ml-auto" onClick={exportCsv} disabled={!r}><Download size={15} /> Export CSV</button>
      </div>

      {loading ? <Spinner /> : error || !r || !t ? <ErrorBox text={error ?? 'No data'} /> : (
        <>
          <div className="text-sm text-gray-600">Showing <b>{filter ? `collection ${filter.replace(/-$/, '')}` : 'all products'}</b></div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Net revenue" value={money(t.net_revenue)} sub={t.refunds ? `after ${money(t.refunds)} refunds` : undefined} />
            <Stat label="Profit" value={money(t.profit)} sub={`${t.margin_pct}% margin`} tone={t.profit >= 0 ? 'good' : 'bad'} />
            <Stat label="Units sold" value={String(t.units_sold)} sub={`${t.units_returned} returned · ${t.orders} orders`} />
            <Stat label="Stock left" value={`${r.stock.units} pcs`} sub={`cost ${money(r.stock.at_cost)} · retail ${money(r.stock.at_retail)}`} />
          </div>

          {!filter && r.by_prefix.length > 0 && (
            <div className="card overflow-x-auto">
              <div className="border-b p-3 text-sm font-semibold">By collection <span className="font-normal text-gray-500">(click one to drill in)</span></div>
              <table className="w-full"><thead><tr><th className="th">Prefix</th><th className="th text-right">Units</th><th className="th text-right">Revenue</th><th className="th text-right">Profit</th><th className="th text-right">Returned</th><th className="th text-right">Stock left</th></tr></thead>
                <tbody>
                  {r.by_prefix.map((x) => (
                    <tr key={x.prefix} className="cursor-pointer border-t hover:bg-purple-50" onClick={() => setPrefixInput(x.prefix)}>
                      <td className="td font-mono font-semibold">{x.prefix}</td><td className="td text-right">{x.units}</td><td className="td text-right">{money(x.revenue)}</td>
                      <td className="td text-right">{money(x.profit)}</td><td className="td text-right">{x.returned}</td><td className="td text-right">{x.stock_left}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {r.by_day.length > 0 && (
            <div className="card p-4">
              <div className="mb-2 text-sm font-semibold">Daily revenue and profit</div>
              <div className="h-60">
                <ResponsiveContainer>
                  <BarChart data={r.by_day.map((d) => ({ ...d, label: d.d.slice(5) }))}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#eee" /><XAxis dataKey="label" fontSize={12} /><YAxis fontSize={12} width={55} />
                    <Tooltip formatter={(v: number) => money(v)} /><Legend />
                    <Bar dataKey="revenue" name="Revenue" fill="#7e22ce" /><Bar dataKey="profit" name="Profit" fill="#059669" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
            <div className="card overflow-x-auto">
              <div className="border-b p-3 text-sm font-semibold">Products</div>
              <table className="w-full min-w-[520px]"><thead><tr><th className="th">Code</th><th className="th">Name</th><th className="th text-right">Sold</th><th className="th text-right">Revenue</th><th className="th text-right">Profit</th><th className="th text-right">Stock</th></tr></thead>
                <tbody>
                  {r.products.length === 0 && <tr><td className="td text-gray-500" colSpan={6}>No sales in this period.</td></tr>}
                  {r.products.map((p) => (
                    <tr key={p.code} className="border-t"><td className="td font-mono text-xs">{p.code}</td><td className="td">{p.name}</td>
                      <td className="td text-right">{p.units}{p.returned > 0 && <span className="text-xs text-red-500"> (−{p.returned})</span>}</td>
                      <td className="td text-right">{money(p.revenue)}</td><td className="td text-right">{money(p.profit)}</td><td className="td text-right">{p.stock_left}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="card overflow-hidden">
              <div className="border-b p-3 text-sm font-semibold">Best sizes</div>
              <table className="w-full"><tbody>
                {r.by_size.length === 0 && <tr><td className="td text-gray-500">No sales yet.</td></tr>}
                {r.by_size.map((s) => <tr key={s.size} className="border-t"><td className="td font-medium">{s.size}</td><td className="td text-right">{s.units} pcs</td><td className="td text-right">{money(s.revenue)}</td></tr>)}
              </tbody></table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
