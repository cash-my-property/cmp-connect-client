import React, { useState, useMemo } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useApp } from '../../context/AppContext';
import { fmtDate, fmtDateTime, isManagedPlan, ledgerDetail, ledgerTitle, LEDGER_TYPE, subEndsAt, periodLabel } from '../../utils/billing';
import useWallet from './useWallet';
import { ArrowUpDown, Check, Send, X } from 'lucide-react';

// Credits kis kaam aate hain + top-up packs — rate card (backend API aane tak yahin se)
const CREDIT_USES = [
  { title: 'Featured placement, 7 days', desc: 'Above standard listings in search', credits: 60 },
  { title: 'Premium placement, 7 days', desc: 'Top of search and the community page', credits: 150 },
  { title: 'Manual refresh', desc: 'Moves a listing back to the top of Newest', credits: 5 }
];
const TOP_UP_PACKAGES = [
  { id: 'pack_500', credits: 500, priceAED: 1250, rateDisplay: '2.50 AED per credit', priceDisplay: 'AED 1,250' },
  { id: 'pack_1000', credits: 1000, priceAED: 2300, rateDisplay: '2.30 AED per credit', priceDisplay: 'AED 2,300' },
  { id: 'pack_2500', credits: 2500, priceAED: 5250, rateDisplay: '2.10 AED per credit', priceDisplay: 'AED 5,250' }
];

// Permission redirect alag wrapper mein — andar wale component ke hooks hamesha ek hi order mein chalen
export default function WalletPage() {
  const { account, can, hasAny } = useApp();

  if (account && !hasAny('contracts.view', 'credits.calculator')) {
    if (can('credits.history_view')) {
      return <Navigate to="/wallet/activity" replace />;
    }
    if (can('credits.return_request')) {
      return <Navigate to="/wallet/refunds" replace />;
    }
    return <Navigate to="/" replace />;
  }

  return <WalletContent />;
}

