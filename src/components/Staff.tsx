import { useState } from 'react';
import { supabase } from '../lib/supabase';
import type { AuditRow, Profile, Role } from '../lib/types';
import { dateTime, errMsg, useLoad } from '../lib/util';
import { ErrorBox, Spinner, useToast } from './ui';

const ACTION_LABEL: Record<string, string> = {
  product_created: 'Product created', product_updated: 'Product changed', cost_set: 'Cost set', cost_changed: 'Cost changed',
  stock_adjusted: 'Stock adjusted', sale_discounted: 'Discount / credit used', return_refund: 'Refund', return_exchange: 'Exchange', staff_access: 'Staff access changed',
};

export function Staff({ isOwner }: { isOwner: boolean }) {
  const toast = useToast();
  const [filter, setFilter] = useState('');
  const staff = useLoad(async () => {
    const { data, error } = await supabase.from('profiles').select('id,email,full_name,role,active,created_at').order('created_at');
    if (error) throw error;
    return data as (Profile & { created_at: string })[];
  }, []);
  const audit = useLoad(async () => {
    const { data, error } = await supabase.from('audit_log').select('*').order('created_at', { ascending: false }).limit(300);
    if (error) throw error;
    return data as AuditRow[];
  }, []);

  async function set(p: Profile, role: Role, active: boolean) {
    const { error } = await supabase.rpc('set_user_access', { p_user: p.id, p_role: role, p_active: active });
    if (error) toast(errMsg(error), 'err');
    else { toast('Updated'); void staff.reload(); void audit.reload(); }
  }

  const rows = (audit.data ?? []).filter((a) => !filter || a.action === filter);

  return (
    <div className="space-y-4">
      <div className="card overflow-x-auto">
        <div className="border-b p-3 text-sm font-semibold">Staff</div>
        {isOwner && <p className="border-b bg-purple-50 p-3 text-xs text-purple-900">New staff create an account on the sign-in page, then appear here as <b>Inactive</b>. Choose their role and switch them to Active.
          Cashier: sell, scan, add customers, up to 10% discount. Manager: also stock, prices, labels, returns, reports, AI. Owner: everything including staff.</p>}
        {staff.loading ? <Spinner /> : staff.error ? <ErrorBox text={staff.error} /> : (
          <table className="w-full min-w-[520px]"><thead><tr><th className="th">Name</th><th className="th">Email</th><th className="th">Role</th><th className="th">Status</th></tr></thead>
            <tbody>
              {(staff.data ?? []).map((p) => (
                <tr key={p.id} className="border-t">
                  <td className="td font-medium">{p.full_name}</td><td className="td text-gray-600">{p.email}</td>
                  <td className="td">
                    {isOwner ? (
                      <select className="input w-32 py-1" value={p.role} onChange={(e) => set(p, e.target.value as Role, p.active)}>
                        <option value="cashier">Cashier</option><option value="manager">Manager</option><option value="owner">Owner</option>
                      </select>
                    ) : <span className="capitalize">{p.role}</span>}
                  </td>
                  <td className="td">
                    {isOwner ? (
                      <button className={p.active ? 'btn-secondary' : 'btn-primary'} onClick={() => set(p, p.role, !p.active)}>{p.active ? 'Active — deactivate' : 'Inactive — approve'}</button>
                    ) : (p.active ? 'Active' : 'Inactive')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card overflow-x-auto">
        <div className="flex items-center justify-between border-b p-3">
          <div className="text-sm font-semibold">Audit log <span className="font-normal text-gray-500">— who changed prices, costs, stock, discounts and refunds</span></div>
          <select className="input w-52" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">All actions</option>
            {Object.entries(ACTION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        {audit.loading ? <Spinner /> : audit.error ? <ErrorBox text={audit.error} /> : (
          <table className="w-full min-w-[640px]"><thead><tr><th className="th">When</th><th className="th">Who</th><th className="th">Action</th><th className="th">On</th><th className="th">Details</th></tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td className="td text-gray-500" colSpan={5}>Nothing recorded yet.</td></tr>}
              {rows.map((a) => (
                <tr key={a.id} className="border-t align-top">
                  <td className="td whitespace-nowrap text-xs text-gray-500">{dateTime(a.created_at)}</td><td className="td">{a.user_name}</td>
                  <td className="td">{ACTION_LABEL[a.action] ?? a.action}</td><td className="td font-mono text-xs">{a.entity_id}</td>
                  <td className="td text-xs text-gray-600">{a.details ? Object.entries(a.details).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${String(v)}`).join(' · ') : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
