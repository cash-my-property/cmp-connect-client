import React, { useState, useEffect, useCallback, useRef } from 'react';
import { confirmDialog, toast } from '../../components/common/Feedback';
import { NavLink, useLocation } from 'react-router-dom';
import { useApp } from '../../context/AppContext';
import { cmpConnectApi } from '../../services/cmpConnectApi';
import { RT_RESYNC, useRealtime } from '../../services/realtime';
import { RefreshCw } from 'lucide-react';

const REG_STATUS_MAP = { PENDING: 'pending', APPROVED: 'approved', REJECTED: 'declined' };
const CHEQUE_STATUS_MAP = {
  NOT_RECEIVED: 'awaiting',
  RECEIVED: 'received',
  RETURN_READY: 'ready',
  RETURNED: 'returned',
  CASHED: 'cashed',
  BOUNCED: 'bounced'
};

// Backend ke allowed transitions — sirf yehi buttons dikhane hain
const LIVE_CHEQUE_ACTIONS = {
  NOT_RECEIVED: [{ action: 'RECEIVED', label: 'Mark cheque received', primary: true }],
  RECEIVED: [
    { action: 'RETURN_READY', label: 'Ready to return' },
    { action: 'RETURNED', label: 'Return cheque' },
    { action: 'CASHED', label: 'Cash cheque', confirm: 'Cash this security cheque?' },
    { action: 'BOUNCED', label: 'Mark bounced', confirm: 'Mark this cheque as bounced?' }
  ],
  RETURN_READY: [
    { action: 'RETURNED', label: 'Return cheque', primary: true },
    { action: 'RECEIVED', label: 'Keep holding' }
  ],
  RETURNED: [],
  CASHED: [{ action: 'BOUNCED', label: 'Mark bounced', confirm: 'Mark this cashed cheque as bounced?' }],
  BOUNCED: [{ action: 'RECEIVED', label: 'Mark received again' }]
};

const CHEQUE_ACTION_DONE = {
  RECEIVED: 'marked as received',
  RETURN_READY: 'marked ready to return',
  RETURNED: 'marked as returned',
  CASHED: 'marked as cashed',
  BOUNCED: 'marked as bounced'
};

// Filter chip → API query params (live mode me server-side filter)
const LIVE_FILTER_PARAMS = {
  pending: { status: 'PENDING' },
  approved: { status: 'APPROVED' },
  declined: { status: 'REJECTED' },
  // Cheque sirf APPROVED buyers ka hota hai — counts bhi sirf APPROVED ginte hain
  cheque_received: { status: 'APPROVED', chequeStatus: 'RECEIVED' },
  cheque_awaiting: { status: 'APPROVED', chequeStatus: 'NOT_RECEIVED' },
  cheque_returned: { status: 'APPROVED', chequeStatus: 'RETURNED' }
};

// /rto/cheques: GET /rto/cheques (sirf APPROVED buyers) — chip → chequeStatus
const CHEQUE_FILTERS = [
  { key: 'all', label: 'All', count: 'approved' },
  { key: 'NOT_RECEIVED', label: 'Awaiting cheque', count: 'chequeAwaiting' },
  { key: 'RECEIVED', label: 'Received', count: 'chequeReceived' },
  { key: 'RETURN_READY', label: 'Ready to return', count: 'chequeReady' },
  { key: 'RETURNED', label: 'Returned', count: 'chequeReturned' },
  { key: 'CASHED', label: 'Cashed', count: 'chequeCashed' },
  { key: 'BOUNCED', label: 'Bounced', count: 'chequeBouncedOnly' }
];

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const fmtDate = (d) => {
  if (!d) return null;
  const dt = new Date(d);
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString().slice(0, 10);
};