function WalletContent() {
  const { agency, canChangePackage, subscription, walletBalance } = useApp();
  // Is period mein kitne credits aaye / kharch hue (GET /billing/wallet)
  // Pichli 5 harkatein bhi — "Credit history" (poori list Wallet → Activity mein)
  const wallet = useWallet({ limit: 5 });
  const period = wallet.data?.period || null;
  // Live: asal package Stripe subscription se (GET /billing/subscription)
  const sub = isManagedPlan(subscription) ? subscription : null;
  const subCancels = fmtDate(subEndsAt(sub));
  const subEnds = subCancels || fmtDate(sub?.currentPeriodEnd);
  // Credits: balance ki API abhi nahi — plan ke mahana credits dikhao (GET /billing/subscription)
  const planMonthly = Number(sub?.plan?.monthlyCredits) || 0;
  const planBonus = Number(sub?.plan?.bonusCredits) || 0;
  const planBonusMonths = Number(sub?.plan?.bonusMonths) || 0;

  const liveWalletPlan = useMemo(() => ({
    planName: sub?.plan?.name ? `${sub.plan.name} · ${periodLabel(sub.plan.billingPeriod)}` : 'No package yet',
    renewalDate: subEnds || '—',
    balance: agency.credits || 0,
    monthlyAllowance: 0,
    accountManager: {
      name: "Support Desk",
      email: "support@cashmyproperty.com"
    },
    meters: [
      {
        id: "live_slots",
        label: "Live listing slots",
        used: 0,
        total: 0,
        pct: 0,
        left: 0,
        unit: "slots left"
      },
      {
        id: "featured_slots",
        label: "Featured placements",
        used: 0,
        total: 0,
        pct: 0,
        left: 0,
        unit: "slots left"
      },
      {
        id: "premium_slots",
        label: "Premium placements",
        used: 0,
        total: 0,
        pct: 0,
        left: 0,
        unit: "slots left"
      }
    ],
    pricingCatalog: CREDIT_USES,
    topUpPackages: TOP_UP_PACKAGES,
    creditHistory: (wallet.data?.history || []).map((e) => ({
      id: e.id,
      date: fmtDateTime(e.at),
      description: [ledgerTitle(e), ledgerDetail(e)].filter(Boolean).join(' · '),
      credits: Number(e.credits) || 0,
      balance: e.balanceAfter != null ? Number(e.balanceAfter).toLocaleString('en-US') : '—',
      status: LEDGER_TYPE[e.type]?.label || e.type
    }))
  }), [agency.credits, sub, subEnds, wallet.data]);

  const planData = liveWalletPlan;
  const [requestModal, setRequestModal] = useState(null); // package object when opened
  const [requestSuccess, setRequestSuccess] = useState(false);

  // Handle requesting extra credits
  const handleRequestCredits = (pkg) => {
    setRequestModal(pkg);
    setRequestSuccess(false);
  };

  const confirmRequest = () => {
    setRequestSuccess(true);
    setTimeout(() => {
      setRequestModal(null);
      setRequestSuccess(false);
    }, 1800);
  };

  return (
    <div>
      <h1 style={{ fontSize: '26px' }}>Balance &amp; plan</h1>
      <p className="muted" style={{ margin: '6px 0 20px', fontSize: '14px' }}>
        What your agency’s plan includes, what is used, and where the credits went.
      </p>

      {/* Plan summary hero card */}
      <section
        className="card"
        style={{
          padding: '20px',
          marginBottom: '20px',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '20px'
        }}
      >
        <div>
          <p
            className="faint"
            style={{
              margin: 0,
              fontSize: '12px',
              textTransform: 'uppercase',
              letterSpacing: '0.05em'
            }}
          >
            Plan
          </p>
          <p style={{ margin: '6px 0 0', fontSize: '22px', fontWeight: 800 }}>
            {planData.planName}
          </p>
          <p className="muted" style={{ margin: '4px 0 0', fontSize: '13px' }}>
            {!sub
              ? 'Using free listings'
              : `${subCancels ? 'Ends' : 'Renews'} ${planData.renewalDate}`}
          </p>
          {/* Upgrade / downgrade — sirf Owner (Agency/Developer). Plans pricing page par. */}
          {canChangePackage && (
            <Link to="/pricing" className="btn btn-primary btn-sm" style={{ marginTop: '10px' }}>
              <ArrowUpDown size={14} /> {!sub ? 'Choose a package' : 'Change package'}
            </Link>
          )}
          <Link to="/billing" className="btn btn-ghost btn-sm" style={{ marginTop: '10px', marginLeft: canChangePackage ? 6 : 0 }}>
            Billing details
          </Link>
        </div>

        <div>
          <p
            className="faint"
            style={{
              margin: 0,
              fontSize: '12px',
              textTransform: 'uppercase',
              letterSpacing: '0.05em'
            }}
          >
            Credit balance
          </p>
          <p
            style={{
              margin: '6px 0 0',
              fontSize: '22px',
              fontWeight: 800,
              color: 'var(--cmp-brand)'
            }}
          >
            {sub && (wallet.data?.balance ?? walletBalance) != null ? Number(wallet.data?.balance ?? walletBalance).toLocaleString('en-US') : '—'}
          </p>
          <p className="muted" style={{ margin: '4px 0 0', fontSize: '13px' }}>
            {!sub
                ? 'Choose a package to get monthly credits'
                : [
                  planMonthly ? `${sub.plan?.name || 'Package'} adds ${planMonthly.toLocaleString('en-US')} a month${planBonus && planBonusMonths ? ` (+${planBonus.toLocaleString('en-US')} bonus for ${planBonusMonths} months)` : ''}` : null,
                  period ? `This period: +${Number(period.granted || 0).toLocaleString('en-US')} added · ${Number(period.used || 0).toLocaleString('en-US')} used` : null
                ].filter(Boolean).join(' · ') || 'Credits are added when your package is paid'}
          </p>
        </div>

        <div>
          <p
            className="faint"
            style={{
              margin: 0,
              fontSize: '12px',
              textTransform: 'uppercase',
              letterSpacing: '0.05em'
            }}
          >
            Account manager
          </p>
          <p style={{ margin: '6px 0 0', fontSize: '16px', fontWeight: 700 }}>
            {planData.accountManager.name}
          </p>
        </div>
      </section>

      {/* 3 Meter Cards */}
      <div className="stat-grid">
        {planData.meters.map((meter) => (
          <div key={meter.id} className="card" style={{ padding: '18px' }}>
            <div className="row" style={{ justifyContent: 'space-between', gap: '8px' }}>
              <p
                className="faint"
                style={{
                  margin: 0,
                  fontSize: '12px',
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em'
                }}
              >
                {meter.label}
              </p>
              {meter.badge && (
                <span
                  className="badge"
                  style={{
                    background: 'var(--cmp-surface-sunken)',
                    color: meter.badgeColor || 'var(--cmp-warning)',
                    border: '1px solid var(--cmp-border)'
                  }}
                >
                  {meter.badge}
                </span>
              )}
            </div>

            <p style={{ margin: '8px 0 10px', fontSize: '26px', fontWeight: 800 }}>
              {meter.used}{' '}
              <span className="faint" style={{ fontSize: '15px', fontWeight: 600 }}>
                of {meter.total}
              </span>
            </p>

            <div
              className="meter"
              role="meter"
              aria-label={meter.label}
              aria-valuemin={0}
              aria-valuemax={meter.total}
              aria-valuenow={meter.used}
            >
              <div
                style={{
                  width: `${meter.pct}%`,
                  height: '100%',
                  borderRadius: '999px',
                  background:
                    meter.id === 'premium_slots'
                      ? 'var(--cmp-warning)'
                      : 'var(--cmp-brand)'
                }}
              />
            </div>

            <p className="faint" style={{ margin: '8px 0 0', fontSize: '12px' }}>
              {meter.left} {meter.unit}
            </p>
          </div>
        ))}
      </div>

      {/* What credits buy & Add credits */}
      {(planData.pricingCatalog.length > 0 || planData.topUpPackages.length > 0) && (
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
          gap: '20px',
          marginTop: '24px'
        }}
      >
        {/* Left: What credits buy */}
        <section className="card" style={{ padding: '20px' }}>
          <h2 style={{ fontSize: '17px' }}>What credits buy</h2>
          <dl style={{ margin: '12px 0 0' }}>
            {planData.pricingCatalog.map((item, idx) => (
              <div
                key={item.title}
                className="row"
                style={{
                  justifyContent: 'space-between',
                  gap: '12px',
                  padding: '10px 0',
                  borderBottom:
                    idx < planData.pricingCatalog.length - 1
                      ? '1px solid var(--cmp-border)'
                      : 'none'
                }}
              >
                <dt>
                  <span style={{ fontWeight: 600, fontSize: '14px' }}>
                    {item.title}
                  </span>
                  <span className="faint" style={{ display: 'block', fontSize: '12px' }}>
                    {item.desc}
                  </span>
                </dt>
                <dd style={{ margin: 0, fontWeight: 700, whiteSpace: 'nowrap' }}>
                  {item.credits} credits
                </dd>
              </div>
            ))}
          </dl>
        </section>

        {/* Right: Add credits */}
        <section className="card" style={{ padding: '20px' }}>
          <h2 style={{ fontSize: '17px' }}>Add credits</h2>
          <p className="muted" style={{ margin: '6px 0 14px', fontSize: '13px' }}>
            Your account manager invoices the agency, and the credits appear once it is paid.
          </p>

          <div style={{ display: 'grid', gap: '10px' }}>
            {planData.topUpPackages.map((pkg) => (
              <div
                key={pkg.id}
                className="row"
                style={{
                  justifyContent: 'space-between',
                  gap: '12px',
                  padding: '12px',
                  border: '1px solid var(--cmp-border)',
                  borderRadius: 'var(--cmp-radius-md)'
                }}
              >
                <span>
                  <span style={{ fontWeight: 700 }}>
                    {pkg.credits.toLocaleString()} credits
                  </span>
                  <span className="faint" style={{ display: 'block', fontSize: '12px' }}>
                    {pkg.priceDisplay} · {pkg.rateDisplay}
                  </span>
                </span>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => handleRequestCredits(pkg)}
                >
                  Request
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>
      )}

      {/* Credit history table — pichli 5 (GET /billing/wallet) */}
      <section style={{ marginTop: '24px' }}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: '12px' }}>
          <h2 style={{ fontSize: '18px' }}>Credit history</h2>
          <Link to="/wallet/activity" style={{ fontSize: '13px', fontWeight: 600, color: 'var(--cmp-brand)' }}>View all</Link>
        </div>

        <div className="card table-scroll">
          <table className="data">
            <thead>
              <tr>
                <th>Date</th>
                <th>Description</th>
                <th style={{ textAlign: 'end' }}>Credits</th>
                <th style={{ textAlign: 'end' }}>Balance</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {planData.creditHistory.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ textAlign: 'center', padding: '36px', color: 'var(--cmp-text-muted)' }}>
                    No credit transactions recorded yet.
                  </td>
                </tr>
              ) : (
                planData.creditHistory.map((item) => (
                <tr key={item.id}>
                  <td className="muted" style={{ whiteSpace: 'nowrap' }}>
                    {item.date}
                  </td>
                  <td>{item.description}</td>
                  <td
                    style={{
                      textAlign: 'end',
                      fontWeight: 700,
                      color: item.credits > 0 ? 'var(--cmp-success)' : 'var(--cmp-text)',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    {item.credits > 0 ? `+${item.credits.toLocaleString()}` : item.credits.toLocaleString()}
                  </td>
                  <td className="muted" style={{ textAlign: 'end' }}>
                    {item.balance}
                  </td>
                  <td>
                    <span className="badge badge-neutral">{item.status}</span>
                  </td>
                </tr>
              )))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Credit request dialog modal */}
      {requestModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'var(--cmp-overlay)',
            zIndex: 100,
            display: 'grid',
            placeItems: 'center',
            padding: '20px'
          }}
          onClick={() => setRequestModal(null)}
        >
          <div
            className="card"
            style={{
              width: 'min(440px, 100%)',
              padding: '24px',
              position: 'relative'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="icon-button"
              style={{ position: 'absolute', top: '14px', right: '14px' }}
              onClick={() => setRequestModal(null)}
            >
              <X size={18} />
            </button>

            {requestSuccess ? (
              <div style={{ textAlign: 'center', padding: '20px 0' }}>
                <div
                  style={{
                    width: '48px',
                    height: '48px',
                    borderRadius: '50%',
                    background: 'var(--cmp-brand-subtle)',
                    color: 'var(--cmp-brand)',
                    display: 'grid',
                    placeItems: 'center',
                    margin: '0 auto 14px'
                  }}
                >
                  <Check size={26} />
                </div>
                <h3 style={{ fontSize: '18px', marginBottom: '6px' }}>Request Dispatched</h3>
                <p className="muted" style={{ fontSize: '13.5px', margin: 0 }}>
                  {planData.accountManager.name} has been notified. An invoice for {requestModal.priceDisplay} will be added to your Invoices tab.
                </p>
              </div>
            ) : (
              <>
                <h2 style={{ fontSize: '18px', marginBottom: '8px' }}>
                  Request Credit Package
                </h2>
                <p className="muted" style={{ fontSize: '13.5px', margin: '0 0 16px' }}>
                  Confirm your request for <strong>{requestModal.credits.toLocaleString()} credits</strong> at <strong>{requestModal.priceDisplay}</strong> ({requestModal.rateDisplay}).
                </p>

                <div
                  style={{
                    background: 'var(--cmp-surface-sunken)',
                    border: '1px solid var(--cmp-border)',
                    borderRadius: 'var(--cmp-radius-md)',
                    padding: '12px 14px',
                    marginBottom: '18px',
                    fontSize: '13px'
                  }}
                >
                  <div className="row" style={{ justifyContent: 'space-between', marginBottom: '6px' }}>
                    <span className="muted">Agency:</span>
                    <strong>{agency.name}</strong>
                  </div>
                  <div className="row" style={{ justifyContent: 'space-between', marginBottom: '6px' }}>
                    <span className="muted">Account Manager:</span>
                    <span>{planData.accountManager.name}</span>
                  </div>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <span className="muted">Billing Mode:</span>
                    <span>Monthly Consolidated Invoice</span>
                  </div>
                </div>

                <div className="row" style={{ gap: '10px', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => setRequestModal(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={confirmRequest}
                  >
                    <Send size={14} />
                    <span>Send Request</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
