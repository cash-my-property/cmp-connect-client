import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { confirmDialog } from '../../components/common/Feedback';
import { Link, useLocation } from 'react-router-dom';
import { Coins, Plus, RotateCcw, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { cmpConnectApi } from '../../services/cmpConnectApi';
import useWallet from './useWallet';
import CreditCalculatorModal from './CreditCalculatorModal';
import { RETURN_STATUS, pillStyle, ledgerTitle, ledgerDetail, fmtDateTime, billingErrorText } from '../../utils/billing';

// Wallet → Refunds: credit return requests (GET/POST /billing/refunds, POST /billing/refunds/:id/cancel).
// Company kehti hai "ye credits wapas do" — CMP admin approve/reject karta hai; approve par wallet mein wapas.
const TABS = [
  { key: '', label: 'All' },
  { key: 'PENDING', label: 'Pending' },
  { key: 'APPROVED', label: 'Approved' },
  { key: 'REJECTED', label: 'Rejected' },
  { key: 'CANCELLED', label: 'Cancelled' }
];

export default function RefundsPage() {
  const { can, walletBalance } = useApp();
  const location = useLocation();
  const canRequest = can('credits.return_request');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [state, setState] = useState({ loading: canRequest, error: '', rows: [], counts: {}, pages: 1 });
  const [form, setForm] = useState(() => (location.state?.ledgerEntryId ? { ledgerEntryId: location.state.ledgerEntryId, ledgerEntry: location.state.ledgerEntry || null } : null));
  const [notice, setNotice] = useState(null);
  const [cancelling, setCancelling] = useState('');
  const [calcOpen, setCalcOpen] = useState(false);

  const load = useCallback(async () => {
    if (!canRequest) return;
    setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const res = await cmpConnectApi.listCreditReturns({ status: status || undefined, page, limit: 20 }, { _silent: true });
      setState({ loading: false, error: '', rows: res?.data || [], counts: res?.counts || {}, pages: res?.pagination?.pages || 1 });
    } catch (err) {
      setState((s) => ({ ...s, loading: false, error: err?.message || 'Could not load your requests.' }));
    }
  }, [canRequest, status, page]);

  useEffect(() => { load(); }, [load]);

  const total = Object.values(state.counts || {}).reduce((a, b) => a + (Number(b) || 0), 0);

  const onCancel = async (r) => {
    if (!await confirmDialog(`Cancel your request for ${r.credits.toLocaleString('en-US')} credits?`)) return;
    setCancelling(r.id);
    try {
      await cmpConnectApi.cancelCreditReturn(r.id);
      setNotice({ tone: 'success', text: 'Request cancelled.' });
      load();
    } catch (err) {
      setNotice({ tone: 'danger', text: billingErrorText(err, 'Could not cancel the request.') });
    } finally {
      setCancelling('');
    }
  };

  return (
    <div>
      <div className="wal-head">
        <div>
          <h1 style={{ fontSize: '22px', letterSpacing: '-0.02em' }}>Refunds</h1>
          <p className="muted" style={{ margin: '4px 0 0', fontSize: '13.5px' }}>
            Ask CMP to return credits for a charge that went wrong, for example a listing refused by moderation or a placement that did not show.
          </p>
        </div>
        <div className="row" style={{ gap: '8px', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setCalcOpen(true)}>
            <Coins size={16} />
            <span>Calculate credits</span>
          </button>
          <Link to="/wallet" className="btn btn-outline btn-sm">
            <Plus size={16} />
            <span>Add credits</span>
          </Link>
          {canRequest && (
            <button type="button" className="btn btn-accent btn-sm" onClick={() => setForm({})}>
              <RotateCcw size={16} />
              <span>Request credit return</span>
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div className={`bill-banner ${notice.tone === 'danger' ? 'danger' : 'success'}`} role="status" style={{ marginBottom: '14px' }}>
          <span>{notice.text}</span>
          <button type="button" className="icon-button" onClick={() => setNotice(null)} aria-label="Dismiss"><X size={14} /></button>
        </div>
      )}

      {!canRequest ? (
        <EmptyState title="You can't request credit returns" text="Ask your company owner to give your role the “Request credit returns” permission." />
      ) : (
        <>
          <div className="row chip-filters" role="tablist" aria-label="Request status" style={{ gap: '6px', flexWrap: 'wrap', marginBottom: '14px' }}>
            {TABS.map((t) => {
              const n = t.key ? state.counts?.[t.key] || 0 : total;
              const on = status === t.key;
              return (
                <button
                  key={t.key || 'all'}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  className={`btn btn-sm ${on ? 'btn-primary' : 'btn-outline'}`}
                  onClick={() => { setStatus(t.key); setPage(1); }}
                >
                  {t.label} <span style={{ opacity: 0.75 }}>({n})</span>
                </button>
              );
            })}
          </div>

          {state.error ? (
            <div className="card" style={{ padding: '18px', color: 'var(--cmp-danger)' }}>
              {state.error} <button type="button" className="btn btn-outline btn-sm" onClick={load} style={{ marginLeft: '8px' }}>Try again</button>
            </div>
          ) : state.loading && !state.rows.length ? (
            <div className="card skeleton wal-skel" aria-busy="true" />
          ) : !state.rows.length ? (
            <EmptyState
              title={status ? `No ${RETURN_STATUS[status]?.label.toLowerCase()} requests` : 'No credit return requests yet'}
              text="If credits were taken for a listing that was refused, unpublished soon after going live, or a placement that did not show, send a request and CMP will review it."
              action={!status && <button type="button" className="btn btn-primary btn-sm" onClick={() => setForm({})}>Request credit return</button>}
            />
          ) : (
            <div className="card wal-table-card">
              <div className="wal-table-wrap">
                <table className="wal-table">
                  <thead>
                    <tr>
                      <th>Requested</th>
                      <th>For</th>
                      <th>Reason</th>
                      <th className="num">Credits</th>
                      <th>Status</th>
                      <th aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {state.rows.map((r) => {
                      const st = RETURN_STATUS[r.status] || RETURN_STATUS.PENDING;
                      return (
                        <tr key={r.id}>
                          <td className="wal-date">
                            {fmtDateTime(r.createdAt)}
                            {r.requestedBy?.name && <div className="wal-act-detail">by {r.requestedBy.name}</div>}
                          </td>
                          <td>
                            {r.listing?.reference ? (
                              <Link to={`/properties/${r.listing.id}/edit`} style={{ color: 'var(--cmp-brand)', fontWeight: 600 }}>{r.listing.reference}</Link>
                            ) : (
                              <span className="muted">General</span>
                            )}
                            {r.chargedCredits != null && <div className="wal-act-detail">{r.chargedCredits.toLocaleString('en-US')} credits charged</div>}
                          </td>
                          <td style={{ maxWidth: '320px' }}>
                            {r.reason}
                            {r.decision?.note && <div className="wal-act-detail">CMP: {r.decision.note}</div>}
                          </td>
                          <td className="num">
                            <strong>{r.credits.toLocaleString('en-US')}</strong>
                            {r.status === 'APPROVED' && r.decision?.creditsReturned != null && r.decision.creditsReturned !== r.credits && (
                              <div className="wal-act-detail">{r.decision.creditsReturned.toLocaleString('en-US')} returned</div>
                            )}
                          </td>
                          <td>
                            <span style={pillStyle(st.tone)}>{st.label}</span>
                            {r.decision?.at && <div className="wal-act-detail">{fmtDateTime(r.decision.at)}</div>}
                          </td>
                          <td className="num">
                            {r.status === 'PENDING' && (
                              <button type="button" className="btn btn-outline btn-sm" disabled={cancelling === r.id} onClick={() => onCancel(r)}>
                                {cancelling === r.id ? 'Cancelling…' : 'Cancel'}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {state.pages > 1 && (
            <div className="row" style={{ justifyContent: 'flex-end', gap: '8px', marginTop: '12px' }}>
              <button type="button" className="btn btn-outline btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
              <span className="muted" style={{ fontSize: '13px', alignSelf: 'center' }}>Page {page} of {state.pages}</span>
              <button type="button" className="btn btn-outline btn-sm" disabled={page >= state.pages} onClick={() => setPage(page + 1)}>Next</button>
            </div>
          )}
        </>
      )}

      {form && (
        <ReturnRequestModal
          initialEntryId={form.ledgerEntryId || ''}
          initialEntry={form.ledgerEntry || null}
          onClose={() => setForm(null)}
          onDone={() => {
            setForm(null);
            setNotice({ tone: 'success', text: 'Request sent to CMP. You will get an email when it is decided.' });
            setStatus('');
            setPage(1);
            load();
          }}
        />
      )}
      {calcOpen && <CreditCalculatorModal balance={walletBalance} onClose={() => setCalcOpen(false)} />}
    </div>
  );
}

function EmptyState({ title, text, action }) {
  return (
    <div style={{ display: 'grid', placeItems: 'center', textAlign: 'center', padding: '48px 16px', gap: '12px' }}>
      <svg width="150" height="150" viewBox="0 0 170 170" aria-hidden="true">
        <circle cx="85" cy="85" r="82" fill="var(--cmp-surface-sunken)" />
        <g fill="none" stroke="var(--cmp-text-faint)" strokeWidth="3" strokeLinejoin="round">
          <path d="M40 120V78l35-28 35 28v42z" />
          <path d="M65 120V96h20v24" />
          <path d="M118 70l8-14 10 4-8 14z" fill="var(--cmp-accent-subtle)" />
        </g>
      </svg>
      <h2 style={{ fontSize: '19px' }}>{title}</h2>
      <p className="muted" style={{ margin: 0, maxWidth: '520px', fontSize: '14px' }}>{text}</p>
      {action}
    </div>
  );
}

// Naya request: kis kharch par (wallet ki DEDUCT entry), kitne credits, kyun
function ReturnRequestModal({ initialEntryId, initialEntry = null, onClose, onDone }) {
  const wallet = useWallet({ page: 1, limit: 100 });
  const charges = useMemo(
    () => {
      const list = (wallet.data?.history || []).filter((e) => e.type === 'DEDUCT');
      // Purani charge (pichli 100 se bahar) se aaye → wahi entry list mein daal do, link na toote
      if (initialEntry?.id && initialEntry.type === 'DEDUCT' && !list.some((e) => String(e.id) === String(initialEntry.id))) return [...list, initialEntry];
      return list;
    },
    [wallet.data, initialEntry]
  );
  const [entryId, setEntryId] = useState(initialEntryId);
  const entry = charges.find((e) => String(e.id) === String(entryId)) || null;
  // Entry list mein na mile (purani, details bhi nahi) — phir bhi id bhejo; backend khud cap check karta hai
  const linkedId = entry?.id || (entryId && !wallet.loading ? entryId : '');
  const max = entry ? Math.abs(Number(entry.credits) || 0) : null;
  const [credits, setCredits] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { if (entry && !credits) setCredits(String(max)); }, [entry]); // eslint-disable-line react-hooks/exhaustive-deps

  const n = Number(credits);
  const valid = Number.isInteger(n) && n >= 1 && (max == null || n <= max) && reason.trim().length >= 5;

  const submit = async (e) => {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    setError('');
    try {
      await cmpConnectApi.createCreditReturn({ credits: n, reason: reason.trim(), ...(linkedId ? { ledgerEntryId: linkedId } : {}) });
      onDone();
    } catch (err) {
      setError(billingErrorText(err, 'Could not send the request.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'var(--cmp-overlay)', zIndex: 100, display: 'grid', placeItems: 'center', padding: '16px' }} onClick={onClose}>
      <form
        className="card"
        role="dialog"
        aria-modal="true"
        aria-label="Request credit return"
        style={{ width: 'min(520px, 100%)', padding: '24px', position: 'relative', maxHeight: '90vh', overflowY: 'auto' }}
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
      >
        <button type="button" className="icon-button" style={{ position: 'absolute', top: '14px', right: '14px' }} onClick={onClose} aria-label="Close">
          <X size={18} />
        </button>
        <h2 style={{ fontSize: '18px', marginBottom: '6px' }}>Request credit return</h2>
        <p className="muted" style={{ fontSize: '13.5px', margin: '0 0 16px' }}>
          CMP reviews every request. Approved credits go back to your wallet.
        </p>

        <div className="field">
          <label htmlFor="ret-entry">Which charge?</label>
          <select id="ret-entry" value={entryId} onChange={(e) => { setEntryId(e.target.value); setCredits(''); }} disabled={wallet.loading}>
            <option value="">{wallet.loading ? 'Loading your charges…' : 'Not linked to one charge'}</option>
            {linkedId && !entry && <option value={linkedId}>The charge you picked in Activity</option>}
            {charges.map((c) => (
              <option key={c.id} value={c.id}>
                {fmtDateTime(c.at)} · {ledgerTitle(c)} · {Math.abs(c.credits).toLocaleString('en-US')} credits{ledgerDetail(c) ? ` · ${ledgerDetail(c)}` : ''}
              </option>
            ))}
          </select>
          {wallet.error && <p style={{ margin: '4px 0 0', fontSize: '12.5px', color: 'var(--cmp-danger)' }}>{wallet.error}</p>}
        </div>

        <div className="field">
          <label htmlFor="ret-credits">Credits to return *</label>
          <input
            id="ret-credits"
            inputMode="numeric"
            value={credits}
            onChange={(e) => setCredits(e.target.value.replace(/\D/g, '').slice(0, 8))}
            placeholder={max != null ? `Up to ${max.toLocaleString('en-US')}` : 'Number of credits'}
            required
          />
          {max != null && n > max && (
            <p style={{ margin: '4px 0 0', fontSize: '12.5px', color: 'var(--cmp-danger)' }}>This charge was {max.toLocaleString('en-US')} credits.</p>
          )}
        </div>

        <div className="field">
          <label htmlFor="ret-reason">Why should these credits come back? *</label>
          <textarea
            id="ret-reason"
            rows={4}
            maxLength={1000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="For example: the listing was refused by moderation the same day."
            required
          />
          <p className="faint" style={{ margin: '4px 0 0', fontSize: '12px' }}>At least 5 characters.</p>
        </div>

        {error && <p role="alert" style={{ margin: '0 0 12px', fontSize: '13px', color: 'var(--cmp-danger)' }}>{error}</p>}

        <div className="row" style={{ gap: '10px', justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-outline btn-sm" onClick={onClose}>Close</button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={!valid || busy}>{busy ? 'Sending…' : 'Send request'}</button>
        </div>
      </form>
    </div>
  );
}
