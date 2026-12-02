import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, HelpCircle, Info, XCircle } from 'lucide-react';
import './feedback.css';

// App bhar ka feedback — ek jagah, ek jaisa.
//   toast('Saved')                      · toast.success / .error / .warning / .info
//   toast.info('Ahmed sent a message', { title, action: { label: 'Open', to: '/clients/messages/1' } })
//   const ok = await confirmDialog('Delete this draft?')        (window.confirm ki jagah)
//   await confirmDialog({ title, message, confirmLabel, tone: 'danger' | 'primary' })
// <FeedbackHost /> App mein ek dafa (Router ke andar) lagta hai.

let seq = 0;
const subs = new Set();
const state = { toasts: [], confirm: null, queue: [] };
const emit = () => subs.forEach((fn) => fn({ ...state }));

const TOAST_MS = { success: 4000, info: 5000, warning: 6000, error: 7000 };

function push(tone, text, opts = {}) {
  if (!text && !opts.title) return null;
  const id = ++seq;
  const t = { id, tone, text: String(text || ''), title: opts.title || '', action: opts.action || null, duration: opts.duration ?? TOAST_MS[tone] ?? 5000, key: opts.key || null };
  // Wahi key dobara (jaise ek hi thread ke kai messages) → purana hata kar naya
  state.toasts = [...state.toasts.filter((x) => !(t.key && x.key === t.key)), t].slice(-4);
  emit();
  return id;
}

export function toast(text, opts) { return push(opts?.tone || 'info', text, opts); }
toast.success = (text, opts) => push('success', text, opts);
toast.error = (text, opts) => push('error', text, opts);
toast.warning = (text, opts) => push('warning', text, opts);
toast.info = (text, opts) => push('info', text, opts);
toast.dismiss = (id) => { state.toasts = state.toasts.filter((x) => x.id !== id); emit(); };

const DANGER = /\b(delete|remove|revoke|permanently|cannot be undone|lose access|log out|deactivate|bounced)\b/i;

// String → { title, message, tone, labels }. "Upgrade to Pro?\n\nDetails…" → title + message
function normalise(opts) {
  const o = typeof opts === 'string' ? { message: opts } : { ...(opts || {}) };
  let { title, message = '' } = o;
  if (!title && message.includes('\n\n')) {
    const i = message.indexOf('\n\n');
    title = message.slice(0, i);
    message = message.slice(i + 2);
  }
  const tone = o.tone || (DANGER.test(`${title || ''} ${message}`) ? 'danger' : 'primary');
  if (!title) { title = message; message = ''; }
  const first = String(title).trim().split(/\s+/)[0]?.replace(/[^a-z-]/gi, '') || '';
  const verb = /^(Delete|Remove|Revoke|Publish|Upgrade|Downgrade|Switch|Extend|Mark|Cancel|Turn)$/i.test(first) ? first : '';
  const confirmLabel = o.confirmLabel || (verb ? (verb.toLowerCase() === 'cancel' ? 'Yes, cancel' : verb[0].toUpperCase() + verb.slice(1).toLowerCase()) : tone === 'danger' ? 'Yes, continue' : 'Confirm');
  const cancelLabel = o.cancelLabel || (verb.toLowerCase() === 'cancel' ? 'Keep it' : 'Cancel');
  return { title, message, tone, confirmLabel, cancelLabel };
}

export function confirmDialog(opts) {
  return new Promise((resolve) => {
    const item = { ...normalise(opts), resolve, id: ++seq };
    if (state.confirm) state.queue.push(item); else state.confirm = item;
    emit();
  });
}

function closeConfirm(result) {
  const c = state.confirm;
  if (!c) return;
  c.resolve(result);
  state.confirm = state.queue.shift() || null;
  emit();
}

const ICON = { success: CheckCircle2, error: XCircle, warning: AlertTriangle, info: Info };

function Toast({ t }) {
  const navigate = useNavigate();
  const [leaving, setLeaving] = useState(false);
  const [paused, setPaused] = useState(false);
  const close = () => { setLeaving(true); setTimeout(() => toast.dismiss(t.id), 170); };
  useEffect(() => {
    if (paused || !t.duration) return undefined;
    const timer = setTimeout(close, t.duration);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused, t.duration]);
  const Icon = ICON[t.tone] || Info;
  const act = () => {
    if (t.action?.to) navigate(t.action.to);
    t.action?.onClick?.();
    close();
  };
  return (
    <div
      className={`cmp-toast ${t.tone}${leaving ? ' leaving' : ''}`}
      role={t.tone === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <Icon size={18} />
      <div className="cmp-toast-body">
        {t.title && <span className="cmp-toast-title">{t.title}</span>}
        {t.text && <span className={t.title ? 'cmp-toast-text' : ''}>{t.text}</span>}
        {t.action && <div><button type="button" className="cmp-toast-action" onClick={act}>{t.action.label || 'Open'}</button></div>}
      </div>
      <button type="button" className="cmp-toast-x" onClick={close} aria-label="Dismiss">×</button>
    </div>
  );
}

function ConfirmModal({ c }) {
  const okRef = useRef(null);
  const cancelRef = useRef(null);
  const backTo = useRef(typeof document !== 'undefined' ? document.activeElement : null);
  useEffect(() => {
    // Khatarnak kaam par pehle "Cancel" par focus — Enter galti se delete na kare
    (c.tone === 'danger' ? cancelRef : okRef).current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); closeConfirm(false); }
      if (e.key === 'Tab') {
        // Focus dialog ke andar hi rahe
        const els = [cancelRef.current, okRef.current].filter(Boolean);
        const i = els.indexOf(document.activeElement);
        e.preventDefault();
        els[(i + (e.shiftKey ? -1 : 1) + els.length) % els.length]?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    const prev = backTo.current;
    return () => { document.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, [c]);
  const Icon = c.tone === 'danger' ? AlertTriangle : HelpCircle;
  return (
    <div className="cmp-confirm-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) closeConfirm(false); }}>
      <div className={`cmp-confirm ${c.tone}`} role="alertdialog" aria-modal="true" aria-labelledby={`cmp-confirm-t-${c.id}`} aria-describedby={c.message ? `cmp-confirm-m-${c.id}` : undefined}>
        <div className="cmp-confirm-head">
          <span className="cmp-confirm-icon"><Icon size={19} /></span>
          <div style={{ minWidth: 0 }}>
            <h2 id={`cmp-confirm-t-${c.id}`}>{c.title}</h2>
            {c.message && <p id={`cmp-confirm-m-${c.id}`} className="cmp-confirm-msg">{c.message}</p>}
          </div>
        </div>
        <div className="cmp-confirm-actions">
          <button ref={cancelRef} type="button" className="btn btn-outline" onClick={() => closeConfirm(false)}>{c.cancelLabel}</button>
          <button ref={okRef} type="button" className={`btn ${c.tone === 'danger' ? 'btn-danger-solid' : 'btn-primary'}`} onClick={() => closeConfirm(true)}>{c.confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

export function FeedbackHost() {
  const [s, setS] = useState({ ...state });
  useEffect(() => { subs.add(setS); return () => subs.delete(setS); }, []);
  return (
    <>
      <div className="cmp-toasts" aria-live="polite">
        {s.toasts.map((t) => <Toast key={t.id} t={t} />)}
      </div>
      {s.confirm && <ConfirmModal key={s.confirm.id} c={s.confirm} />}
    </>
  );
}
