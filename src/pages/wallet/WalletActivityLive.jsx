import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Coins, Download, Plus, RefreshCw } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { exportToCsv } from '../../utils';
import {
  LEDGER_TYPE, fmtCredits, fmtDate, fmtDateTime, isManagedPlan, ledgerDetail, ledgerLink, ledgerTitle, periodLabel, topupGrantInfo
} from '../../utils/billing';
import useWallet from './useWallet';
import CreditCalculatorModal from './CreditCalculatorModal';
import './billing.css';

// Wallet → Activity (Live): credits ka khata — GET /billing/wallet
// Har row: kab, kya hua (package credits / listing published / refund…), +/− credits, baad ka balance.
const PAGE_SIZE = 25;

function Stat({ label, value, hint, tone }) {
  return (
    <div className="card wal-stat">
      <p className="bill-eyebrow">{label}</p>
      <p className={`wal-stat-value${tone ? ` ${tone}` : ''}`}>{value}</p>
      {hint && <p className="wal-stat-hint">{hint}</p>}
    </div>
  );
}

export default function WalletActivityLive() {
  const { subscription, walletBalance, can } = useApp();
  const canReturn = can('credits.return_request');
  const [page, setPage] = useState(1);
  const [calculatorOpen, setCalculatorOpen] = useState(false);
  const { loading, error, data, reload } = useWallet({ page, limit: PAGE_SIZE });

  const rows = data?.history || [];
  const pg = data?.pagination || {};
  const pages = Number(pg.pages || pg.totalPages) || 1;
  const plan = data?.plan || (isManagedPlan(subscription) ? { name: subscription.plan?.name, billingPeriod: subscription.plan?.billingPeriod, credits: { monthly: subscription.plan?.monthlyCredits } } : null);
  const since = fmtDate(data?.period?.since);

  const exportCsv = () => exportToCsv(
    `credit-activity-page-${page}.csv`,
    ['Date', 'Type', 'Activity', 'Details', 'Credits', 'Balance after', 'Invoice', 'Listing'],
    rows.map((e) => [
      fmtDateTime(e.at),
      LEDGER_TYPE[e.type]?.label || e.type,
      ledgerTitle(e),
      [ledgerDetail(e), topupGrantInfo(e)].filter(Boolean).join(' · '),
      e.credits,
      e.balanceAfter ?? '',
      e.ref?.invoice || '',
      e.ref?.listingId || ''
    ])
  );

  return (
    <div className="wal">
      <div className="wal-head">
        <div>
          <h1 style={{ fontSize: '26px', margin: 0 }}>Credit activity</h1>
          <p className="muted" style={{ marginTop: 4 }}>Every credit added to and used from your wallet.</p>
        </div>
        <div className="bill-actions">
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setCalculatorOpen(true)}>
            <Coins size={15} /> Calculate credits
          </button>
          <Link to="/wallet" className="btn btn-accent btn-sm">
            <Plus size={15} /> Add credits
          </Link>
          <button type="button" className="btn btn-outline btn-sm" onClick={reload} disabled={loading}>
            <RefreshCw size={15} className={loading ? 'bill-spin' : ''} /> Refresh
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={exportCsv} disabled={!rows.length}>
            <Download size={15} /> Export CSV
          </button>
        </div>
      </div>

      <div className="wal-stats">
        <Stat
          label="Credit balance"
          value={data ? Number(data.balance || 0).toLocaleString('en-US') : '—'}
          tone={data && Number(data.balance) <= 0 ? 'bad' : 'brand'}
          hint={plan?.name ? `${plan.name} · ${periodLabel(plan.billingPeriod)}` : 'No package yet'}
        />
        <Stat
          label={since ? `Added since ${since}` : 'Added this period'}
          value={data ? `+${Number(data.period?.granted || 0).toLocaleString('en-US')}` : '—'}
          hint={plan?.credits?.monthly ? `${Number(plan.credits.monthly).toLocaleString('en-US')} a month from your package` : null}
        />
        <Stat
          label={since ? `Used since ${since}` : 'Used this period'}
          value={data ? Number(data.period?.used || 0).toLocaleString('en-US') : '—'}
          hint="Used when a listing, RTO property or project first goes in"
        />
        <Stat
          label="All time"
          value={data ? `${Number(data.lifetimeGranted || 0).toLocaleString('en-US')} / ${Number(data.lifetimeUsed || 0).toLocaleString('en-US')}` : '—'}
          hint="Added / used"
        />
      </div>

      {error && (
        <div className="bill-banner danger" role="alert">
          <Coins size={18} /><div><b>Could not load credit activity.</b><p>{error}</p></div>
          <button type="button" className="btn btn-outline btn-sm" onClick={reload}>Try again</button>
        </div>
      )}

      <section className="card wal-table-card">
        {loading && !data ? (
          <div className="bill-skel wal-skel" aria-busy="true" />
        ) : rows.length === 0 && !error ? (
          <div className="wal-empty">
            <Coins size={28} />
            <p><b>No credit activity yet</b></p>
            <p className="muted">
              {plan ? 'Credits appear here when your package is paid and when listings go live.' : 'Choose a package to get monthly credits.'}
            </p>
            {!plan && <Link to="/pricing" className="btn btn-primary btn-sm">See packages</Link>}
          </div>
        ) : (
          <div className="wal-table-wrap">
            <table className="wal-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Activity</th>
                  <th className="num">Credits</th>
                  <th className="num">Balance</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((e) => {
                  const t = LEDGER_TYPE[e.type] || LEDGER_TYPE.ADJUST;
                  const detail = [ledgerDetail(e), topupGrantInfo(e)].filter(Boolean).join(' · ');
                  const link = ledgerLink(e);
                  return (
                    <tr key={e.id}>
                      <td className="wal-date">{fmtDateTime(e.at)}</td>
                      <td>
                        <div className="wal-act">
                          <span className={`badge badge-${t.tone}`}>{t.label}</span>
                          <span className="wal-act-title">{ledgerTitle(e)}</span>
                        </div>
                        {(detail || link || (canReturn && e.type === 'DEDUCT')) && (
                          <div className="wal-act-detail">
                            {detail}
                            {link && (
                              <> {detail ? '· ' : ''}<Link to={link.to}>{link.label}</Link></>
                            )}
                            {canReturn && e.type === 'DEDUCT' && (
                              <> {detail || link ? '· ' : ''}<Link to="/wallet/refunds" state={{ ledgerEntryId: e.id, ledgerEntry: e }}>Request return</Link></>
                            )}
                          </div>
                        )}
                      </td>
                      <td className={`num wal-credits ${Number(e.credits) >= 0 ? 'plus' : 'minus'}`}>{fmtCredits(e.credits)}</td>
                      <td className="num">{e.balanceAfter != null ? Number(e.balanceAfter).toLocaleString('en-US') : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {pages > 1 && (
          <div className="wal-pager">
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1 || loading}>
              <ChevronLeft size={15} /> Newer
            </button>
            <span className="muted">Page {page} of {pages}</span>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setPage((p) => Math.min(pages, p + 1))} disabled={page >= pages || loading}>
              Older <ChevronRight size={15} />
            </button>
          </div>
        )}
      </section>

      {calculatorOpen && (
        <CreditCalculatorModal balance={data?.balance ?? walletBalance} onClose={() => setCalculatorOpen(false)} />
      )}
    </div>
  );
}
