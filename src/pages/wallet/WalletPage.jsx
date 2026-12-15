import React, { useCallback, useEffect, useRef, useState, useMemo } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useApp } from '../../context/AppContext';
import { billingErrorText, fmtAed, fmtDate, fmtDateTime, goToTopupCheckout, isManagedPlan, ledgerDetail, ledgerLink, ledgerTitle, LEDGER_TYPE, subEndsAt, periodLabel, topupGrantInfo } from '../../utils/billing';
import { cmpConnectApi } from '../../services/cmpConnectApi';
import useWallet from './useWallet';
import PlanChangeNotice, { TopupRequestNotice, useLiveRefresh, usePlanChanges } from '../../components/common/PlanChange';
import { RT_RESYNC, useRealtime } from '../../services/realtime';
import { ArrowUpDown, Loader2, Mail, Phone } from 'lucide-react';

// Rate card / top-up packs — asal data GET /billing/rates + /billing/topups se; ye sirf tab jab API na chale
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

// GET /billing/wallet topupExpiry: { next: { credits, expiresAt } | null, within } — field na ho to kuch na kaho
function topupExpiryText(w) {
  const t = w?.topupExpiry;
  if (!t) return '';
  if (!t.next) return ' (no expiry)';
  const within = Number(t.within) || 0;
  const next = `${Number(t.next.credits).toLocaleString('en-US')} expire ${fmtDate(t.next.expiresAt)}`;
  return ` (${next}${within > Number(t.next.credits) ? `; ${within.toLocaleString('en-US')} in the next 30 days` : ''})`;
}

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

// Stripe top-up se wapsi: success → confirmation page, cancelled → yahin chhota note
function TopupReturn() {
  const { search } = useLocation();
  const q = new URLSearchParams(search);
  const [hidden, setHidden] = useState(false);
  if (q.get('topup') === 'success' && q.get('session_id')) {
    return <Navigate to={`/billing/success?topup=success&session_id=${encodeURIComponent(q.get('session_id'))}`} replace />;
  }
  if (q.get('topup') !== 'cancelled' || hidden) return null;
  return (
    <div className="bill-banner neutral" role="status" style={{ marginBottom: 16 }}>
      <div><b>Top-up cancelled.</b><p>You have not been charged.</p></div>
      <button type="button" className="bill-x" onClick={() => setHidden(true)} aria-label="Dismiss">×</button>
    </div>
  );
}

