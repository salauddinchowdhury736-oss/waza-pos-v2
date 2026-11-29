import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { supabase } from '../lib/supabase';
import type { Product, Report, Sale } from '../lib/types';
import { dateTime, daysAgo, money, startOfToday, useLoad } from '../lib/util';
import { ErrorBox, Spinner, Stat } from './ui';

export function Dashboard({ isManager }: { isManager: boolean }) {
  const { data, loading, error } = useLoad(async () => {
    const todayStart = startOfToday().toISOString();
    const [todaySales, recent, products] = await Promise.all([
      supabase.from('sales').select('total').gte('created_at', todayStart),
      supabase.from('sales').select('*').order('created_at', { ascending: false }).limit(8),
      supabase.from('products').select('code,name,low_stock_threshold,product_variants(size,stock,is_active)').eq('is_active', true),
    ]);
    for (const r of [todaySales, recent, products]) if (r.error) throw r.error;
    let week: Report | null = null;
    if (isManager) {
      const r = await supabase.rpc('get_report', { p_prefix: '', p_from: daysAgo(13).toISOString(), p_to: new Date(Date.now() + 60000).toISOString() });
      if (r.error) throw r.error;
      week = r.data as Report;
    }
    const low: { code: string; name: string; size: string; stock: number }[] = [];
    for (const p of (products.data ?? []) as unknown as Pick<Product, 'code' | 'name' | 'low_stock_threshold' | 'product_variants'>[]) {
      for (const v of p.product_variants) if (v.is_active && v.stock <= p.low_stock_threshold) low.push({ code: p.code, name: p.name, size: v.size, stock: v.stock });
    }
    low.sort((a, b) => a.stock - b.stock);
    const todayTotal = (todaySales.data ?? []).reduce((s, r) => s + Number(r.total), 0);
    return { todayCount: todaySales.data?.length ?? 0, todayTotal, recent: (recent.data ?? []) as Sale[], low, week };
  }, [isManager]);

  if (loading) return <Spinner />;
  if (error || !data) return <ErrorBox text={error ?? 'Failed to load'} />;
  const t = data.week?.totals;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Today's sales" value={money(data.todayTotal)} sub={`${data.todayCount} invoice(s)`} />
        {t && <Stat label="Profit (14 days)" value={money(t.profit)} sub={`${t.margin_pct}% margin`} tone={t.profit >= 0 ? 'good' : 'bad'} />}
        {t && <Stat label="Revenue (14 days)" value={money(t.net_revenue)} sub={`${t.units_sold - t.units_returned} items kept`} />}
        {data.week && <Stat label="Stock value" value={money(data.week.stock.at_cost)} sub={`${data.week.stock.units} units · retail ${money(data.week.stock.at_retail)}`} />}
        <Stat label="Low stock sizes" value={String(data.low.length)} tone={data.low.length ? 'bad' : 'good'} />
      </div>

      {data.week && (
        <div className="card p-4">
          <div className="mb-2 text-sm font-semibold">Revenue and profit — last 14 days</div>
          <div className="h-56">
            <ResponsiveContainer>
              <AreaChart data={data.week.by_day.map((d) => ({ ...d, label: d.d.slice(5) }))}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
                <XAxis dataKey="label" fontSize={12} />
                <YAxis fontSize={12} width={55} />
                <Tooltip formatter={(v: number) => money(v)} />
                <Area dataKey="revenue" name="Revenue" stroke="#7e22ce" fill="#e9d5ff" />
                <Area dataKey="profit" name="Profit" stroke="#059669" fill="#d1fae5" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card overflow-hidden">
          <div className="border-b p-3 text-sm font-semibold">Needs restocking</div>
          {data.low.length === 0 ? <p className="p-4 text-sm text-gray-500">Everything is above its alert level.</p> : (
            <table className="w-full"><tbody>
              {data.low.slice(0, 10).map((l) => (
                <tr key={l.code + l.size} className="border-t">
                  <td className="td font-mono text-xs">{l.code}-{l.size.toUpperCase()}</td>
                  <td className="td">{l.name}</td>
                  <td className={`td text-right font-semibold ${l.stock === 0 ? 'text-red-600' : 'text-amber-600'}`}>{l.stock} left</td>
                </tr>
              ))}
            </tbody></table>
          )}
        </div>
        <div className="card overflow-hidden">
          <div className="border-b p-3 text-sm font-semibold">Recent sales</div>
          {data.recent.length === 0 ? <p className="p-4 text-sm text-gray-500">No sales yet. Make the first one in Billing.</p> : (
            <table className="w-full"><tbody>
              {data.recent.map((s) => (
                <tr key={s.id} className="border-t">
                  <td className="td font-medium">{s.invoice_number}</td>
                  <td className="td text-gray-600">{s.customer_name ?? 'Walk-in'}</td>
                  <td className="td text-xs text-gray-500">{dateTime(s.created_at)}</td>
                  <td className="td text-right font-semibold">{money(s.total)}</td>
                </tr>
              ))}
            </tbody></table>
          )}
        </div>
      </div>
    </div>
  );
}
