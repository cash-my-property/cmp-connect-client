import React, { useCallback, useEffect, useRef, useState } from 'react';
import { confirmDialog } from './Feedback';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowDown, ArrowUp, CheckCircle2, Clock, CreditCard, Loader2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { cmpConnectApi } from '../../services/cmpConnectApi';
import { RT_RESYNC, useRealtime } from '../../services/realtime';
import { billingErrorText, fmtAed, fmtDate, goToCheckout, goToTopupCheckout, periodLabel } from '../../utils/billing';
import '../../pages/wallet/billing.css';

// Plan change requests — GET /billing/plan-changes → { data, pending }
// pending (PENDING / APPROVED) ho to "Change package" band, card + Cancel dikhao.
// FAILED / REJECTED (pichhle 14 din, us ke baad koi APPLIED nahi) → ek dafa batao.
const RECENT_MS = 14 * 864e5;

const LIVE_POLL_MS = 15000;

/**
 * Bina refresh ke taaza rakho: tab wapas aaye / window focus ho to fn() — aur jab tak `active` ho, har 15s.
 * (CMP admin approve / reject kare to card khud badal jaye)
 */
export function useLiveRefresh(fn, { active = false, intervalMs = LIVE_POLL_MS } = {}) {
  const ref = useRef(fn);
  useEffect(() => { ref.current = fn; }, [fn]);
  useEffect(() => {
    const run = () => { if (document.visibilityState === 'visible') ref.current?.(); };
    window.addEventListener('focus', run);
    document.addEventListener('visibilitychange', run);
    const t = active ? setInterval(run, intervalMs) : null;
    return () => {
      window.removeEventListener('focus', run);
      document.removeEventListener('visibilitychange', run);
      if (t) clearInterval(t);
    };
  }, [active, intervalMs]);
}

const sig = (r) => (r ? `${r.id}:${r.status}` : '');

export function usePlanChanges({ enabled = true } = {}) {
  const { refreshSubscription } = useApp();
  // latest = sab se nayi plan request (TOPUP ke ilawa) · latestTopup = sab se nayi top-up request
  const [state, setState] = useState({ loading: enabled, pending: null, pendingTopup: null, latest: null, latestTopup: null, error: '' });
  const prev = useRef('');
  const load = useCallback(async () => {
    if (!enabled) { setState({ loading: false, pending: null, pendingTopup: null, latest: null, latestTopup: null, error: '' }); return null; }
    try {
      const res = await cmpConnectApi.listPlanChanges({ _silent: true });
      const rows = Array.isArray(res?.data) ? res.data : [];
      const next = {
        loading: false, pending: res?.pending || null, pendingTopup: res?.pendingTopup || null,
        latest: rows.find((r) => r.direction !== 'TOPUP') || null, latestTopup: rows.find((r) => r.direction === 'TOPUP') || null, error: ''
      };
      // Plan request ka haal badla (approve / apply / reject) → package bhi dobara parho
      const now = sig(next.pending) || sig(next.latest);
      if (prev.current && prev.current !== now) refreshSubscription?.();
      prev.current = now;
      setState(next);
      return next;
    } catch (err) {
      // Poll fail ho to purana haal rakho (buttons achanak khul na jayen)
      setState((s) => ({ ...s, loading: false, error: err?.message || '' }));
      return null;
    }
  }, [enabled, refreshSubscription]);
  useEffect(() => { load(); }, [load]);
  // Request khuli hai (CMP ke faisle ka intezar / pay baqi) → har 15s (socket na ho to fallback)
  useLiveRefresh(load, { active: enabled && !!(state.pending || state.pendingTopup) });
  // Real-time: CMP ne approve / reject kiya, ya plan badla → foran
  useRealtime(['billing:request', 'billing:subscription', RT_RESYNC], () => { if (enabled) load(); });
  return { ...state, reload: load };
}

const planLabel = (p) => (p?.name ? `${p.name}${p.billingPeriod ? ` (${periodLabel(p.billingPeriod)})` : ''}` : 'the new package');

// "Starter from 26 Dec" / "right away"
export function planChangeWhen(r) {
  const d = fmtDate(r?.effectiveAt);
  if (r?.direction === 'UPGRADE') return 'right away';
  return d ? `from ${d}` : 'at the next renewal';
}

// Request ke baad dikhane wala jumla
export function planChangeResultText(r) {
  if (!r) return '';
  const to = planLabel(r.to);
  if (r.status === 'APPLIED') {
    return r.direction === 'UPGRADE'
      ? `Plan updated to ${to}. The difference for the rest of this period was charged to your card and the extra credits are in your wallet.`
      : `Plan updated. Your company moves to ${to} ${planChangeWhen(r)}.`;
  }
  if (r.status === 'FAILED') return `The change to ${to} could not be made: ${r.error || 'the payment was declined'}.`;
  return `Request sent. CMP will confirm the change to ${to} and email the account owner.`;
}

