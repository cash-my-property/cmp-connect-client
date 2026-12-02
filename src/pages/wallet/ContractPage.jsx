import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { SkeletonTable } from '../../components/common/Skeleton';
import { Search, X, FileText, Download } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { cmpConnectApi } from '../../services/cmpConnectApi';
import { CONTRACT_STATUS, fmtDate, pillStyle } from '../../utils/billing';
import './billing.css';

// Wallet → Contract: company ke contracts CMP ke saath (GET /billing/contracts — admin banata / PDF upload karta hai)
const durationOf = (c) => {
  const from = fmtDate(c.startDate);
  const to = c.endDate ? fmtDate(c.endDate) : 'Open-ended';
  return from ? `${from} – ${to}` : to;
};

export default function ContractPage() {
  const { agency } = useApp();
  const [searchQuery, setSearchQuery] = useState('');
  const [viewingContract, setViewingContract] = useState(null);
  const [state, setState] = useState({ loading: true, error: '', rows: [] });

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const res = await cmpConnectApi.listContracts({ _silent: true });
      setState({ loading: false, error: '', rows: Array.isArray(res?.data) ? res.data : [] });
    } catch (err) {
      setState({ loading: false, error: err?.message || 'Could not load your contracts.', rows: [] });
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const filteredContracts = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return state.rows;
    return state.rows.filter(
      (c) =>
        String(c.number || '').toLowerCase().includes(q) ||
        String(c.title || '').toLowerCase().includes(q) ||
        (c.products || []).some((p) => p.toLowerCase().includes(q))
    );
  }, [searchQuery, state.rows]);

  return (
    <div>
      <div className="wal-head">
        <div>
          <h1 style={{ fontSize: '22px', letterSpacing: '-0.02em' }}>Contract</h1>
          <p className="muted" style={{ margin: '4px 0 0', fontSize: '13.5px' }}>
            Your agreements with Cash My Property. Ask your account manager if something is missing.
          </p>
        </div>
      </div>

      <div className="row" style={{ marginBottom: '18px', maxWidth: '360px' }}>
        <label htmlFor="contract-search" className="visually-hidden">
          Search contracts
        </label>
        <input
          id="contract-search"
          placeholder="Search by contract number or product"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          style={{ height: '40px', borderRadius: '8px 0 0 8px' }}
        />
        <span className="btn btn-outline" aria-hidden="true" style={{ height: '40px', borderRadius: '0 8px 8px 0', borderInlineStart: 'none' }}>
          <Search size={16} />
        </span>
      </div>

      {state.error && (
        <div className="bill-banner danger" role="alert" style={{ marginBottom: '14px' }}>
          <FileText size={18} />
          <div><b>Could not load contracts.</b><p>{state.error}</p></div>
          <button type="button" className="btn btn-outline btn-sm" onClick={load}>Try again</button>
        </div>
      )}

      <div className="card table-scroll">
        <table className="data">
          <thead>
            <tr>
              <th>Contract # / Products</th>
              <th>Contract duration</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {state.loading ? (
              <SkeletonTable bare rows={3} cols={4} />
            ) : filteredContracts.length === 0 ? (
              <tr>
                <td colSpan={4} style={{ textAlign: 'center', padding: '36px', color: 'var(--cmp-text-muted)' }}>
                  {searchQuery ? 'No contracts matched your search.' : (
                    <>
                      <span style={{ display: 'block', fontWeight: 600, color: 'var(--cmp-text)' }}>No contracts yet</span>
                      <span style={{ display: 'block', margin: '4px 0 12px' }}>CMP adds your signed contract here. Questions about it? Your account manager can help.</span>
                      <NavLink to="/help" className="btn btn-outline btn-sm">Contact CMP</NavLink>
                    </>
                  )}
                </td>
              </tr>
            ) : (
              filteredContracts.map((c) => {
                const st = CONTRACT_STATUS[c.status] || CONTRACT_STATUS.ACTIVE;
                return (
                  <tr key={c.id}>
                    <td style={{ minWidth: '200px' }}>
                      <span className="muted" style={{ fontSize: '13px' }}>{c.number}</span>
                      {c.title && <span style={{ display: 'block', fontWeight: 700, fontSize: '14px' }}>{c.title}</span>}
                      {(c.products || []).map((p) => (
                        <span key={p} style={{ display: 'block', fontWeight: c.title ? 500 : 600, fontSize: '13.5px' }}>{p}</span>
                      ))}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>{durationOf(c)}</td>
                    <td><span style={pillStyle(st.tone)}>{st.label}</span></td>
                    <td>
                      <div className="row" style={{ gap: '6px', flexWrap: 'wrap' }}>
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => setViewingContract(c)}>View</button>
                        {c.pdfUrl && (
                          <a className="btn btn-outline btn-sm" href={c.pdfUrl} target="_blank" rel="noopener noreferrer">
                            <Download size={14} /> PDF
                          </a>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {viewingContract && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'var(--cmp-overlay)', zIndex: 100, display: 'grid', placeItems: 'center', padding: '20px' }}
          onClick={() => setViewingContract(null)}
        >
          <div
            className="card"
            role="dialog"
            aria-modal="true"
            aria-label={`Contract ${viewingContract.number}`}
            style={{ width: 'min(500px, 100%)', padding: '24px', position: 'relative' }}
            onClick={(e) => e.stopPropagation()}
          >
            <button type="button" className="icon-button" style={{ position: 'absolute', top: '14px', right: '14px' }} onClick={() => setViewingContract(null)} aria-label="Close">
              <X size={18} />
            </button>

            <h2 style={{ fontSize: '18px', marginBottom: '4px' }}>Contract #{viewingContract.number}</h2>
            <p className="muted" style={{ fontSize: '13px', margin: '0 0 16px' }}>
              {viewingContract.title ? `${viewingContract.title} · ` : ''}{durationOf(viewingContract)}
            </p>

            <div
              style={{
                background: 'var(--cmp-surface-sunken)',
                border: '1px solid var(--cmp-border)',
                borderRadius: 'var(--cmp-radius-md)',
                padding: '16px',
                marginBottom: '18px',
                display: 'grid',
                gap: '8px',
                fontSize: '13.5px'
              }}
            >
              <div className="row" style={{ justifyContent: 'space-between', gap: '12px' }}>
                <span className="muted">Company:</span>
                <span>{agency?.name || '—'}</span>
              </div>
              <div className="row" style={{ justifyContent: 'space-between', gap: '12px' }}>
                <span className="muted">Products:</span>
                <span style={{ textAlign: 'end' }}>{(viewingContract.products || []).join(', ') || '—'}</span>
              </div>
              <div className="row" style={{ justifyContent: 'space-between', gap: '12px' }}>
                <span className="muted">Starts:</span>
                <span>{fmtDate(viewingContract.startDate) || '—'}</span>
              </div>
              <div className="row" style={{ justifyContent: 'space-between', gap: '12px' }}>
                <span className="muted">Ends:</span>
                <span>{viewingContract.endDate ? fmtDate(viewingContract.endDate) : 'Open-ended'}</span>
              </div>
              <div className="row" style={{ justifyContent: 'space-between', gap: '12px' }}>
                <span className="muted">Status:</span>
                <span style={pillStyle((CONTRACT_STATUS[viewingContract.status] || CONTRACT_STATUS.ACTIVE).tone)}>
                  {(CONTRACT_STATUS[viewingContract.status] || CONTRACT_STATUS.ACTIVE).label}
                </span>
              </div>
              {viewingContract.notes && (
                <div style={{ marginTop: '4px' }}>
                  <span className="muted">Notes:</span>
                  <p style={{ margin: '4px 0 0', whiteSpace: 'pre-wrap' }}>{viewingContract.notes}</p>
                </div>
              )}
            </div>

            <div className="row" style={{ gap: '10px', justifyContent: 'flex-end' }}>
              {viewingContract.pdfUrl && (
                <a className="btn btn-primary btn-sm" href={viewingContract.pdfUrl} target="_blank" rel="noopener noreferrer">
                  <Download size={14} /> {viewingContract.fileName ? 'Download PDF' : 'Open PDF'}
                </a>
              )}
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setViewingContract(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
