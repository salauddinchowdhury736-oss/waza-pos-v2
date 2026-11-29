import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';
import { Camera, X } from 'lucide-react';

// ---------- toast ----------
type Toast = { id: number; text: string; kind: 'ok' | 'err' };
const ToastCtx = createContext<(text: string, kind?: 'ok' | 'err') => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, kind: 'ok' | 'err' = 'ok') => {
    const id = Date.now() + Math.random();
    setItems((s) => [...s, { id, text, kind }]);
    setTimeout(() => setItems((s) => s.filter((t) => t.id !== id)), kind === 'err' ? 6000 : 3000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="no-print fixed bottom-4 right-4 z-[60] flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2">
        {items.map((t) => (
          <div key={t.id} className={`rounded-lg px-4 py-3 text-sm text-white shadow-lg ${t.kind === 'ok' ? 'bg-emerald-600' : 'bg-red-600'}`}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ---------- layout bits ----------
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="no-print fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4" onMouseDown={onClose}>
      <div className={`card mt-8 w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} p-5`} onMouseDown={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-semibold">{title}</h3>
          <button className="rounded p-1 hover:bg-gray-100" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-gray-600">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-gray-500">{hint}</span>}
    </label>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="card p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</div>
      <div className={`mt-1 text-2xl font-semibold ${tone === 'good' ? 'text-emerald-700' : tone === 'bad' ? 'text-red-600' : ''}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-gray-500">{sub}</div>}
    </div>
  );
}

export const Spinner = () => <div className="p-8 text-center text-sm text-gray-500">Loading…</div>;
export const ErrorBox = ({ text }: { text: string }) => (
  <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{text}</div>
);

// ---------- barcode ----------
export function Barcode({ value, height = 40, width = 1.6, fontSize = 11 }: { value: string; height?: number; width?: number; fontSize?: number }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    try {
      JsBarcode(ref.current, value, { format: 'CODE128', height, width, fontSize, margin: 0, displayValue: true, textMargin: 1 });
    } catch {
      /* invalid value: leave blank */
    }
  }, [value, height, width, fontSize]);
  return <svg ref={ref} style={{ maxWidth: '100%' }} />;
}

// ---------- print helper ----------
/** Renders children only when printing. `pageCss` sets paper size, e.g. "@page { size: 50mm 30mm; margin: 0 }" */
export function PrintArea({ children, pageCss }: { children: ReactNode; pageCss?: string }) {
  return (
    <div className="print-only">
      {pageCss && <style>{pageCss}</style>}
      {children}
    </div>
  );
}

// ---------- camera scanner ----------
type Detector = { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
export function CameraScanner({ onScan, onClose }: { onScan: (code: string) => void; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [msg, setMsg] = useState('Starting camera…');
  const last = useRef({ code: '', at: 0 });

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    let stopped = false;
    (async () => {
      const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
      if (!BD) {
        setMsg('This browser cannot scan with the camera. Use Chrome on Android/desktop, or a USB/Bluetooth scanner.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (stopped || !videoRef.current) return;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setMsg('Point the camera at a barcode');
        const det = new BD({ formats: ['code_128'] });
        timer = window.setInterval(async () => {
          if (!videoRef.current) return;
          try {
            const found = await det.detect(videoRef.current);
            const code = found[0]?.rawValue;
            if (code && (code !== last.current.code || Date.now() - last.current.at > 2000)) {
              last.current = { code, at: Date.now() };
              onScan(code);
            }
          } catch {
            /* frame not ready */
          }
        }, 300);
      } catch {
        setMsg('Camera permission was denied or no camera was found.');
      }
    })();
    return () => {
      stopped = true;
      if (timer) clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Modal title="Scan with camera" onClose={onClose}>
      <video ref={videoRef} className="aspect-video w-full rounded-lg bg-black object-cover" muted playsInline />
      <p className="mt-2 text-sm text-gray-600">{msg}</p>
    </Modal>
  );
}

export function ScanInput({ onScan, placeholder, autoFocus = true }: { onScan: (code: string) => void; placeholder?: string; autoFocus?: boolean }) {
  const [v, setV] = useState('');
  const [cam, setCam] = useState(false);
  return (
    <>
      <div className="flex gap-2">
        <input
          className="input font-mono"
          autoFocus={autoFocus}
          value={v}
          placeholder={placeholder ?? 'Scan a barcode or type a code, then Enter'}
          onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && v.trim()) {
              onScan(v.trim().toUpperCase());
              setV('');
            }
          }}
        />
        <button type="button" className="btn-secondary" onClick={() => setCam(true)} title="Scan with camera">
          <Camera size={16} />
        </button>
      </div>
      {cam && <CameraScanner onScan={onScan} onClose={() => setCam(false)} />}
    </>
  );
}