// Registration API row ko table ke row shape me map karo — koi fake value nahi
const mapRegistration = (reg) => {
  const rawCheque = reg.cheque?.status || 'NOT_RECEIVED';
  const chequeStatus = CHEQUE_STATUS_MAP[rawCheque] || 'awaiting';
  const chequeDate = fmtDate(reg.cheque?.updatedAt);
  const buyer = reg.buyer || {};
  return {
    id: reg.id,
    isLive: true,
    name: buyer.name || buyer.email || 'Buyer',
    buyerTag: reg.contractId || 'Registration',
    email: buyer.email || '',
    phone: '',
    propertyId: reg.property?.id || null,
    propertyTitle: reg.property?.title || '—',
    propertyRef: reg.property?.ref || '',
    propertyOpening: '',
    propertyStatus: '',
    latestOffer: '—',
    offersCount: 0,
    identityStatus: null,
    rawChequeStatus: rawCheque,
    chequeStatus,
    chequeSubText: chequeDate && ['returned', 'cashed', 'bounced', 'ready'].includes(chequeStatus) ? `on ${chequeDate}` : null,
    chequeNote: reg.cheque?.note || null,
    chequeUpdated: chequeDate,
    chequeAmount: '—',
    chequeAmountNum: 0,
    chequeNo: null,
    bank: null,
    documents: reg.documents || {},
    requestedTime: fmtDate(reg.signedAt || reg.createdAt),
    status: REG_STATUS_MAP[reg.status] || 'pending',
    rejectionReason: reg.rejectionReason || null,
    isReadyToReturn: rawCheque === 'RETURN_READY',
    isWinningBidder: false
  };
};

const LIVE_DOC_LINKS = [
  ['signedContract', 'Contract'],
  ['passport', 'Passport'],
  ['cheque', 'Cheque'],
  ['undertakingLetter', 'Undertaking']
];

// Company-wide 'ready to return' band (upar note dekho)
const ALLOW_COMPANY_WIDE_CHEQUE_RETURN = false;