// Pehli khareed (direction NEW): PENDING → CMP ka intezar · APPROVED → "Pay and start" (Stripe) · dono Cancel ho sakti hain
function NewPlanCard({ r, pc, canManage, onChanged, style }) {
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const approved = r.status === 'APPROVED';
  const cancel = async () => {
    if (!await confirmDialog(`Cancel the request for ${planLabel(r.to)}?`)) return;
    setErr(''); setBusy('cancel');
    try { await cmpConnectApi.cancelPlanChange(r.id, { _silent: true }); await pc.reload(); onChanged?.(); }
    catch (e) { setErr(e?.message || 'Could not cancel the request.'); }
    finally { setBusy(''); }
  };
  // Approve ke baad wahi checkout call 200 + url deti hai (link purana ho to naya banta hai)
  const pay = async () => {
    setErr(''); setBusy('pay');
    try {
      const res = await goToCheckout(r.to?.key);
      if (res?.approvalRequired) { setBusy(''); await pc.reload(); }
    } catch (e) {
      if (r.checkoutUrl) { window.location.assign(r.checkoutUrl); return; }
      setErr(billingErrorText(e, 'Could not open the payment page.')); setBusy('');
    }
  };
  return (
    <div className={`bill-banner ${approved ? 'success' : 'info'}`} role="status" style={style} data-plan-change={`NEW_${r.status}`}>
      {approved ? <CheckCircle2 size={18} /> : <Clock size={18} />}
      <div>
        <b>{approved ? `CMP approved ${planLabel(r.to)}. Pay to start your package.` : `Your request for ${planLabel(r.to)} is waiting for CMP to approve it.`}</b>
        <p>
          Requested {fmtDate(r.createdAt) || 'recently'}{r.requestedBy?.name ? ` by ${r.requestedBy.name}` : ''}.{' '}
          {approved
            ? (canManage ? 'The payment link was also sent by email. Your package and credits start as soon as the payment goes through.' : 'The account owner can pay to start the package.')
            : 'Once approved, the account owner gets a payment link by email and here. Nothing is charged before that.'}
        </p>
        {err && <p style={{ color: 'var(--cmp-danger)' }}>{err}</p>}
      </div>
      {canManage && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignSelf: 'center' }}>
          {approved && (
            <button type="button" className="btn btn-primary btn-sm" onClick={pay} disabled={!!busy}>
              {busy === 'pay' ? <Loader2 size={14} className="bill-spin" /> : <CreditCard size={14} />} Pay and start
            </button>
          )}
          <button type="button" className="btn btn-outline btn-sm" onClick={cancel} disabled={!!busy}>
            {busy === 'cancel' && <Loader2 size={14} className="bill-spin" />} Cancel request
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Pending / failed / rejected request ka card.
 * pc = usePlanChanges() · canManage = Owner (Cancel + card update) · onChanged = cancel ke baad
 */
export default function PlanChangeNotice({ pc, canManage, onChanged, style }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [hidden, setHidden] = useState('');
  const r = pc?.pending;

  if (r && r.direction === 'NEW') return <NewPlanCard r={r} pc={pc} canManage={canManage} onChanged={onChanged} style={style} />;

  if (r) {
    const Icon = r.direction === 'UPGRADE' ? ArrowUp : ArrowDown;
    const cancel = async () => {
      if (!await confirmDialog(`Cancel the request to change to ${planLabel(r.to)}?`)) return;
      setErr(''); setBusy(true);
      try { await cmpConnectApi.cancelPlanChange(r.id, { _silent: true }); await pc.reload(); onChanged?.(); }
      catch (e) { setErr(e?.message || 'Could not cancel the request.'); }
      finally { setBusy(false); }
    };
    return (
      <div className="bill-banner info" role="status" style={style} data-plan-change={r.status}>
        {r.status === 'APPROVED' ? <Clock size={18} /> : <Icon size={18} />}
        <div>
          <b>
            {r.status === 'APPROVED'
              ? `CMP approved the change to ${planLabel(r.to)}. It is being applied now.`
              : `${r.direction === 'UPGRADE' ? 'Upgrade' : 'Downgrade'} to ${planLabel(r.to)} is waiting for CMP to confirm.`}
          </b>
          <p>
            Requested {fmtDate(r.createdAt) || 'recently'}{r.requestedBy?.name ? ` by ${r.requestedBy.name}` : ''}.{' '}
            {r.direction === 'UPGRADE'
              ? 'Once confirmed, the difference for the rest of this period is charged and the extra credits are added straight away.'
              : 'Once confirmed, your current package stays until the end of this period, then the new one starts.'}
            {' '}You cannot request another change until this one is finished.
          </p>
          {err && <p style={{ color: 'var(--cmp-danger)' }}>{err}</p>}
        </div>
        {canManage && r.status === 'PENDING' && (
          <button type="button" className="btn btn-outline btn-sm" onClick={cancel} disabled={busy}>
            {busy && <Loader2 size={14} className="bill-spin" />} Cancel request
          </button>
        )}
      </div>
    );
  }

  const l = pc?.latest;
  const recent = l && Date.now() - new Date(l.decision?.at || l.createdAt).getTime() < RECENT_MS;
  if (!l || !recent || hidden === l.id || !['FAILED', 'REJECTED'].includes(l.status)) return null;
  return (
    <div className="bill-banner danger" role="alert" style={style} data-plan-change={l.status}>
      <AlertTriangle size={18} />
      <div>
        <b>
          {l.direction === 'NEW'
            ? (l.status === 'FAILED' ? `The request for ${planLabel(l.to)} could not be completed.` : `CMP did not approve ${planLabel(l.to)}.`)
            : (l.status === 'FAILED' ? `The change to ${planLabel(l.to)} did not go through.` : `CMP did not approve the change to ${planLabel(l.to)}.`)}
        </b>
        <p>
          {l.status === 'FAILED'
            ? <>{l.error || 'The card payment was declined.'} {canManage ? <>Update the card in <Link to="/billing">Billing</Link>, then request the change again.</> : 'Ask the account owner to update the card.'}</>
            : <>{l.decision?.note ? `Reason: ${l.decision.note}. ` : ''}{l.direction === 'NEW' ? 'Nothing was charged. You can request a package again.' : 'Your package has not changed.'}</>}
        </p>
      </div>
      <button type="button" className="bill-x" onClick={() => setHidden(l.id)} aria-label="Dismiss">×</button>
    </div>
  );
}

/**
 * Top-up request (settings.topupNeedsApproval ON) — Wallet → Add credits.
 * req = GET /billing/topups pendingRequest (PENDING / APPROVED) · latest = sab se nayi TOPUP row (reject / fail batane ko)
 * onChanged = cancel / pay ke baad packs dobara parho
 */
export function TopupRequestNotice({ req, latest, canManage, onChanged, style }) {
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [hidden, setHidden] = useState('');
  const credits = (r) => `${Number(r?.topup?.credits || 0).toLocaleString('en-US')} credits`;

  if (req) {
    const approved = req.status === 'APPROVED';
    const cancel = async () => {
      if (!await confirmDialog(`Cancel the top-up request for ${credits(req)}?`)) return;
      setErr(''); setBusy('cancel');
      try { await cmpConnectApi.cancelPlanChange(req.id, { _silent: true }); await onChanged?.(); }
      catch (e) { setErr(e?.message || 'Could not cancel the request.'); }
      finally { setBusy(''); }
    };
    // Approve ke baad wahi pack dobara → 200 + url (link purana ho to naya)
    const pay = async () => {
      setErr(''); setBusy('pay');
      try {
        const res = await goToTopupCheckout(req.topup?.key);
        if (res?.approvalRequired) { setBusy(''); await onChanged?.(); }
      } catch (e) {
        if (req.checkoutUrl) { window.location.assign(req.checkoutUrl); return; }
        setErr(billingErrorText(e, 'Could not open the payment page.')); setBusy('');
      }
    };
    return (
      <div className={`bill-banner ${approved ? 'success' : 'info'}`} role="status" style={style} data-topup-request={req.status}>
        {approved ? <CheckCircle2 size={18} /> : <Clock size={18} />}
        <div>
          <b>{approved ? `CMP approved your top-up of ${credits(req)}.` : `Your top-up of ${credits(req)} is waiting for CMP to approve it.`}</b>
          <p>
            {req.topup?.priceAed != null ? `${fmtAed(req.topup.priceAed)} incl. VAT. ` : ''}
            {approved
              ? (canManage ? 'Pay now and the credits are added as soon as the payment goes through.' : 'The account owner can pay to add the credits.')
              : 'Once approved, the account owner gets a payment link by email and here. You can buy another pack after this one is finished.'}
          </p>
          {err && <p style={{ color: 'var(--cmp-danger)' }}>{err}</p>}
        </div>
        {canManage && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignSelf: 'center' }}>
            {approved && (
              <button type="button" className="btn btn-primary btn-sm" onClick={pay} disabled={!!busy}>
                {busy === 'pay' ? <Loader2 size={14} className="bill-spin" /> : <CreditCard size={14} />} Pay now
              </button>
            )}
            <button type="button" className="btn btn-outline btn-sm" onClick={cancel} disabled={!!busy}>
              {busy === 'cancel' && <Loader2 size={14} className="bill-spin" />} Cancel request
            </button>
          </div>
        )}
      </div>
    );
  }

  const l = latest;
  const recent = l && Date.now() - new Date(l.decision?.at || l.createdAt).getTime() < RECENT_MS;
  if (!l || !recent || hidden === l.id || !['FAILED', 'REJECTED'].includes(l.status)) return null;
  return (
    <div className="bill-banner danger" role="alert" style={style} data-topup-request={l.status}>
      <AlertTriangle size={18} />
      <div>
        <b>{l.status === 'REJECTED' ? `CMP did not approve the top-up of ${credits(l)}.` : `The top-up of ${credits(l)} could not be completed.`}</b>
        <p>{l.status === 'REJECTED' ? (l.decision?.note ? `Reason: ${l.decision.note}. ` : '') : (l.error ? `${l.error} ` : '')}Nothing was charged. You can request a pack again.</p>
      </div>
      <button type="button" className="bill-x" onClick={() => setHidden(l.id)} aria-label="Dismiss">×</button>
    </div>
  );
}
