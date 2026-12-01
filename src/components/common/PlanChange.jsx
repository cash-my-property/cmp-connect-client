import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowDown, ArrowUp, Clock, Loader2 } from 'lucide-react';
import { cmpConnectApi } from '../../services/cmpConnectApi';
import { fmtDate, periodLabel } from '../../utils/billing';
import '../../pages/wallet/billing.css';

// Plan change requests — GET /billing/plan-changes → { data, pending }
// pending (PENDING / APPROVED) ho to "Change package" band, card + Cancel dikhao.
// FAILED / REJECTED (pichhle 14 din, us ke baad koi APPLIED nahi) → ek dafa batao.
const RECENT_MS = 14 * 864e5;

export function usePlanChanges({ enabled = true } = {}) {
  const [state, setState] = useState({ loading: enabled, pending: null, latest: null, error: '' });
  const load = useCallback(async () => {
    if (!enabled) { setState({ loading: false, pending: null, latest: null, error: '' }); return; }
    try {
      const res = await cmpConnectApi.listPlanChanges({ _silent: true });
      const rows = Array.isArray(res?.data) ? res.data : [];
      const next = { loading: false, pending: res?.pending || null, latest: rows[0] || null, error: '' };
      setState(next);
      return next;
    } catch (err) {
      setState({ loading: false, pending: null, latest: null, error: err?.message || '' });
      return null;
    }
  }, [enabled]);
  useEffect(() => { load(); }, [load]);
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

/**
 * Pending / failed / rejected request ka card.
 * pc = usePlanChanges() · canManage = Owner (Cancel + card update) · onChanged = cancel ke baad
 */
export default function PlanChangeNotice({ pc, canManage, onChanged, style }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [hidden, setHidden] = useState('');
  const r = pc?.pending;

  if (r) {
    const Icon = r.direction === 'UPGRADE' ? ArrowUp : ArrowDown;
    const cancel = async () => {
      if (!window.confirm(`Cancel the request to change to ${planLabel(r.to)}?`)) return;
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
        <b>{l.status === 'FAILED' ? `The change to ${planLabel(l.to)} did not go through.` : `CMP did not approve the change to ${planLabel(l.to)}.`}</b>
        <p>
          {l.status === 'FAILED'
            ? <>{l.error || 'The card payment was declined.'} {canManage ? <>Update the card in <Link to="/billing">Billing</Link>, then request the change again.</> : 'Ask the account owner to update the card.'}</>
            : <>{l.decision?.note ? `Reason: ${l.decision.note}. ` : ''}Your package has not changed.</>}
        </p>
      </div>
      <button type="button" className="bill-x" onClick={() => setHidden(l.id)} aria-label="Dismiss">×</button>
    </div>
  );
}