export default function BiddersPage() {
  const { authToken, can } = useApp();
  // Wahi page teen raston par: /rto/offers, /rto/bidders, /rto/cheques (cheque ki nazar se)
  const isChequesPage = useLocation().pathname.startsWith('/rto/cheques');
  const token = authToken || (typeof localStorage !== 'undefined' ? localStorage.getItem('cmp_connect_auth_token') : null);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState('all');
  const [notice, setNotice] = useState(null);
  const [liveCounts, setLiveCounts] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [declineFor, setDeclineFor] = useState(null);
  const [declineReason, setDeclineReason] = useState('');
  const reqSeq = useRef(0);
  // Pages: 100 ek baar; "Load more" agle
  const PAGE = 100;
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);

  const canReview = typeof can === 'function' ? can('listings.approve') : true;
  const canManageCheques = typeof can === 'function' ? can('contracts.manage') : true;

  const fetchPage = useCallback((p) => (isChequesPage
    ? cmpConnectApi.listRtoCheques({ limit: PAGE, page: p, chequeStatus: CHEQUE_FILTERS.some((ch) => ch.key === filter && filter !== 'all') ? filter : undefined }, token)
    : cmpConnectApi.listRtoRegistrations({ limit: PAGE, page: p, ...(LIVE_FILTER_PARAMS[filter] || {}) }, token)), [isChequesPage, filter, token]);
  // Cheques API: registration status 'registration' field mein aata hai
  const mapRows = useCallback((res) => (Array.isArray(res?.data) ? res.data : []).map((r) => mapRegistration(isChequesPage ? { ...r, status: r.status || r.registration } : r)), [isChequesPage]);

  const fetchLiveOffers = useCallback(async () => {
    const seq = ++reqSeq.current;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetchPage(1);
      if (seq !== reqSeq.current) return; // purana response, ignore
      setRows(mapRows(res));
      setPage(1);
      setTotal(res?.pagination?.total ?? (Array.isArray(res?.data) ? res.data.length : 0));
      setLiveCounts(res?.counts || null);
    } catch (err) {
      if (seq !== reqSeq.current) return;
      setRows([]);
      setLiveCounts(null);
      setLoadError(err?.message || 'Could not load registrations.');
    } finally {
      if (seq === reqSeq.current) setLoading(false);
    }
  }, [fetchPage, mapRows]);

  const loadMore = async () => {
    const seq = reqSeq.current;
    setLoadingMore(true);
    try {
      const res = await fetchPage(page + 1);
      if (seq !== reqSeq.current) return;
      const more = mapRows(res);
      setRows((prev) => {
        const seen = new Set(prev.map((r) => String(r.id)));
        return [...prev, ...more.filter((r) => !seen.has(String(r.id)))];
      });
      setPage((p) => p + 1);
    } catch (err) {
      toast.error(err?.message || 'Could not load more.');
    } finally {
      setLoadingMore(false);
    }
  };

  // Raasta badla (offers ↔ cheques) → filter wapas 'all' (dono ke chips alag hain)
  useEffect(() => { setFilter('all'); }, [isChequesPage]);

  useEffect(() => {
    fetchLiveOffers();
  }, [fetchLiveOffers]);
  // Real-time: registration / cheque ka status badla (kisi aur ne ya CMP ne) → list dobara
  useRealtime(['rto:status', RT_RESYNC], (p) => { if (!p || p.kind === 'REGISTRATION' || p.kind === 'CHEQUE' || p.propertyId) fetchLiveOffers(); });

  // Ek jaisa feedback: app ka toast
  const showNotice = (msg, tone = 'info') => {
    if (!msg) return;
    (tone === 'error' ? toast.error : tone === 'success' ? toast.success : toast.info)(String(msg));
  };

  // Live action ka common wrapper — busy state, feedback, refresh
  const runLiveAction = async (rowId, fn, successMsg) => {
    setBusyId(rowId);
    try {
      await fn();
      showNotice(successMsg);
      await fetchLiveOffers();
    } catch (err) {
      showNotice(err?.message || 'Action failed. Please try again.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleLiveApprove = (row) =>
    runLiveAction(row.id, () => cmpConnectApi.approveRtoRegistration(row.id, token), `Registration for ${row.name} approved.`);

  const handleLiveDeclineSubmit = (row) => {
    const reason = declineReason.trim();
    if (reason.length < 3) {
      showNotice('Please enter a decline reason (at least 3 characters).', 'error');
      return;
    }
    setDeclineFor(null);
    setDeclineReason('');
    runLiveAction(row.id, () => cmpConnectApi.declineRtoRegistration(row.id, reason, token), `Registration for ${row.name} declined.`);
  };

  const handleLiveCheque = async (row, opt) => {
    if (opt.confirm && !await confirmDialog(`${opt.confirm} (${row.name})`)) return;
    runLiveAction(
      row.id,
      () => (isChequesPage ? cmpConnectApi.setRtoCheque(row.id, opt.action, undefined, token) : cmpConnectApi.rtoChequeAction(row.id, opt.action, undefined, token)),
      `Cheque for ${row.name} ${CHEQUE_ACTION_DONE[opt.action] || 'updated'}.`
    );
  };

  // Winner info API me nahi hai — saare RECEIVED cheques ko ready-to-return karo (confirm ke baad)
  const handleLiveBulkReady = async () => {
    setBulkBusy(true);
    try {
      const res = isChequesPage
        ? await cmpConnectApi.listRtoCheques({ chequeStatus: 'RECEIVED', limit: 100, page: 1 }, token)
        : await cmpConnectApi.listRtoRegistrations({ status: 'APPROVED', chequeStatus: 'RECEIVED', limit: 100, page: 1 }, token);
      // Sirf approved buyers ke cheques (pending / declined par cheque action nahi)
      const ids = (Array.isArray(res?.data) ? res.data : [])
        .filter((r) => !r.status || r.status === 'APPROVED' || r.registration === 'APPROVED')
        .map((r) => r.id).filter(Boolean);
      if (ids.length === 0) {
        showNotice('No held cheques to mark ready for return.');
        return;
      }
      if (!await confirmDialog(`Mark ${ids.length} held cheque${ids.length === 1 ? '' : 's'} as ready to return?`)) return;
      const out = isChequesPage ? await cmpConnectApi.rtoChequesBulkReady(ids, token) : await cmpConnectApi.rtoChequeBulkReturnReady(ids, token);
      const updated = out?.data?.updated ?? 0;
      const skipped = out?.data?.skipped ?? 0;
      showNotice(`${updated} updated, ${skipped} skipped.`);
      await fetchLiveOffers();
    } catch (err) {
      showNotice(err?.message || 'Bulk update failed.', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  // Server-side filter already laga hai (LIVE_FILTER_PARAMS)
  const filteredRows = rows;

  // Counts API se (filter se independent)
  const ls = liveCounts?.statuses || {};
  const lc = liveCounts?.cheques || {};
  const counts = {
    all: (ls.PENDING || 0) + (ls.APPROVED || 0) + (ls.REJECTED || 0),
    pending: ls.PENDING || 0,
    approved: ls.APPROVED || 0,
    declined: ls.REJECTED || 0,
    chequeAwaiting: lc.NOT_RECEIVED || 0,
    chequeReceived: lc.RECEIVED || 0,
    chequeReady: lc.RETURN_READY || 0,
    chequeReturned: lc.RETURNED || 0,
    chequeBounced: (lc.BOUNCED || 0) + (lc.CASHED || 0),
    chequeCashed: lc.CASHED || 0,
    chequeBouncedOnly: lc.BOUNCED || 0
  };

  const renderIdentity = (status) => {
    if (!status) return <span className="faint">—</span>; // live API identity nahi deta
    if (status === 'verified') {
      return (
        <span style={{ whiteSpace: 'nowrap', fontSize: '13px', fontWeight: 600, color: 'var(--cmp-success)' }}>
          ✓ Verified
        </span>
      );
    }
    if (status === 'checking') {
      return (
        <span style={{ whiteSpace: 'nowrap', fontSize: '13px', fontWeight: 600, color: 'var(--cmp-text-muted)' }}>
          … Checking
        </span>
      );
    }
    return (
      <span style={{ whiteSpace: 'nowrap', fontSize: '13px', fontWeight: 600, color: 'var(--cmp-danger)' }}>
        ✕ Failed
      </span>
    );
  };

  const renderChequeBadge = (row) => {
    const st = row.chequeStatus;
    if (st === 'received') {
      return <span className="badge badge-brand">Cheque received</span>;
    }
    if (st === 'awaiting') {
      return <span className="badge badge-accent">Awaiting cheque</span>;
    }
    if (st === 'ready') {
      return (
        <div>
          <span className="badge badge-accent">Ready to return</span>
          {row.chequeSubText && (
            <span className="faint" style={{ display: 'block', fontSize: '11.5px', marginTop: '3px' }}>
              {row.chequeSubText}
            </span>
          )}
        </div>
      );
    }
    if (st === 'returned') {
      return (
        <div>
          <span className="badge badge-neutral">Cheque returned</span>
          {row.chequeSubText && (
            <span className="faint" style={{ display: 'block', fontSize: '11.5px', marginTop: '3px' }}>
              {row.chequeSubText}
            </span>
          )}
        </div>
      );
    }
    if (st === 'cashed') {
      return (
        <div>
          <span className="badge badge-accent">Cashed</span>
          {row.chequeSubText && (
            <span className="faint" style={{ display: 'block', fontSize: '11.5px', marginTop: '3px' }}>
              {row.chequeSubText}
            </span>
          )}
        </div>
      );
    }
    return (
      <div>
        <span className="badge badge-neutral">Bounced</span>
        {row.chequeSubText && (
          <span className="faint" style={{ display: 'block', fontSize: '11.5px', marginTop: '3px' }}>
            {row.chequeSubText}
          </span>
        )}
      </div>
    );
  };

  // Live row ke actions — permission + backend transitions ke hisaab se
  const renderLiveActions = (row) => {
    const busy = busyId === row.id;
    // Cheque sirf approved registration par — pending / declined par koi cheque button nahi
    const chequeOpts = canManageCheques && row.status === 'approved' ? (LIVE_CHEQUE_ACTIONS[row.rawChequeStatus] || []) : [];
    const showReview = canReview && row.status === 'pending';

    if (declineFor === row.id) {
      return (
        <div className="row" style={{ gap: '6px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <input
            type="text"
            placeholder="Reason for declining"
            value={declineReason}
            onChange={(e) => setDeclineReason(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleLiveDeclineSubmit(row); }}
            style={{ fontSize: '12.5px', padding: '5px 8px', minWidth: '170px' }}
            autoFocus
          />
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy || declineReason.trim().length < 3}
            onClick={() => handleLiveDeclineSubmit(row)}
          >
            Confirm decline
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => { setDeclineFor(null); setDeclineReason(''); }}
          >
            Cancel
          </button>
        </div>
      );
    }

    return (
      <div className="row" style={{ gap: '6px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        {busy && <span className="faint" style={{ fontSize: '12px' }}>Saving…</span>}

        {showReview && (
          <>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busy}
              onClick={() => handleLiveApprove(row)}
            >
              Approve
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={busy}
              onClick={() => { setDeclineFor(row.id); setDeclineReason(''); }}
            >
              Decline
            </button>
          </>
        )}

        {chequeOpts.map((opt) => (
          <button
            key={opt.action}
            type="button"
            className={`btn ${opt.primary ? 'btn-outline' : 'btn-ghost'} btn-sm`}
            disabled={busy}
            onClick={() => handleLiveCheque(row, opt)}
          >
            {opt.label}
          </button>
        ))}

        {!busy && !showReview && chequeOpts.length === 0 && (
          <span className="faint" style={{ fontSize: '12px' }}>
            {row.status === 'declined' ? 'Access blocked' : '—'}
          </span>
        )}
      </div>
    );
  };

  return (
    <div>
      {/* Title */}
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 style={{ fontSize: '26px' }}>{isChequesPage ? 'Deposit cheques' : 'Offers'}</h1>
          <p className="muted" style={{ margin: '6px 0 0', fontSize: '14px', maxWidth: '820px' }}>
            {isChequesPage
              ? '10% security deposit cheques from approved buyers: receive, hold, return, cash or mark bounced.'
              : 'Registered buyers, live offer activity, identity verification, and 10% security deposit cheques in one unified view.'}
          </p>
        </div>

        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={fetchLiveOffers}
          disabled={loading}
        >
          <RefreshCw size={14} />
          <span>{loading ? 'Refreshing…' : 'Refresh'}</span>
        </button>
      </div>

      {notice && (
        <div
          className="card"
          style={{
            padding: '12px 16px',
            marginBottom: '16px',
            background: notice.tone === 'error' ? 'var(--cmp-danger-subtle, var(--cmp-brand-subtle))' : 'var(--cmp-brand-subtle)',
            borderColor: notice.tone === 'error' ? 'var(--cmp-danger)' : 'var(--cmp-brand-border)',
            color: notice.tone === 'error' ? 'var(--cmp-danger)' : 'var(--cmp-brand)',
            fontSize: '13.5px',
            fontWeight: 600
          }}
        >
          {notice.msg}
        </div>
      )}

      {loadError && (
        <div className="card" style={{ padding: '12px 16px', marginBottom: '16px', borderColor: 'var(--cmp-danger)', color: 'var(--cmp-danger)', fontSize: '13.5px', fontWeight: 600 }}>
          Could not load registrations: {loadError}
        </div>
      )}

      {/* 4 Merged Stat Cards (Registrations + Security Cheques) */}
      <div className="stat-grid" style={{ marginBottom: '24px' }}>
        <div className="card" style={{ padding: '18px' }}>
          <p className="faint" style={{ margin: 0, fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 700 }}>
            Registered buyers
          </p>
          <p style={{ margin: '8px 0 0', fontSize: '26px', fontWeight: 700, color: 'var(--cmp-brand)' }}>
            {/* Live: bada number = kul registrations (pehle approved dikhta tha, "0 … 1 total" confusing tha) */}
            {counts.all}
          </p>
          <p className="faint" style={{ margin: '4px 0 0', fontSize: '12px' }}>
            {`${counts.approved} approved · ${counts.pending} pending review`}
          </p>
        </div>

        <div className="card" style={{ padding: '18px' }}>
          <p className="faint" style={{ margin: 0, fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 700 }}>
            Cheques held now
          </p>
          <p style={{ margin: '8px 0 0', fontSize: '26px', fontWeight: 700, color: 'var(--cmp-brand)' }}>
            {plural(counts.chequeReceived, 'cheque')}
          </p>
          <p className="faint" style={{ margin: '4px 0 0', fontSize: '12px' }}>
            security cheques in vault
          </p>
        </div>

        <div className="card" style={{ padding: '18px' }}>
          <p className="faint" style={{ margin: 0, fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 700 }}>
            Ready to return
          </p>
          <p style={{ margin: '8px 0 0', fontSize: '26px', fontWeight: 700, color: 'var(--cmp-brand)' }}>
            {plural(counts.chequeReady, 'cheque')}
          </p>
          <p className="faint" style={{ margin: '4px 0 0', fontSize: '12px' }}>
            marked ready to return
          </p>
        </div>

        <div className="card" style={{ padding: '18px' }}>
          <p className="faint" style={{ margin: 0, fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 700 }}>
            Awaiting cheque
          </p>
          <p style={{ margin: '8px 0 0', fontSize: '26px', fontWeight: 700, color: 'var(--cmp-brand)' }}>
            {plural(counts.chequeAwaiting, 'cheque')}
          </p>
          <p className="faint" style={{ margin: '4px 0 0', fontSize: '12px' }}>
            buyers yet to lodge
          </p>
        </div>
      </div>

      {/* Unified Filter Chips & Batch Action */}
      <div className="row chip-filters" style={{ gap: '8px', flexWrap: 'wrap', marginBottom: '14px', alignItems: 'center' }}>
        {isChequesPage ? (
          CHEQUE_FILTERS.map((ch) => (
            <button key={ch.key} type="button" className="chip" aria-pressed={filter === ch.key} onClick={() => setFilter(ch.key)}>
              {ch.label} ({counts[ch.count]})
            </button>
          ))
        ) : (
        <>
        <button
          type="button"
          className="chip"
          aria-pressed={filter === 'all'}
          onClick={() => setFilter('all')}
        >
          All ({counts.all})
        </button>
        <button
          type="button"
          className="chip"
          aria-pressed={filter === 'pending'}
          onClick={() => setFilter('pending')}
        >
          Pending review ({counts.pending})
        </button>
        <button
          type="button"
          className="chip"
          aria-pressed={filter === 'approved'}
          onClick={() => setFilter('approved')}
        >
          Approved ({counts.approved})
        </button>
        <button
          type="button"
          className="chip"
          aria-pressed={filter === 'cheque_received'}
          onClick={() => setFilter('cheque_received')}
        >
          Cheque received ({counts.chequeReceived})
        </button>
        <button
          type="button"
          className="chip"
          aria-pressed={filter === 'cheque_awaiting'}
          onClick={() => setFilter('cheque_awaiting')}
        >
          Awaiting cheque ({counts.chequeAwaiting})
        </button>
        <button
          type="button"
          className="chip"
          aria-pressed={filter === 'cheque_returned'}
          onClick={() => setFilter('cheque_returned')}
        >
          Returned ({counts.chequeReturned})
        </button>
        <button
          type="button"
          className="chip"
          aria-pressed={filter === 'declined'}
          onClick={() => setFilter('declined')}
        >
          Declined ({counts.declined})
        </button>
        </>
        )}

        {/* Band: API na auction ki halat deta hai na winner — company ke SAARE held cheques (live auctions aur jeetne wale ka bhi) wapsi par lag jate.
            Backend property-wise + auction khatam hone ki shart de to dobara kholo. Har row ka apna action chalta hai. */}
        {ALLOW_COMPANY_WIDE_CHEQUE_RETURN && canManageCheques && counts.chequeReceived > 0 && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            style={{ marginInlineStart: 'auto' }}
            onClick={handleLiveBulkReady}
            disabled={bulkBusy || loading}
          >
            {bulkBusy ? 'Updating…' : `Mark all held ready to return (${counts.chequeReceived})`}
          </button>
        )}

      </div>

      {/* Merged Bidders + Cheques + Offers Table */}
      <div className="card table-scroll">
        <table className="data">
          <thead>
            <tr>
              <th>Buyer</th>
              <th>Property</th>
              <th>Latest offer</th>
              <th>Identity</th>
              <th>10% Security cheque</th>
              <th>Cheque details</th>
              <th>Status</th>
              <th style={{ textAlign: 'end' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredRows.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ textAlign: 'center', padding: '36px' }} className="muted">
                  No buyer offers or security cheques found for this filter.
                </td>
              </tr>
            ) : (
              filteredRows.map((row) => {
                return (
                  <tr key={row.id}>
                    {/* Buyer / Bidder */}
                    <td style={{ minWidth: '190px' }}>
                      <span style={{ fontWeight: 600 }}>{row.name}</span>{' '}
                      <span className="faint" style={{ fontSize: '12px' }}>· {row.buyerTag}</span>
                      <span className="faint" style={{ display: 'block', fontSize: '12px' }}>
                        {row.email}{row.phone ? ` · ${row.phone}` : ''}
                      </span>
                      {row.requestedTime && (
                        <span className="faint" style={{ display: 'block', fontSize: '11px', marginTop: '2px' }}>
                          {row.isLive ? 'Submitted' : 'Requested'} {row.requestedTime}
                        </span>
                      )}
                      {row.isLive && LIVE_DOC_LINKS.some(([k]) => row.documents?.[k]) && (
                        <span className="row" style={{ gap: '8px', flexWrap: 'wrap', fontSize: '11.5px', marginTop: '3px' }}>
                          {LIVE_DOC_LINKS.filter(([k]) => row.documents?.[k]).map(([k, label]) => (
                            <a
                              key={k}
                              href={row.documents[k]}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ color: 'var(--cmp-brand)', fontWeight: 600 }}
                            >
                              View {label}
                            </a>
                          ))}
                        </span>
                      )}
                    </td>

                    {/* Property */}
                    <td style={{ minWidth: '200px' }}>
                      {row.propertyId || row.propertyRef ? (
                        <NavLink
                          to={`/rto/${row.propertyId || row.propertyRef}`}
                          style={{ fontSize: '13px', fontWeight: 600, color: 'var(--cmp-brand)', textDecoration: 'none' }}
                        >
                          {row.propertyTitle}
                        </NavLink>
                      ) : (
                        <span className="faint">{row.propertyTitle}</span>
                      )}
                      {(row.propertyRef || row.propertyOpening) && (
                        <span className="faint" style={{ display: 'block', fontSize: '12px' }}>
                          {[row.propertyRef, row.propertyOpening].filter(Boolean).join(' · ')}
                        </span>
                      )}
                      {row.propertyStatus && (
                      <span className="row" style={{ gap: '6px', fontSize: '12.5px', whiteSpace: 'nowrap', marginTop: '2px' }}>
                        <span
                          aria-hidden="true"
                          style={{
                            width: '8px',
                            height: '8px',
                            borderRadius: '50%',
                            background: row.propertyStatusColor,
                            flexShrink: 0
                          }}
                        />
                        {row.propertyStatus}
                      </span>
                      )}
                    </td>

                    {/* Latest Offer */}
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <span style={{ fontWeight: 700, fontSize: '13.5px', color: row.latestOffer !== '—' ? 'var(--cmp-brand)' : 'inherit' }}>
                        {row.latestOffer || '—'}
                      </span>
                      {row.offersCount > 0 && (
                        <span className="faint" style={{ display: 'block', fontSize: '11.5px' }}>
                          {row.offersCount} {row.offersCount === 1 ? 'offer' : 'offers'} placed
                        </span>
                      )}
                    </td>

                    {/* Identity */}
                    <td>{renderIdentity(row.identityStatus)}</td>

                    {/* 10% Security Cheque Amount & Status */}
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <div style={{ fontWeight: 700, fontSize: '13.5px', fontVariantNumeric: 'tabular-nums' }}>
                        {row.chequeAmount}
                      </div>
                      <div style={{ marginTop: '4px' }}>
                        {renderChequeBadge(row)}
                      </div>
                    </td>

                    {/* Cheque No / Bank / Received Date */}
                    <td style={{ whiteSpace: 'nowrap', fontSize: '12.5px' }}>
                      {row.isLive ? (
                        // Live API me cheque no/bank nahi hai — sirf note + last update
                        <>
                          <span className="faint">—</span>
                          {row.chequeNote && (
                            <span className="faint" style={{ display: 'block', fontSize: '12px', whiteSpace: 'normal', maxWidth: '200px' }}>
                              {row.chequeNote}
                            </span>
                          )}
                          {row.chequeUpdated && (
                            <span className="faint" style={{ display: 'block', fontSize: '11px' }}>
                              Updated: {row.chequeUpdated}
                            </span>
                          )}
                        </>
                      ) : row.chequeNo ? (
                        <>
                          <span style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{row.chequeNo}</span>
                          <span className="faint" style={{ display: 'block', fontSize: '12px' }}>
                            {row.bank}
                          </span>
                          <span className="faint" style={{ display: 'block', fontSize: '11px' }}>
                            Received: {row.receivedDate}
                          </span>
                        </>
                      ) : (
                        <span className="faint">Not yet received</span>
                      )}
                    </td>

                    {/* Registration Status */}
                    <td style={{ fontSize: '13px', whiteSpace: 'nowrap' }}>
                      {row.status === 'pending' && <span className="badge badge-accent">Pending</span>}
                      {row.status === 'approved' && <span className="badge badge-brand">Approved</span>}
                      {row.status === 'declined' && <span className="badge badge-neutral">Declined</span>}
                      {row.isLive && row.status === 'declined' && row.rejectionReason && (
                        <span className="faint" style={{ display: 'block', fontSize: '11.5px', marginTop: '3px', whiteSpace: 'normal', maxWidth: '180px' }}>
                          {row.rejectionReason}
                        </span>
                      )}
                    </td>

                    {/* Combined Actions */}
                    <td style={{ minWidth: '230px' }}>
                      {renderLiveActions(row)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {!loading && !loadError && rows.length < total && (
        <div className="row" style={{ justifyContent: 'center', marginTop: '14px', gap: '10px' }}>
          <span className="faint" style={{ fontSize: '12.5px' }}>Showing {rows.length} of {total}</span>
          <button type="button" className="btn btn-outline btn-sm" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? 'Loading…' : 'Load more'}
          </button>
        </div>
      )}
    </div>
  );
}
