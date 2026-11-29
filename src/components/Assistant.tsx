import { ReactNode, useEffect, useRef, useState } from 'react';
import { Send, Sparkles } from 'lucide-react';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { errMsg } from '../lib/util';

interface Msg { role: 'user' | 'assistant'; content: string }

const SUGGESTIONS = [
  'How did the last 30 days compare with the 30 before?',
  'Which collection (prefix) is making me the most profit?',
  'What should I restock first and in which sizes?',
  'Which items are stuck in stock and should I discount?',
  'Who are my best customers and how can I thank them?',
  'Which days of the week are slowest?',
];

// tiny markdown: **bold**, "- " bullets, blank-line paragraphs
function render(text: string): ReactNode {
  const inline = (s: string) => s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith('**') ? <b key={i}>{p.slice(2, -2)}</b> : <span key={i}>{p}</span>));
  return text.split('\n').map((line, i) => {
    const m = line.match(/^\s*[-*•]\s+(.*)/);
    if (m) return <div key={i} className="ml-4 flex gap-2"><span>•</span><span>{inline(m[1])}</span></div>;
    if (!line.trim()) return <div key={i} className="h-2" />;
    return <div key={i}>{inline(line.replace(/^#+\s*/, ''))}</div>;
  });
}

export function Assistant() {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => end.current?.scrollIntoView({ behavior: 'smooth' }), [msgs, busy]);

  async function ask(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    const next: Msg[] = [...msgs, { role: 'user', content: q }];
    setMsgs(next); setInput(''); setBusy(true); setErr(null);
    try {
      const { data, error } = await supabase.functions.invoke('ai-assistant', { body: { messages: next } });
      if (error) {
        if (error instanceof FunctionsHttpError) {
          const body = await error.context.json().catch(() => null);
          throw new Error(body?.error ?? error.message);
        }
        throw error;
      }
      setMsgs([...next, { role: 'assistant', content: (data as { reply: string }).reply }]);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card mx-auto flex h-[calc(100vh-190px)] min-h-[420px] max-w-3xl flex-col">
      <div className="flex items-center gap-2 border-b p-3 text-sm font-semibold"><Sparkles size={16} className="text-purple-700" /> WAZA AI assistant
        <span className="ml-auto text-xs font-normal text-gray-500">Reads your live sales, stock and customers</span></div>
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {msgs.length === 0 && (
          <div className="space-y-2">
            <p className="text-sm text-gray-600">Ask anything about your business. I answer from your real numbers (last 30 days vs the 30 before, stock, collections, sizes, customers).</p>
            <div className="flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => <button key={s} className="rounded-full border px-3 py-1.5 text-left text-xs hover:bg-purple-50" onClick={() => ask(s)}>{s}</button>)}
            </div>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : ''}`}>
            <div className={`max-w-[85%] rounded-2xl px-4 py-2 text-sm ${m.role === 'user' ? 'bg-purple-700 text-white' : 'bg-gray-100'}`}>{m.role === 'user' ? m.content : render(m.content)}</div>
          </div>
        ))}
        {busy && <div className="text-sm text-gray-500">Thinking…</div>}
        {err && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>}
        <div ref={end} />
      </div>
      <form className="flex gap-2 border-t p-3" onSubmit={(e) => { e.preventDefault(); void ask(input); }}>
        <input className="input" placeholder="e.g. Which RN dresses should I reorder?" value={input} onChange={(e) => setInput(e.target.value)} />
        <button className="btn-primary" disabled={busy || !input.trim()}><Send size={15} /></button>
      </form>
    </div>
  );
}
