import { useMemo, useState } from 'react';
import { Archive, Edit3, PackagePlus, Plus, Printer, ScanLine } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { Product, Variant } from '../lib/types';
import { beep, compressImage, errMsg, money, useLoad } from '../lib/util';
import { ErrorBox, Field, Modal, ScanInput, Spinner, useToast } from './ui';

const CATEGORIES = ['dress', 'punjabi', 'saree', 'three-piece', 'kurti', 'other'];
const SIZE_PRESETS = ['S', 'M', 'L', 'XL', 'XXL', 'Free'];

export function Inventory({ isManager, onPrintLabels }: { isManager: boolean; onPrintLabels: (codes: string[]) => void }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [prefix, setPrefix] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<Product | 'new' | null>(null);
  const [receiving, setReceiving] = useState(false);
  const [adjust, setAdjust] = useState<{ p: Product; v: Variant } | null>(null);

  const { data, loading, error, reload } = useLoad(async () => {
    const sel = isManager ? '*, product_variants(*), product_costs(cost_price)' : '*, product_variants(*)';
    const { data, error } = await supabase.from('products').select(sel).order('created_at', { ascending: false });
    if (error) throw error;
    return (data as unknown as Product[]).map((p) => ({ ...p, product_costs: p.product_costs ?? null }));
  }, [isManager]);

  const prefixes = useMemo(() => [...new Set((data ?? []).map((p) => p.prefix))].sort(), [data]);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data ?? []).filter(
      (p) =>
        (showArchived || p.is_active) &&
        (!prefix || p.prefix === prefix) &&
        (!s || p.code.toLowerCase().includes(s) || p.name.toLowerCase().includes(s) || (p.color ?? '').toLowerCase().includes(s) ||
          p.product_variants.some((v) => v.barcode.toLowerCase().includes(s))),
    );
  }, [data, q, prefix, showArchived]);

  async function toggleArchive(p: Product) {
    const { error } = await supabase.from('products').update({ is_active: !p.is_active }).eq('id', p.id);
    if (error) toast(errMsg(error), 'err');
    else {
      toast(p.is_active ? 'Archived (hidden from billing)' : 'Restored');
      void reload();
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <input className="input max-w-xs" placeholder="Search code, name, color, barcode…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="flex flex-wrap gap-1">
          <button className={prefix === '' ? 'btn-primary' : 'btn-secondary'} onClick={() => setPrefix('')}>All</button>
          {prefixes.map((p) => (
            <button key={p} className={prefix === p ? 'btn-primary' : 'btn-secondary'} onClick={() => setPrefix(p)}>{p}</button>
          ))}
        </div>
        <label className="ml-1 flex items-center gap-1 text-sm text-gray-600">
          <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Archived
        </label>
        {isManager && (
          <div className="ml-auto flex gap-2">
            <button className="btn-secondary" onClick={() => setReceiving(true)}><ScanLine size={16} /> Receive stock (scan)</button>
            <button className="btn-primary" onClick={() => setEditing('new')}><Plus size={16} /> Add product</button>
          </div>
        )}
      </div>

      {loading ? <Spinner /> : error ? <ErrorBox text={error} /> : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[720px]">
            <thead className="border-b bg-gray-50"><tr>
              <th className="th">Code</th><th className="th">Product</th><th className="th">Sizes / stock</th>
              <th className="th text-right">Price</th>{isManager && <th className="th text-right">Cost</th>}<th className="th" />
            </tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td className="td text-gray-500" colSpan={6}>No products found.</td></tr>}
              {rows.map((p) => (
                <tr key={p.id} className={`border-t ${p.is_active ? '' : 'opacity-50'}`}>
                  <td className="td font-mono font-semibold">{p.code}</td>
                  <td className="td">
                    <div className="flex items-center gap-3">
                      {p.image ? <img src={p.image} alt="" className="h-11 w-11 rounded object-cover" /> : <div className="h-11 w-11 rounded bg-gray-100" />}
                      <div>
                        <div className="font-medium">{p.name}</div>
                        <div className="text-xs text-gray-500">{[p.category, p.color, p.source].filter(Boolean).join(' · ')}</div>
                      </div>
                    </div>
                  </td>
                  <td className="td">
                    <div className="flex flex-wrap gap-1">
                      {p.product_variants.map((v) => (
                        <button key={v.id} disabled={!isManager} onClick={() => setAdjust({ p, v })} title={v.barcode}
                          className={`rounded-md border px-2 py-0.5 text-xs ${v.stock <= p.low_stock_threshold ? 'border-red-300 bg-red-50 text-red-700' : 'border-gray-200 bg-gray-50'}`}>
                          {v.size}: <b>{v.stock}</b>
                        </button>
                      ))}
                    </div>
                  </td>
                  <td className="td text-right">{money(p.selling_price)}</td>
                  {isManager && <td className="td text-right text-gray-600">{p.product_costs ? money(p.product_costs.cost_price) : '—'}</td>}
                  <td className="td">
                    {isManager && (
                      <div className="flex justify-end gap-1">
                        <button className="btn-secondary px-2" title="Print labels" onClick={() => onPrintLabels([p.code])}><Printer size={15} /></button>
                        <button className="btn-secondary px-2" title="Edit" onClick={() => setEditing(p)}><Edit3 size={15} /></button>
                        <button className="btn-secondary px-2" title={p.is_active ? 'Archive' : 'Restore'} onClick={() => toggleArchive(p)}><Archive size={15} /></button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && <ProductForm product={editing === 'new' ? null : editing} defaultPrefix={prefix || prefixes[0] || ''}
        onClose={() => setEditing(null)} onSaved={(codes) => { setEditing(null); void reload(); if (codes) onPrintLabels(codes); }} />}
      {receiving && <ReceiveStock onClose={() => { setReceiving(false); void reload(); }} />}
      {adjust && <AdjustStock p={adjust.p} v={adjust.v} onClose={() => setAdjust(null)} onDone={() => { setAdjust(null); void reload(); }} />}
    </div>
  );
}

// ---------- add / edit product ----------
function ProductForm({ product, defaultPrefix, onClose, onSaved }: {
  product: Product | null; defaultPrefix: string; onClose: () => void; onSaved: (printCodes?: string[]) => void;
}) {
  const toast = useToast();
  const editing = !!product;
  const [prefix, setPrefix] = useState(defaultPrefix || 'RN');
  const [code, setCode] = useState(product?.code ?? '');
  const [name, setName] = useState(product?.name ?? '');
  const [category, setCategory] = useState(product?.category ?? 'dress');
  const [source, setSource] = useState(product?.source ?? '');
  const [color, setColor] = useState(product?.color ?? '');
  const [price, setPrice] = useState(String(product?.selling_price ?? ''));
  const [cost, setCost] = useState(String(product?.product_costs?.cost_price ?? ''));
  const [threshold, setThreshold] = useState(String(product?.low_stock_threshold ?? 3));
  const [image, setImage] = useState(product?.image ?? '');
  const [sizes, setSizes] = useState<{ size: string; stock: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const existingSizes = new Set((product?.product_variants ?? []).map((v) => v.size.toUpperCase()));

  async function generate() {
    const { data, error } = await supabase.rpc('next_product_code', { p_prefix: prefix });
    if (error) toast(errMsg(error), 'err');
    else setCode(data as string);
  }

  async function upload(file: File) {
    try {
      const blob = await compressImage(file);
      const path = `${(code || 'img').replace(/[^A-Z0-9-]/gi, '')}-${Date.now()}.jpg`;
      const { error } = await supabase.storage.from('product-images').upload(path, blob, { contentType: 'image/jpeg' });
      if (error) throw error;
      setImage(supabase.storage.from('product-images').getPublicUrl(path).data.publicUrl);
    } catch (e) {
      toast('Image upload failed: ' + errMsg(e), 'err');
    }
  }

  const addSize = (s: string) => {
    if (existingSizes.has(s.toUpperCase()) || sizes.some((x) => x.size.toUpperCase() === s.toUpperCase())) return;
    setSizes([...sizes, { size: s, stock: '0' }]);
  };

  async function save() {
    const sell = Number(price), cst = Number(cost);
    if (!name.trim()) return toast('Enter a product name', 'err');
    if (!(sell >= 0) || price === '') return toast('Enter a selling price', 'err');
    if (!(cst >= 0) || cost === '') return toast('Enter the cost price (needed for profit reports)', 'err');
    if (!editing && !/^[A-Z]{1,6}-[0-9]{1,6}$/.test(code)) return toast('Code must look like RN-0923', 'err');
    if (!editing && sizes.length === 0) return toast('Add at least one size', 'err');
    setBusy(true);
    try {
      let id = product?.id;
      const fields = {
        name: name.trim(), category, source: source.trim() || null, color: color.trim() || null,
        selling_price: sell, low_stock_threshold: Number(threshold) || 0, image: image || null,
      };
      if (editing) {
        const { error } = await supabase.from('products').update(fields).eq('id', id!);
        if (error) throw error;
      } else {
        const { data, error } = await supabase.from('products').insert({ code, ...fields }).select('id').single();
        if (error) throw error;
        id = data.id as string;
      }
      try {
        const { error: ce } = await supabase.from('product_costs').upsert({ product_id: id, cost_price: cst });
        if (ce) throw ce;
        if (sizes.length) {
          const { error: ve } = await supabase.from('product_variants').insert(
            sizes.map((s) => ({ product_id: id, size: s.size.trim(), stock: Math.max(0, Math.floor(Number(s.stock) || 0)) })),
          );
          if (ve) throw ve;
        }
      } catch (inner) {
        if (!editing) await supabase.from('products').update({ is_active: false }).eq('id', id!);
        throw inner;
      }
      toast(editing ? 'Product updated' : `Product ${code} created`);
      onSaved(!editing ? [code] : undefined);
    } catch (e) {
      toast(errMsg(e), 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={editing ? `Edit ${product!.code}` : 'Add product'} onClose={onClose} wide>
      <div className="grid gap-3 sm:grid-cols-2">
        {!editing ? (
          <div className="sm:col-span-2">
            <Field label="Product code" hint="Letters = collection prefix (e.g. RN), digits = style number. Reports can be filtered by the prefix.">
              <div className="flex gap-2">
                <input className="input w-24 font-mono uppercase" maxLength={6} value={prefix} onChange={(e) => setPrefix(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} placeholder="RN" />
                <button type="button" className="btn-secondary whitespace-nowrap" onClick={generate}>Auto-number</button>
                <input className="input font-mono uppercase" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="RN-0923 (or type your own)" />
              </div>
            </Field>
          </div>
        ) : <div className="sm:col-span-2 text-sm text-gray-600">Code <b className="font-mono">{product!.code}</b> cannot be changed because it is printed on stickers.</div>}
        <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Category">
          <select className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
            {[...new Set([category, ...CATEGORIES])].map((c) => <option key={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="Color"><input className="input" value={color} onChange={(e) => setColor(e.target.value)} /></Field>
        <Field label="Source (Pakistan, Inhouse…)"><input className="input" value={source} onChange={(e) => setSource(e.target.value)} /></Field>
        <Field label="Selling price (৳)"><input className="input" type="number" min="0" value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
        <Field label="Cost price (৳)"><input className="input" type="number" min="0" value={cost} onChange={(e) => setCost(e.target.value)} /></Field>
        <Field label="Low-stock alert at"><input className="input" type="number" min="0" value={threshold} onChange={(e) => setThreshold(e.target.value)} /></Field>
        <Field label="Photo">
          <div className="flex items-center gap-3">
            {image && <img src={image} alt="" className="h-11 w-11 rounded object-cover" />}
            <input type="file" accept="image/*" className="text-sm" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
          </div>
        </Field>
      </div>

      <div className="mt-4 rounded-lg border p-3">
        <div className="mb-2 text-sm font-medium">{editing ? 'Add another size' : 'Sizes and opening stock'} <span className="font-normal text-gray-500">— each size gets its own barcode</span></div>
        <div className="mb-2 flex flex-wrap gap-1">
          {SIZE_PRESETS.map((s) => (
            <button key={s} type="button" className="btn-secondary px-2 py-1" disabled={existingSizes.has(s.toUpperCase()) || sizes.some((x) => x.size === s)} onClick={() => addSize(s)}>+ {s}</button>
          ))}
        </div>
        {editing && <div className="mb-2 text-xs text-gray-500">Existing: {product!.product_variants.map((v) => `${v.size} (${v.stock})`).join(', ')}. Change quantities by scanning stock in, or click a size chip in the table.</div>}
        {sizes.map((s, i) => (
          <div key={i} className="mb-1 flex items-center gap-2">
            <input className="input w-28" value={s.size} onChange={(e) => setSizes(sizes.map((x, j) => (j === i ? { ...x, size: e.target.value } : x)))} />
            <input className="input w-28" type="number" min="0" value={s.stock} onChange={(e) => setSizes(sizes.map((x, j) => (j === i ? { ...x, stock: e.target.value } : x)))} />
            <span className="text-xs text-gray-500">pcs</span>
            <button className="text-sm text-red-600" onClick={() => setSizes(sizes.filter((_, j) => j !== i))}>remove</button>
          </div>
        ))}
        <button type="button" className="mt-1 text-sm text-purple-700 hover:underline" onClick={() => setSizes([...sizes, { size: '', stock: '0' }])}>+ custom size</button>
      </div>

      <div className="mt-4 flex justify-end gap-2">
        <button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={busy} onClick={save}><PackagePlus size={16} /> {busy ? 'Saving…' : editing ? 'Save changes' : 'Create and print labels'}</button>
      </div>
    </Modal>
  );
}

// ---------- scan stock in ----------
function ReceiveStock({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [qty, setQty] = useState('1');
  const [log, setLog] = useState<{ barcode: string; name: string; size: string; added: number; stock: number }[]>([]);

  async function onScan(code: string) {
    const n = Math.floor(Number(qty));
    if (!(n > 0)) return toast('Quantity must be 1 or more', 'err');
    const { data, error } = await supabase.rpc('adjust_stock', { p_barcode: code, p_delta: n, p_reason: 'receive' });
    if (error) { beep(false); return toast(errMsg(error), 'err'); }
    beep(true);
    const r = data as { barcode: string; name: string; size: string; stock: number };
    setLog((l) => [{ barcode: r.barcode, name: r.name, size: r.size, added: n, stock: r.stock }, ...l]);
  }

  return (
    <Modal title="Receive stock by scanning" onClose={onClose} wide>
      <p className="mb-3 text-sm text-gray-600">Scan each sticker (or a whole pile, one after another). Each scan adds the quantity below to that size's stock.</p>
      <div className="mb-3 flex items-end gap-3">
        <div className="w-28"><Field label="Add per scan"><input className="input" type="number" min="1" value={qty} onChange={(e) => setQty(e.target.value)} /></Field></div>
        <div className="flex-1"><Field label="Scan"><ScanInput onScan={onScan} /></Field></div>
      </div>
      <div className="max-h-72 overflow-y-auto rounded-lg border">
        {log.length === 0 ? <p className="p-4 text-sm text-gray-500">Nothing scanned yet.</p> : (
          <table className="w-full"><tbody>
            {log.map((l, i) => (
              <tr key={i} className="border-t first:border-t-0">
                <td className="td font-mono text-xs">{l.barcode}</td><td className="td">{l.name} · {l.size}</td>
                <td className="td text-emerald-700">+{l.added}</td><td className="td text-right text-gray-600">now {l.stock}</td>
              </tr>
            ))}
          </tbody></table>
        )}
      </div>
      <div className="mt-3 flex justify-end"><button className="btn-primary" onClick={onClose}>Done</button></div>
    </Modal>
  );
}

// ---------- manual stock correction ----------
function AdjustStock({ p, v, onClose, onDone }: { p: Product; v: Variant; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [delta, setDelta] = useState('');
  const [reason, setReason] = useState('stock count correction');
  async function go() {
    const d = Math.trunc(Number(delta));
    if (!d) return toast('Enter a quantity such as 5 or -2', 'err');
    const { error } = await supabase.rpc('adjust_stock', { p_barcode: v.barcode, p_delta: d, p_reason: reason });
    if (error) toast(errMsg(error), 'err');
    else { toast('Stock updated'); onDone(); }
  }
  return (
    <Modal title={`${p.name} — size ${v.size}`} onClose={onClose}>
      <p className="mb-3 text-sm text-gray-600">Barcode <b className="font-mono">{v.barcode}</b> · current stock <b>{v.stock}</b></p>
      <div className="space-y-3">
        <Field label="Change by (use a minus to remove)"><input className="input" type="number" value={delta} onChange={(e) => setDelta(e.target.value)} autoFocus /></Field>
        <Field label="Reason (saved in the audit log)"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </div>
      <div className="mt-4 flex justify-end gap-2"><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" onClick={go}>Update stock</button></div>
    </Modal>
  );
}
