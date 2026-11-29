import { useEffect, useMemo, useState } from 'react';
import { Printer, Trash2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { Product } from '../lib/types';
import { money, useLoad } from '../lib/util';
import { Barcode, ErrorBox, Field, PrintArea, Spinner } from './ui';

type Paper = { label: string; w: number; h: number; sheet?: { cols: number; rows: number; marginX: number; marginY: number } };
const PAPERS: Record<string, Paper> = {
  '50x30': { label: '50 × 30 mm roll (most thermal printers)', w: 50, h: 30 },
  '40x25': { label: '40 × 25 mm roll', w: 40, h: 25 },
  '58x40': { label: '58 × 40 mm roll', w: 58, h: 40 },
  a4: { label: 'A4 sticker sheet, 3 × 8 (70 × 37 mm)', w: 70, h: 37, sheet: { cols: 3, rows: 8, marginX: 0, marginY: 10 } },
};

interface Item { variantId: string; code: string; name: string; size: string; barcode: string; price: number; stock: number; copies: number }

function LabelView({ it, paper }: { it: Item; paper: Paper }) {
  const modules = 11 * it.barcode.length + 35;
  const px = (paper.w - 5) * 3.78;
  const width = Math.max(0.9, Math.min(2, px / modules));
  const compact = paper.h < 30;
  return (
    <div style={{ width: `${paper.w}mm`, height: `${paper.h}mm`, padding: '1.5mm 2mm', boxSizing: 'border-box', overflow: 'hidden', fontFamily: 'Arial, sans-serif', color: '#000', background: '#fff', breakInside: 'avoid' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', lineHeight: 1.1 }}>
        <span style={{ fontSize: compact ? '6.5pt' : '8pt', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '62%' }}>{it.name}</span>
        <span style={{ fontSize: compact ? '8pt' : '10pt', fontWeight: 800 }}>{money(it.price)}</span>
      </div>
      <div style={{ fontSize: compact ? '6.5pt' : '8pt', margin: '0.5mm 0 1mm' }}>Size: <b>{it.size}</b> · WAZA</div>
      <Barcode value={it.barcode} height={compact ? 22 : paper.h >= 37 ? 40 : 30} width={width} fontSize={compact ? 9 : 11} />
    </div>
  );
}

export function Labels({ seed }: { seed: string[] }) {
  const { data: products, loading, error } = useLoad(async () => {
    const { data, error } = await supabase.from('products').select('*, product_variants(*)').eq('is_active', true).order('code');
    if (error) throw error;
    return data as unknown as Product[];
  }, []);
  const [paperKey, setPaperKey] = useState('50x30');
  const [q, setQ] = useState('');
  const [queue, setQueue] = useState<Item[]>([]);
  const paper = PAPERS[paperKey];

  const toItems = (p: Product, copiesFromStock: boolean): Item[] =>
    p.product_variants.filter((v) => v.is_active).map((v) => ({
      variantId: v.id, code: p.code, name: p.name, size: v.size, barcode: v.barcode, price: p.selling_price, stock: v.stock,
      copies: copiesFromStock ? Math.max(1, v.stock) : 1,
    }));

  const addProducts = (ps: Product[], fromStock = true) =>
    setQueue((cur) => {
      const have = new Set(cur.map((i) => i.variantId));
      return [...cur, ...ps.flatMap((p) => toItems(p, fromStock)).filter((i) => !have.has(i.variantId))];
    });

  // preselect products sent from Inventory
  useEffect(() => {
    if (products && seed.length) addProducts(products.filter((p) => seed.includes(p.code)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, seed]);

  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s || !products) return [];
    return products.filter((p) => p.code.toLowerCase().includes(s) || p.name.toLowerCase().includes(s)).slice(0, 8);
  }, [q, products]);
  const prefixes = useMemo(() => [...new Set((products ?? []).map((p) => p.prefix))], [products]);
  const total = queue.reduce((s, i) => s + i.copies, 0);
  const expanded = queue.flatMap((i) => Array.from({ length: i.copies }, () => i));

  const pageCss = paper.sheet
    ? `@page { size: A4; margin: ${paper.sheet.marginY}mm ${paper.sheet.marginX}mm; }`
    : `@page { size: ${paper.w}mm ${paper.h}mm; margin: 0; }`;

  if (loading) return <Spinner />;
  if (error) return <ErrorBox text={error} />;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        <div className="card space-y-3 p-4">
          <div className="font-semibold">1. Choose what to print</div>
          <input className="input" placeholder="Search by code or name (e.g. RN-0923)" value={q} onChange={(e) => setQ(e.target.value)} />
          {matches.map((p) => (
            <button key={p.id} className="flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm hover:bg-purple-50" onClick={() => { addProducts([p]); setQ(''); }}>
              <span><b className="font-mono">{p.code}</b> {p.name}</span><span className="text-purple-700">+ add</span>
            </button>
          ))}
          <div>
            <div className="mb-1 text-xs font-medium text-gray-600">Or add a whole collection</div>
            <div className="flex flex-wrap gap-1">
              {prefixes.map((pf) => (
                <button key={pf} className="btn-secondary px-2 py-1" onClick={() => addProducts((products ?? []).filter((p) => p.prefix === pf))}>All {pf}</button>
              ))}
            </div>
          </div>
          <Field label="Label paper">
            <select className="input" value={paperKey} onChange={(e) => setPaperKey(e.target.value)}>
              {Object.entries(PAPERS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </Field>
          <p className="text-xs text-gray-500">In the print dialog choose your label printer, set margins to “None” and scale to 100%. Print one test label first and scan it with your scanner.</p>
        </div>

        <div className="card p-4">
          <div className="mb-2 flex items-center justify-between">
            <div className="font-semibold">2. Labels to print ({total})</div>
            <div className="flex gap-2">
              <button className="btn-secondary" onClick={() => setQueue([])} disabled={!queue.length}><Trash2 size={15} /> Clear</button>
              <button className="btn-primary" onClick={() => window.print()} disabled={!total}><Printer size={15} /> Print {total} label(s)</button>
            </div>
          </div>
          {queue.length === 0 ? <p className="py-6 text-center text-sm text-gray-500">Nothing selected yet.</p> : (
            <div className="max-h-80 overflow-y-auto">
              <table className="w-full">
                <thead><tr><th className="th">Barcode</th><th className="th">Product</th><th className="th text-right">In stock</th><th className="th text-right">Copies</th><th className="th" /></tr></thead>
                <tbody>
                  {queue.map((i) => (
                    <tr key={i.variantId} className="border-t">
                      <td className="td font-mono text-xs">{i.barcode}</td>
                      <td className="td">{i.name} · {i.size}</td>
                      <td className="td text-right text-gray-500">{i.stock}</td>
                      <td className="td text-right">
                        <input className="input w-20 text-right" type="number" min="1" value={i.copies}
                          onChange={(e) => setQueue(queue.map((x) => (x.variantId === i.variantId ? { ...x, copies: Math.max(1, Math.floor(Number(e.target.value) || 1)) } : x)))} />
                      </td>
                      <td className="td"><button className="text-red-600" onClick={() => setQueue(queue.filter((x) => x.variantId !== i.variantId))}>✕</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {queue.length > 0 && (
            <div className="mt-2 flex gap-2 text-xs">
              <button className="text-purple-700 hover:underline" onClick={() => setQueue(queue.map((i) => ({ ...i, copies: Math.max(1, i.stock) })))}>Set copies = stock</button>
              <button className="text-purple-700 hover:underline" onClick={() => setQueue(queue.map((i) => ({ ...i, copies: 1 })))}>Set all to 1</button>
            </div>
          )}
        </div>
      </div>

      {queue.length > 0 && (
        <div className="card p-4">
          <div className="mb-2 text-sm font-semibold">Preview (actual size)</div>
          <div className="flex flex-wrap gap-3">
            {queue.slice(0, 6).map((i) => <div key={i.variantId} className="border border-dashed border-gray-400"><LabelView it={i} paper={paper} /></div>)}
          </div>
        </div>
      )}

      <PrintArea pageCss={pageCss}>
        {paper.sheet ? (
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${paper.sheet.cols}, ${paper.w}mm)`, gridAutoRows: `${paper.h}mm` }}>
            {expanded.map((i, n) => <LabelView key={n} it={i} paper={paper} />)}
          </div>
        ) : (
          expanded.map((i, n) => <div key={n} style={{ pageBreakAfter: 'always', breakAfter: 'page' }}><LabelView it={i} paper={paper} /></div>)
        )}
      </PrintArea>
    </div>
  );
}
