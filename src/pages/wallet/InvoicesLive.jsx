import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, ExternalLink, FileText, RefreshCw } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { cmpConnectApi } from '../../services/cmpConnectApi';
import { fmtAed, fmtDate } from '../../utils/billing';
import './billing.css';

// Stripe invoices — GET /billing/subscription?include=invoices (sirf Owner ko field aati hai).
// { id, number, status: open|paid|void|uncollectible, amountDue, amountPaid, total,
//   createdAt, paidAt, dueDate, periodStart, periodEnd, description, hostedUrl, pdfUrl }

const INV_STATUS = {
  paid: { label: 'Paid', tone: 'success' },
  open: { label: 'Due', tone: 'warning' },
  void: { label: 'Void', tone: 'neutral' },
  uncollectible: { label: 'Unpaid', tone: 'danger' }
};

export function useInvoices(limit = 24) {
  const { account, canChangePackage } = useApp();
  const [state, setState] = useState({ loading: canChangePackage, error: '', invoices: [], noPlan: false });

  const load = useCallback(async () => {
    if (!account?.id || !canChangePackage) { setState({ loading: false, error: '', invoices: [], noPlan: false }); return; }
    setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const res = await cmpConnectApi.getSubscriptionWithInvoices(limit, { _silent: true });
      // Plan na ho (cancel / sirf top-up) to backend data:null deta hai — invoices bhi nahi aate
      setState({ loading: false, error: '', invoices: Array.isArray(res?.data?.invoices) ? res.data.invoices : [], noPlan: !res?.data });
    } catch (err) {
      setState({ loading: false, error: err?.message || 'Could not load invoices.', invoices: [], noPlan: false });
    }
  }, [account?.id, canChangePackage, limit]);

  useEffect(() => { load(); }, [load]);
  return { ...state, reload: load };
}

export function InvoiceTable({ invoices, compact = false }) {
  return (
    <div className="wal-table-wrap">
      <table className="wal-table inv-table">
        <thead>
          <tr>
            <th>Invoice</th>
            <th>Date</th>
            {!compact && <th>Period</th>}
            <th className="num">Amount</th>
            <th>Status</th>
            <th className="num"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {invoices.map((inv) => {
            const st = INV_STATUS[inv.status] || { label: inv.status || '—', tone: 'neutral' };
            const amount = inv.status === 'paid' ? inv.amountPaid : (inv.amountDue || inv.total);
            const period = fmtDate(inv.periodStart) && fmtDate(inv.periodEnd) ? `${fmtDate(inv.periodStart)} – ${fmtDate(inv.periodEnd)}` : '—';
            return (
              <tr key={inv.id}>
                <td>
                  <div className="wal-act-title">{inv.number || inv.id}</div>
                  {inv.description && !compact && <div className="wal-act-detail">{inv.description}</div>}
                </td>
                <td className="wal-date">{fmtDate(inv.paidAt || inv.createdAt) || '—'}</td>
                {!compact && <td className="wal-date">{period}</td>}
                <td className="num">{fmtAed(amount)}</td>
                <td><span className={`badge badge-${st.tone}`}>{st.label}</span></td>
                <td className="num">
                  <div className="inv-actions">
                    {inv.status === 'open' && inv.hostedUrl && (
                      <a className="btn btn-primary btn-sm" href={inv.hostedUrl} target="_blank" rel="noopener noreferrer">Pay now</a>
                    )}
                    {inv.hostedUrl && inv.status !== 'open' && (
                      <a className="btn btn-ghost btn-sm" href={inv.hostedUrl} target="_blank" rel="noopener noreferrer" title="Open the invoice on Stripe">
                        <ExternalLink size={14} /> View
                      </a>
                    )}
                    {inv.pdfUrl && (
                      <a className="btn btn-outline btn-sm" href={inv.pdfUrl} target="_blank" rel="noopener noreferrer" title="Download PDF">
                        <Download size={14} /> PDF
                      </a>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// Wallet → Invoices (Live)
export default function InvoicesLive() {
  const { canChangePackage } = useApp();
  const { loading, error, invoices, noPlan, reload } = useInvoices(50);

  return (
    <div className="wal">
      <div className="wal-head">
        <div>
          <h1 style={{ fontSize: '26px', margin: 0 }}>Invoices</h1>
          <p className="muted" style={{ marginTop: 4 }}>Invoices for your CMP Connect package, issued through Stripe. Prices include 5% VAT.</p>
        </div>
        {canChangePackage && (
          <button type="button" className="btn btn-outline btn-sm" onClick={reload} disabled={loading}>
            <RefreshCw size={15} className={loading ? 'bill-spin' : ''} /> Refresh
          </button>
        )}
      </div>

      {!canChangePackage ? (
        <section className="card wal-table-card wal-empty">
          <FileText size={28} />
          <p><b>Invoices are available to the account owner</b></p>
          <p className="muted">Ask the owner of your company account to download invoices from Billing.</p>
        </section>
      ) : (
        <>
          {error && (
            <div className="bill-banner danger" role="alert">
              <FileText size={18} /><div><b>Could not load invoices.</b><p>{error}</p></div>
              <button type="button" className="btn btn-outline btn-sm" onClick={reload}>Try again</button>
            </div>
          )}
          <section className="card wal-table-card">
            {loading ? (
              <div className="bill-skel wal-skel" aria-busy="true" />
            ) : invoices.length === 0 && !error && noPlan ? (
              <div className="wal-empty">
                <FileText size={28} />
                <p><b>No active package</b></p>
                <p className="muted">Invoices are listed here while you have a package. For past invoices or top-up receipts, contact CMP billing support.</p>
                <div className="row" style={{ gap: 8, justifyContent: 'center' }}>
                  <Link to="/pricing" className="btn btn-primary btn-sm">See packages</Link>
                  <Link to="/help" className="btn btn-outline btn-sm">Contact CMP</Link>
                </div>
              </div>
            ) : invoices.length === 0 && !error ? (
              <div className="wal-empty">
                <FileText size={28} />
                <p><b>No invoices yet</b></p>
                <p className="muted">Your first invoice appears here after you choose a package.</p>
                <Link to="/pricing" className="btn btn-primary btn-sm">See packages</Link>
              </div>
            ) : (
              <InvoiceTable invoices={invoices} />
            )}
          </section>
        </>
      )}
    </div>
  );
}