function WalletContent() {
  const { agency, canChangePackage, subscription, walletBalance, creditRates } = useApp();
  // Top-up packs (GET /billing/topups) — API na chale to upar wale constants
  const [topups, setTopups] = useState(null);
  // loading · ok · empty (admin ne koi pack nahi banaya) · error (API nahi chali) — Buy band kyun hai, yahi batata hai
  const [topupsStatus, setTopupsStatus] = useState('loading');
  const [buying, setBuying] = useState('');
  const [buyError, setBuyError] = useState('');
  const [buyNotice, setBuyNotice] = useState('');
  // Top-up CMP approval (switch ON) — GET /billing/topups pendingRequest: PENDING / APPROVED (checkoutUrl) ya null
  const [topupReq, setTopupReq] = useState(null);
  const loadTopups = useCallback(async () => {
    try {
      const res = await cmpConnectApi.getTopupPacks({ _silent: true });
      const list = Array.isArray(res?.data) ? res.data.filter((p) => p.isActive !== false) : [];
      setTopups(list);
      setTopupsStatus(list.length ? 'ok' : 'empty');
      setTopupReq(res?.pendingRequest || null);
    } catch {
      setTopups(null); setTopupsStatus('error');
    }
  }, []);
  useEffect(() => { loadTopups(); }, [loadTopups]);
  const buyTopup = async (pkg) => {
    setBuyError(''); setBuyNotice('');
    setBuying(pkg.id);
    try {
      const res = await goToTopupCheckout(pkg.id);
      // 202: CMP pehle approve karega — payment link email se (aur yahan) milega
      if (res?.approvalRequired) {
        setBuying('');
        setTopupReq(res.request || null);
        setBuyNotice('Top-up request sent to CMP. You will get the payment link by email once it is approved. Nothing is charged before that.');
        loadTopups(); pc.reload();
      }
    } catch (err) {
      setBuying('');
      if (err?.status === 409) loadTopups();
      setBuyError(billingErrorText(err, 'Could not open the payment page.'));
    }
  };
  // Request khuli hai → har 15s (aur tab wapas aane par) packs + request dobara: CMP approve kare to "Pay now" khud aa jaye
  useLiveRefresh(loadTopups, { active: !!topupReq });
  // Real-time: top-up request ka faisla (approve par checkoutUrl) → card foran badle
  useRealtime('billing:request', (p) => {
    const r = p?.request;
    if (!r || r.direction !== 'TOPUP') return;
    setTopupReq(['PENDING', 'APPROVED'].includes(r.status) ? r : null);
    loadTopups();
  });
  useRealtime(RT_RESYNC, () => loadTopups());
  // Request band hui (pay ho gaya / reject) → balance + history bhi taaza
  const openTopupId = topupReq?.id || '';
  const lastTopupId = useRef('');
  useEffect(() => {
    if (lastTopupId.current && !openTopupId) { wallet.reload?.(); pc.reload(); }
    lastTopupId.current = openTopupId;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openTopupId]);
  const onTopupReqChanged = async () => { setBuyNotice(''); await Promise.all([loadTopups(), pc.reload()]); };
  // Is period mein kitne credits aaye / kharch hue (GET /billing/wallet)
  // Pichli 5 harkatein bhi — "Credit history" (poori list Wallet → Activity mein)
  const wallet = useWallet({ limit: 5 });
  const period = wallet.data?.period || null;
  // Live: asal package Stripe subscription se (GET /billing/subscription)
  const sub = isManagedPlan(subscription) ? subscription : null;
  const subCancels = fmtDate(subEndsAt(sub));
  const pc = usePlanChanges();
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
    accountManager: wallet.data?.accountManager || subscription?.accountManager || { name: 'Support Desk', email: null, phone: null },
    // GET /billing/wallet meters: live / featured / premium abhi (total null = package mein koi had nahi)
    meters: (Array.isArray(wallet.data?.meters) ? wallet.data.meters : [
      { key: 'live', label: 'Live listing slots', used: 0, total: null },
      { key: 'featured', label: 'Featured placements', used: 0, total: null },
      { key: 'premium', label: 'Premium placements', used: 0, total: null }
    ]).map((m) => {
      const used = Number(m.used) || 0;
      const total = m.total == null ? null : Number(m.total) || 0;
      return {
        id: `${m.key}_slots`,
        label: m.label,
        used,
        total,
        pct: total ? Math.min(100, Math.round((used / total) * 100)) : 0,
        left: total == null ? null : Math.max(0, total - used),
        unit: 'slots left'
      };
    }),
    pricingCatalog: creditRates.length
      ? creditRates.map((r) => ({ title: r.durationDays ? `${r.title}, ${r.durationDays} days` : r.title, desc: r.desc, credits: r.credits, minimum: Boolean(r.minimum) }))
      : CREDIT_USES,
    topUpPackages: topups && topups.length
      ? topups.map((p) => ({ id: p.key, credits: p.credits, priceAED: p.priceAed, rateDisplay: `${Number(p.aedPerCredit).toFixed(2)} AED per credit`, priceDisplay: fmtAed(p.priceAed), live: true }))
      : TOP_UP_PACKAGES,
    creditHistory: (wallet.data?.history || []).map((e) => ({
      link: ledgerLink(e),
      id: e.id,
      date: fmtDateTime(e.at),
      description: [ledgerTitle(e), ledgerDetail(e), topupGrantInfo(e)].filter(Boolean).join(' · '),
      credits: Number(e.credits) || 0,
      balance: e.balanceAfter != null ? Number(e.balanceAfter).toLocaleString('en-US') : '—',
      status: LEDGER_TYPE[e.type]?.label || e.type
    }))
  }), [agency.credits, sub, subEnds, wallet.data, subscription?.accountManager, creditRates, topups]);

  const planData = liveWalletPlan;
  return (
    <div>
      <TopupReturn />
      <h1 style={{ fontSize: '26px' }}>Balance &amp; plan</h1>
      <p className="muted" style={{ margin: '6px 0 20px', fontSize: '14px' }}>
        What your agency’s plan includes, what is used, and where the credits went.
      </p>

      {<PlanChangeNotice pc={pc} canManage={canChangePackage} style={{ margin: '0 0 16px' }} />}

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
          {canChangePackage && (pc.pending ? (
            <button type="button" className="btn btn-primary btn-sm" style={{ marginTop: '10px' }} disabled title="A plan change is already waiting for CMP">
              <ArrowUpDown size={14} /> Change package
            </button>
          ) : (
            <Link to="/pricing" className="btn btn-primary btn-sm" style={{ marginTop: '10px' }}>
              <ArrowUpDown size={14} /> {!sub ? 'Choose a package' : 'Change package'}
            </Link>
          ))}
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
            {/* Bina plan ke bhi top-up credits ho sakte hain — asal balance /billing/wallet se */}
            {(wallet.data?.balance ?? walletBalance) != null ? Number(wallet.data?.balance ?? walletBalance).toLocaleString('en-US') : '—'}
          </p>
          <p className="muted" style={{ margin: '4px 0 0', fontSize: '13px' }}>
            {!sub
                ? (Number(wallet.data?.topupBalance) > 0
                  ? `Top-up credits${topupExpiryText(wallet.data)} · Choose a package to get monthly credits`
                  : 'Choose a package to get monthly credits')
                : [
                  planMonthly ? `${sub.plan?.name || 'Package'} adds ${planMonthly.toLocaleString('en-US')} a month${planBonus && planBonusMonths ? ` (+${planBonus.toLocaleString('en-US')} bonus for ${planBonusMonths} months)` : ''}` : null,
                  period ? `This period: +${Number(period.granted || 0).toLocaleString('en-US')} added · ${Number(period.used || 0).toLocaleString('en-US')} used` : null,
                  // Plan credits period ke aakhir par expire; top-up ki expiry CMP ki setting se (API ki dates hi maano)
                  Number(wallet.data?.topupBalance) > 0
                    ? `Plan ${Number(wallet.data.planBalance || 0).toLocaleString('en-US')}${subEnds ? ` (expire ${subEnds})` : ''} · Top-up ${Number(wallet.data.topupBalance).toLocaleString('en-US')}${topupExpiryText(wallet.data)}`
                    : (wallet.data?.expiring > 0 && wallet.data?.expiresAt ? `${Number(wallet.data.expiring).toLocaleString('en-US')} plan credits expire ${fmtDate(wallet.data.expiresAt)}${wallet.data.daysLeft != null ? ` (${wallet.data.daysLeft} day${wallet.data.daysLeft === 1 ? '' : 's'} left)` : ''}` : subEnds && !subCancels ? `Unused plan credits expire ${subEnds}` : null)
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
          {planData.accountManager.email && (
            <a href={`mailto:${planData.accountManager.email}`} className="muted" style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '4px 0 0', fontSize: '13px' }}>
              <Mail size={13} /> {planData.accountManager.email}
            </a>
          )}
          {planData.accountManager.phone && (
            <a href={`tel:${String(planData.accountManager.phone).replace(/s+/g, '')}`} className="muted" style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '4px 0 0', fontSize: '13px' }}>
              <Phone size={13} /> {planData.accountManager.phone}
            </a>
          )}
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
              {meter.used.toLocaleString('en-US')}{' '}
              <span className="faint" style={{ fontSize: '15px', fontWeight: 600 }}>
                {meter.total == null ? 'now' : `of ${meter.total.toLocaleString('en-US')}`}
              </span>
            </p>

            {meter.total != null && (<div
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
            </div>)}

            <p className="faint" style={{ margin: '8px 0 0', fontSize: '12px' }}>
              {meter.total == null ? 'No limit on your package' : `${meter.left} ${meter.unit}`}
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
                  {item.minimum ? 'From ' : ''}{item.credits} credits
                </dd>
              </div>
            ))}
          </dl>
        </section>

        {/* Right: Add credits */}
        <section className="card" style={{ padding: '20px' }}>
          <h2 style={{ fontSize: '17px' }}>Add credits</h2>
          <p className="muted" style={{ margin: '6px 0 14px', fontSize: '13px' }}>
            Pay by card. Top-up credits are added straight away. If they have an expiry date, it is shown in your credit history.
          </p>

          {buyError && <p style={{ color: 'var(--cmp-danger)', fontSize: '13px', margin: '0 0 10px' }}>{buyError}</p>}
          {buyNotice && !topupReq?.id && <p className="bill-banner success" role="status" style={{ margin: '0 0 12px', fontSize: '13px' }}>{buyNotice}</p>}
          <TopupRequestNotice req={topupReq} latest={pc.latestTopup} canManage={canChangePackage} onChanged={onTopupReqChanged} style={{ margin: '0 0 12px' }} />
          {/* Asli packs nahi mile → neeche sirf misaal ke daam; Buy band */}
          {(topupsStatus === 'empty' || topupsStatus === 'error') && (
            <p className="bill-banner warning" role="status" style={{ margin: '0 0 12px', fontSize: '13px' }}>
              {topupsStatus === 'empty'
                ? 'Credit packs are not on sale yet. CMP is setting them up — the prices below are examples. Contact your account manager to add credits now.'
                : 'Could not load the credit packs right now, so buying is paused. Refresh the page to try again.'}
            </p>
          )}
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
                {canChangePackage ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => buyTopup(pkg)}
                    disabled={!!buying || !pkg.live || !!topupReq}
                    title={topupReq ? 'A top-up request is already open' : pkg.live ? undefined : topupsStatus === 'loading' ? 'Loading credit packs…' : 'Credit packs are not on sale yet'}
                  >
                    {buying === pkg.id && <Loader2 size={14} className="bill-spin" />} Buy
                  </button>
                ) : (
                  <span className="faint" style={{ fontSize: '12px' }}>Owner only</span>
                )}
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
                  <td>
                    {item.description}
                    {item.link && <> · <Link to={item.link.to} style={{ color: 'var(--cmp-brand)', fontWeight: 600 }}>{item.link.label}</Link></>}
                  </td>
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

    </div>
  );
}
