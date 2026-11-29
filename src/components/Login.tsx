import { FormEvent, useState } from 'react';
import { supabase } from '../lib/supabase';
import { errMsg } from '../lib/util';
import { Field } from './ui';

export function Login() {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      if (mode === 'in') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { full_name: name } } });
        if (error) throw error;
        setMsg({
          ok: true,
          text: data.session
            ? 'Account created.'
            : 'Account created. Check your email to confirm, then sign in. The owner must approve staff accounts before they can use the app.',
        });
      }
    } catch (err) {
      setMsg({ ok: false, text: errMsg(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-purple-50 to-white p-4">
      <form onSubmit={submit} className="card w-full max-w-sm space-y-4 p-6">
        <div className="text-center">
          <div className="text-3xl font-bold tracking-wide text-purple-800">WAZA</div>
          <div className="text-xs text-gray-500">By Wafika · The weave of luxury</div>
        </div>
        {mode === 'up' && (
          <Field label="Your name">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
          </Field>
        )}
        <Field label="Email">
          <input className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </Field>
        <Field label="Password" hint={mode === 'up' ? 'At least 8 characters' : undefined}>
          <input className="input" type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} minLength={mode === 'up' ? 8 : 1}
            value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        {msg && <div className={`rounded-lg p-2 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>{msg.text}</div>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : 'Create account'}</button>
        <button type="button" className="w-full text-center text-sm text-purple-700 hover:underline" onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setMsg(null); }}>
          {mode === 'in' ? 'New staff member? Create an account' : 'Already have an account? Sign in'}
        </button>
      </form>
    </div>
  );
}
