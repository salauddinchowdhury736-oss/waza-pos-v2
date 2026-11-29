import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Bot, Boxes, LayoutDashboard, LogOut, Printer, ReceiptText, RotateCcw, ShieldCheck, ShoppingCart, Users, BarChart3 } from 'lucide-react';
import { supabase } from './lib/supabase';
import type { Profile, Role } from './lib/types';
import { Login } from './components/Login';
import { Dashboard } from './components/Dashboard';
import { Inventory } from './components/Inventory';
import { Labels } from './components/Labels';
import { Billing } from './components/Billing';
import { Returns } from './components/Returns';
import { Customers } from './components/Customers';
import { Reports } from './components/Reports';
import { Assistant } from './components/Assistant';
import { Staff } from './components/Staff';
import { Spinner } from './components/ui';

type TabKey = 'dashboard' | 'billing' | 'inventory' | 'labels' | 'returns' | 'customers' | 'reports' | 'assistant' | 'staff';

const TABS: { key: TabKey; label: string; icon: typeof Boxes; roles: Role[] }[] = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['owner', 'manager', 'cashier'] },
  { key: 'billing', label: 'Billing', icon: ShoppingCart, roles: ['owner', 'manager', 'cashier'] },
  { key: 'inventory', label: 'Inventory', icon: Boxes, roles: ['owner', 'manager', 'cashier'] },
  { key: 'labels', label: 'Labels', icon: Printer, roles: ['owner', 'manager'] },
  { key: 'returns', label: 'Returns', icon: RotateCcw, roles: ['owner', 'manager'] },
  { key: 'customers', label: 'Customers', icon: Users, roles: ['owner', 'manager', 'cashier'] },
  { key: 'reports', label: 'Reports', icon: BarChart3, roles: ['owner', 'manager'] },
  { key: 'assistant', label: 'AI Assistant', icon: Bot, roles: ['owner', 'manager'] },
  { key: 'staff', label: 'Staff & Audit', icon: ShieldCheck, roles: ['owner', 'manager'] },
];

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [tab, setTab] = useState<TabKey>('dashboard');
  const [labelSeed, setLabelSeed] = useState<string[]>([]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) {
      setProfile(session === null ? null : undefined);
      return;
    }
    supabase
      .from('profiles')
      .select('id,email,full_name,role,active')
      .eq('id', session.user.id)
      .maybeSingle()
      .then(({ data }) => setProfile((data as Profile | null) ?? null));
  }, [session]);

  if (session === undefined || (session && profile === undefined)) return <Spinner />;
  if (!session) return <Login />;

  if (!profile || !profile.active) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <div className="card max-w-md space-y-3 p-6 text-center">
          <ReceiptText className="mx-auto text-purple-700" />
          <h1 className="text-lg font-semibold">Waiting for approval</h1>
          <p className="text-sm text-gray-600">
            Your account ({session.user.email}) was created, but the owner has not approved it yet. Ask the owner to open
            <b> Staff &amp; Audit</b> and activate you, then refresh this page.
          </p>
          <div className="flex justify-center gap-2">
            <button className="btn-secondary" onClick={() => window.location.reload()}>Refresh</button>
            <button className="btn-secondary" onClick={() => supabase.auth.signOut()}>Sign out</button>
          </div>
        </div>
      </div>
    );
  }

  const role = profile.role;
  const allowed = TABS.filter((t) => t.roles.includes(role));
  const current = allowed.some((t) => t.key === tab) ? tab : 'dashboard';
  const isManager = role !== 'cashier';

  const goLabels = (codes: string[]) => {
    setLabelSeed(codes);
    setTab('labels');
  };

  return (
    <div className="min-h-screen">
      <header className="no-print border-b bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3">
          <div>
            <div className="text-xl font-bold tracking-wide text-purple-800">WAZA</div>
            <div className="text-[11px] text-gray-500">By Wafika · The weave of luxury</div>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <div className="hidden text-right sm:block">
              <div className="font-medium">{profile.full_name ?? profile.email}</div>
              <div className="text-xs capitalize text-gray-500">{role}</div>
            </div>
            <button className="btn-secondary" onClick={() => supabase.auth.signOut()}><LogOut size={15} /> Sign out</button>
          </div>
        </div>
        <nav className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4">
          {allowed.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`flex shrink-0 items-center gap-2 border-b-2 px-3 py-2 text-sm ${
                current === t.key ? 'border-purple-700 font-medium text-purple-800' : 'border-transparent text-gray-600 hover:text-gray-900'
              }`}
            >
              <t.icon size={16} /> {t.label}
            </button>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-7xl p-4">
        {current === 'dashboard' && <Dashboard isManager={isManager} />}
        {current === 'billing' && <Billing role={role} />}
        {current === 'inventory' && <Inventory isManager={isManager} onPrintLabels={goLabels} />}
        {current === 'labels' && <Labels seed={labelSeed} />}
        {current === 'returns' && <Returns />}
        {current === 'customers' && <Customers isManager={isManager} />}
        {current === 'reports' && <Reports />}
        {current === 'assistant' && <Assistant />}
        {current === 'staff' && <Staff isOwner={role === 'owner'} />}
      </main>
    </div>
  );
}
