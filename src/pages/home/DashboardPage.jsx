import React, { useState, useEffect } from 'react';
import StaySafeBanner from '../../components/common/StaySafeBanner';
import { SkeletonList } from '../../components/common/Skeleton';
import { NavLink } from 'react-router-dom';
import { useApp } from '../../context/AppContext';
import cmpConnectApi from '../../services/cmpConnectApi';
import {
  Building,
  Users,
  Coins,
  Check,
  ArrowRight,
  Plus,
  AlertTriangle,
  Phone,
  ShieldAlert,
  Loader2
} from 'lucide-react';

// Data na ho to stable khali array (memo deps na badlen)
const EMPTY = [];

// ── Pure helpers (component ke bahar — har render pe dobara nahi bante) ──

// "Finish setting up" step key (from /home) → page that completes it
const SETUP_STEP_LINKS = {
  account: '/account',
  logo: '/account',
  watermark: '/properties/brand-kit',
  team: '/team/members',
  firstListing: '/properties/new',
  plan: '/pricing',
  twoFactor: '/account/security',
  brn: '/properties/compliance'
};

const formatPriceCompact = (amount) => {
  if (!amount && amount !== 0) return 'AED —';
  const num = Number(amount);
  if (isNaN(num)) return `AED ${amount}`;
  if (num >= 1_000_000_000) return `AED ${(num / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B`;
  if (num >= 1_000_000) return `AED ${(num / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (num >= 1_000) return `AED ${(num / 1_000).toFixed(0)}K`;
  return `AED ${num.toLocaleString('en-AE')}`;
};

// "Needs you" item → page link
const resolveNeedsYouUrl = (item) => {
  if (!item.link) return '/properties';
  if (item.link.kind === 'listing') return `/properties/${item.link.id}/edit`;
  if (item.link.kind === 'member') return `/team/members`;
  if (item.link.kind === 'profile') return `/account`;
  if (item.href) return item.href;
  return '/properties';
};

const NEEDS_YOU_ACTION_LABELS = {
  APPROVE_LISTING: 'Review',
  FIX_REJECTED_LISTING: 'Fix',
  LISTING_ON_HOLD: 'Review',
  PUBLISH_AGAIN: 'Publish',
  EXPIRING_SOON: 'Review',
  FINISH_DRAFT: 'Edit',
  VERIFY_MY_BRN: 'Update',
  RESEND_INVITE: 'Resend',
  FIX_MEMBER_BRN: 'Update'
};
const resolveNeedsYouActionLabel = (item) => item.action || NEEDS_YOU_ACTION_LABELS[item.type] || 'Open';

const SEVERITY_INFO = {
  now: { label: 'Now', color: 'var(--cmp-danger)', bg: 'color-mix(in srgb, var(--cmp-danger) 12%, transparent)' },
  soon: { label: 'Soon', color: 'var(--cmp-warning)', bg: 'color-mix(in srgb, var(--cmp-warning) 12%, transparent)' },
  today: { label: 'Today', color: 'var(--cmp-brand)', bg: 'color-mix(in srgb, var(--cmp-brand) 12%, transparent)' }
};
const resolveSeverityInfo = (severity) => {
  const s = String(severity || 'info').toLowerCase();
  if (s === 'urgent' || s === 'now') return SEVERITY_INFO.now;
  if (s === 'soon') return SEVERITY_INFO.soon;
  return SEVERITY_INFO.today;
};

export default function DashboardPage() {
  const {
    authToken,
    agency,
    account,
    can,
    walletBalance,
    subscription,
    hasActivePlan,
    canChangePackage
  } = useApp();

  // "Hide for now" yaad rahe (is browser mein, har user ka alag) — localStorage na chale to bas is visit ke liye
  const setupKey = `cmp_setup_hidden:${account?.id || 'anon'}`;
  const [setupHidden, setSetupHiddenState] = useState(() => { try { return localStorage.getItem(setupKey) === '1'; } catch { return false; } });
  const setSetupHidden = (v) => { setSetupHiddenState(v); try { if (v) localStorage.setItem(setupKey, '1'); else localStorage.removeItem(setupKey); } catch { /* chhoro */ } };

  // Apna 2-step verification on hai? (setup checklist ka ek step) — GET /auth/2fa
  const [twoFactorOn, setTwoFactorOn] = useState(null);
  useEffect(() => {
    if (!account?.id) return undefined;
    let alive = true;
    cmpConnectApi.getMyTwoFactor()
      .then((res) => { if (alive) setTwoFactorOn(Boolean(res?.data?.method && res.data.method !== 'OFF') || Boolean(res?.data?.enabled)); })
      .catch(() => { if (alive) setTwoFactorOn(null); });
    return () => { alive = false; };
  }, [account?.id]);

  // Live Home Dashboard Data from GET /api/cmpConnect/home
  const [homeData, setHomeData] = useState(null);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (authToken) {
      setIsLoading(true);
      cmpConnectApi.getHomeDashboard(authToken)
        .then((res) => {
          if (res?.data) {
            setHomeData(res.data);
          }
        })
        .catch((err) => {
          console.warn('[DashboardPage] Failed to fetch home dashboard:', err);
        })
        .finally(() => {
          setIsLoading(false);
        });
    }
  }, [authToken]);

  const todayFormatted = new Date().toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long'
  });
  const currentHour = new Date().getHours();
  const timeGreeting = currentHour < 12 ? 'Good morning' : currentHour < 18 ? 'Good afternoon' : 'Good evening';

  // Stats calculation
  const stats = homeData?.stats;
  const teamStats = homeData?.team;
  const liveListingsCount = stats?.live ?? 0;
  const totalListingsCount = stats?.total ?? 0;

  // Needs you feed
  const needsYouList = Array.isArray(homeData?.needsYou) ? homeData.needsYou : EMPTY;

  // Setup Progress
  const setupProgress = homeData?.setup;
  // Setup ka data na ho to card chhupa rehta hai (0/0)

  // Top Properties
  const topProperties = Array.isArray(homeData?.topListings) ? homeData.topListings : EMPTY;

  // User display name
  const userFullName = account?.fullName || agency?.currentUser?.name || '';
  const userFirstName = userFullName.split(' ')[0];

  // Enquiries 30d
  const enquiries30d = homeData?.leads30d ?? null;
  const enquiriesPrev30d = homeData?.leadsPrev30d ?? null;
  const enquiriesChangePct =
    enquiries30d != null && enquiriesPrev30d
      ? Math.round(Math.abs((enquiries30d - enquiriesPrev30d) / enquiriesPrev30d) * 100)
      : null;
  const newEnquiries = homeData?.newEnquiries ?? null;

  // Credits info
  // Wallet (Stripe plan) ka asal balance pehle; home API ka purana field fallback
  const creditsBalance = walletBalance ?? homeData?.credits?.balance ?? null;
  const planMonthly = Number(subscription?.plan?.monthlyCredits) || 0;
  const creditsDaysLeft = homeData?.credits?.daysLeft ?? null;

  // Setup items. Server steps carry a `key` but no link, so each key is mapped to its page here
  // (without this every live step opened /account — e.g. "Add brand photo watermark").
  // Server ke steps + do frontend steps: package (Owner) aur apna 2-step verification
  const extraSteps = setupProgress?.steps
    ? [
      ...(canChangePackage ? [{ key: 'plan', label: 'Choose a package for monthly credits', done: Boolean(hasActivePlan) }] : []),
      ...(twoFactorOn != null ? [{ key: 'twoFactor', label: 'Turn on two-step verification for your login', done: twoFactorOn }] : [])
    ]
    : [];
  const setupItems = setupProgress?.steps
    ? [...setupProgress.steps, ...extraSteps].map((s) => ({ ...s, href: s.href || SETUP_STEP_LINKS[s.key] || '/account' }))
    : [
    { done: true, label: 'Create your agency account', href: '/account' },
    { done: true, label: 'Add your brand watermark', href: '/properties/brand-kit' },
    { done: true, label: 'Turn on two-step verification', href: '/account/security' },
    { done: (teamStats?.active ?? 6) >= 5, label: 'Invite your whole team', href: '/team/members' },
    { done: (stats?.live ?? 4) >= 1, label: 'Boost your best property', href: '/properties' }
  ];
  // Ginti server + frontend steps dono se (server data na ho to card chhupa: 0/0)
  const setupDone = setupProgress?.steps ? setupItems.filter((s) => s.done).length : 0;
  const setupTotal = setupProgress?.steps ? setupItems.length : 0;
  const setupPct = setupTotal > 0 ? Math.round((setupDone / setupTotal) * 100) : 0;
  // Agla kaam — highlight + "Start"
  const nextSetup = setupItems.find((s) => !s.done) || null;


  return (
    <>
      {/* Security Banner — band karo to har page par band (StaySafeBanner) */}
      <StaySafeBanner />

      {/* Greeting Header */}
      <div
        className="row"
        style={{
          justifyContent: 'space-between',
          gap: 16,
          flexWrap: 'wrap',
          marginBottom: 20
        }}
      >
        <div>
          <h1 style={{ fontSize: 26, letterSpacing: '-0.02em', margin: 0 }}>
            {userFirstName ? `${timeGreeting}, ${userFirstName}` : timeGreeting}
          </h1>
          <p className="muted" style={{ margin: '4px 0 0', fontSize: '13.5px' }}>
            {todayFormatted} · {needsYouList.length ? `${needsYouList.length} ${needsYouList.length === 1 ? 'thing needs' : 'things need'} you` : 'Nothing urgent'}
          </p>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {(!account || can('listings.create')) && (
            <NavLink to="/properties/new" className="btn btn-primary btn-sm">
              <Plus size={16} />
              <span>Add property</span>
            </NavLink>
          )}
        </div>
      </div>

      {/* Setup Card */}
      {!setupHidden && setupDone < setupTotal && (
        <section className="card setup-card">
          <div className="row" style={{ gap: 16, flexWrap: 'wrap' }}>
            {/* SVG Circular Ring */}
            <span
              role="img"
              aria-label={`${setupPct}%`}
              style={{
                position: 'relative',
                display: 'inline-grid',
                placeItems: 'center',
                width: 64,
                height: 64,
                flexShrink: 0
              }}
            >
              <svg width="64" height="64" aria-hidden="true" style={{ transform: 'rotate(-90deg)' }}>
                <circle cx="32" cy="32" r="28.5" fill="none" stroke="var(--cmp-border)" strokeWidth="7" />
                <circle
                  cx="32"
                  cy="32"
                  r="28.5"
                  fill="none"
                  stroke="var(--cmp-accent)"
                  strokeWidth="7"
                  strokeLinecap="round"
                  strokeDasharray={`${(setupPct / 100) * 179.07} 179.07`}
                />
              </svg>
              <span style={{ position: 'absolute', fontSize: 14, fontWeight: 800 }}>
                {setupDone}/{setupTotal}
              </span>
            </span>

            <div style={{ flex: 1, minWidth: 220 }}>
              <h2 style={{ fontSize: 17, margin: 0 }}>Finish setting up CMP Connect</h2>
              <p className="muted" style={{ margin: '2px 0 0', fontSize: 14 }}>
                A few steps that make listings safer, faster to manage and easier to find.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setSetupHidden(true)}
            >
              Hide for now
            </button>
          </div>

          <ul className="setup-list">
            {setupItems.map((s) => (
              <li key={s.label}>
                <NavLink to={s.href || '/account'} data-done={s.done ? 'true' : undefined} data-next={s === nextSetup ? 'true' : undefined}>
                  <span className="setup-check" aria-hidden>
                    {s.done ? <Check size={14} /> : null}
                  </span>
                  <span style={{ flex: 1 }}>{s.label}</span>
                  {s === nextSetup && <span className="setup-next">Start <ArrowRight size={13} /></span>}
                </NavLink>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* 4 KPI Grid */}
      <div className="kpi-grid">
        <NavLink to="/properties" className="card kpi-tile">
          <span className="kpi-icon">
            <Building size={18} />
          </span>
          <span style={{ display: 'grid', gap: 2 }}>
            <span className="muted" style={{ fontSize: 13, fontWeight: 600 }}>Live properties</span>
            <span style={{ fontSize: 26, fontWeight: 800, letterSpacing: '-0.02em', color: 'var(--cmp-text)' }}>
              {liveListingsCount}
            </span>
            <span className="faint" style={{ fontSize: 12 }}>
              {totalListingsCount} in your portfolio
            </span>
          </span>
        </NavLink>

        {/* Insights sirf Owner/Director/Admin ke paas — baqi (leads.view) ko Enquiries list par */}
        <NavLink
          to={can('insights.leads_view') || can('insights.listings_view') ? '/growth/insights' : can('leads.view') ? '/clients/enquiries' : '/'}
          className="card kpi-tile"
        >
          <span className="kpi-icon">
            <Phone size={18} />
          </span>
          <span style={{ display: 'grid', gap: 2 }}>
            <span className="muted" style={{ fontSize: 13, fontWeight: 600 }}>Enquiries, 30 days</span>
            <span style={{ fontSize: 26, fontWeight: 800, letterSpacing: '-0.02em', color: 'var(--cmp-text)' }}>
              {enquiries30d ?? '—'}
            </span>
            {enquiriesChangePct != null ? (
              <span style={{ fontSize: 12, fontWeight: 700, color: enquiries30d >= enquiriesPrev30d ? 'var(--cmp-success)' : 'var(--cmp-danger)' }}>
                {enquiries30d >= enquiriesPrev30d ? '▲' : '▼'} {enquiriesChangePct}% vs last 30 days
              </span>
            ) : (
              <span className="faint" style={{ fontSize: 12 }}>Last 30 days</span>
            )}
          </span>
        </NavLink>

        <NavLink to="/clients/pipeline" className="card kpi-tile">
          <span className="kpi-icon">
            <Users size={18} />
          </span>
          <span style={{ display: 'grid', gap: 2 }}>
            <span className="muted" style={{ fontSize: 13, fontWeight: 600 }}>Qualified clients</span>
            <span style={{ fontSize: 26, fontWeight: 800, letterSpacing: '-0.02em', color: 'var(--cmp-text)' }}>
              {homeData?.qualifiedClients ?? '—'}
            </span>
            <span className="faint" style={{ fontSize: 12 }}>
              {newEnquiries != null ? `${newEnquiries} new enquiries waiting` : 'Enquiries'}
            </span>
          </span>
        </NavLink>

        <NavLink to="/wallet" className="card kpi-tile">
          <span className="kpi-icon">
            <Coins size={18} />
          </span>
          <span style={{ display: 'grid', gap: 2 }}>
            <span className="muted" style={{ fontSize: 13, fontWeight: 600 }}>Credits</span>
            <span style={{ fontSize: 26, fontWeight: 800, letterSpacing: '-0.02em', color: 'var(--cmp-text)' }}>
              {creditsBalance != null ? Number(creditsBalance).toLocaleString('en-AE') : '—'}
            </span>
            <span className="faint" style={{ fontSize: 12 }}>
              {creditsDaysLeft != null
                ? `Expire in ${creditsDaysLeft} days`
                : walletBalance != null
                  ? (planMonthly ? `${subscription?.plan?.name || 'Package'} adds ${planMonthly.toLocaleString('en-AE')} a month` : 'Credit balance')
                  : 'Choose a package to get credits'}
            </span>
          </span>
        </NavLink>
      </div>

      {/* Needs You (full width) */}
      <div>
        {/* Needs You Card */}
        <section className="card" style={{ padding: 0 }}>
          <div className="section-head">
            <h2>Needs you</h2>
            <span className="count-badge">{needsYouList.length}</span>
          </div>

          {isLoading && !homeData ? (
            <SkeletonList rows={4} action label="Getting your day ready" style={{ padding: '4px 20px 20px' }} />
          ) : needsYouList.length === 0 ? (
            <p className="muted" style={{ padding: '0 20px 20px' }}>You’re all caught up.</p>
          ) : (
            <ul className="priority-list">
              {needsYouList.slice(0, 12).map((item, idx) => {
                const sev = resolveSeverityInfo(item.severity);
                return (
                  <li key={item.id || idx}>
                    <span
                      className="priority-icon"
                      style={{ color: sev.color, background: sev.bg }}
                    >
                      <AlertTriangle size={17} />
                    </span>

                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: 'block', fontWeight: 600, fontSize: 14 }}>
                        {item.title || item.text}
                      </span>
                      {item.detail && (
                        <span className="muted" style={{ display: 'block', fontSize: 13 }}>
                          {item.detail}
                        </span>
                      )}
                    </span>

                    <span className="severity" style={{ color: sev.color }}>
                      {sev.label}
                    </span>

                    <NavLink to={resolveNeedsYouUrl(item)} className="btn btn-outline btn-sm">
                      {resolveNeedsYouActionLabel(item)}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          )}
          {needsYouList.length > 12 && (
            <p className="faint" style={{ padding: '0 20px 16px', margin: 0, fontSize: 13 }}>
              And {needsYouList.length - 12} more.
            </p>
          )}
        </section>
      </div>

      {/* Best Performing Properties */}
      <section style={{ marginTop: 24 }}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <h2 style={{ fontSize: 18, margin: 0 }}>Best performing properties</h2>
          <NavLink to="/properties" className="btn btn-ghost btn-sm">
            All properties
          </NavLink>
        </div>

        <div className="top-properties">
          {topProperties.length === 0 && !isLoading && (
            <p className="muted" style={{ fontSize: 13, margin: 0 }}>No published properties yet. Your best performers will show here.</p>
          )}
          {topProperties.slice(0, 4).map((l, i) => {
            const photoUrl = l.coverImageWatermarked || l.coverImage || l.image || l.photo;
            const price = l.price;
            const leads = l.leads30d ?? l.leads ?? null;
            const views = l.views30d ?? l.views ?? null;

            return (
              <NavLink
                key={l.id}
                to={`/properties/${l.id}/edit`}
                className="card top-property"
              >
                <span className="rank">{i + 1}</span>
                {photoUrl ? (
                  <img src={photoUrl} alt="" loading="lazy" />
                ) : (
                  <span className="img-fallback" />
                )}
                <span style={{ display: 'grid', gap: 2, minWidth: 0 }}>
                  <strong
                    style={{
                      fontSize: 14,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis'
                    }}
                  >
                    {l.title || 'Untitled Property'}
                  </strong>
                  <span className="muted" style={{ fontSize: 13 }}>
                    {l.location || l.community || 'Dubai'} · {formatPriceCompact(price)}
                  </span>
                  <span style={{ fontSize: 13 }}>
                    <strong>{leads ?? '—'}</strong> enquiries · <strong>{views != null ? Number(views).toLocaleString('en-AE') : '—'}</strong> views
                  </span>
                </span>
              </NavLink>
            );
          })}
        </div>
      </section>

      {/* Footer Team info */}
      {homeData?.teamAgents?.length > 0 && (
        <p className="faint" style={{ fontSize: 12, marginTop: 20 }}>
          Agents on your team: {homeData.teamAgents.join(', ')}.
        </p>
      )}
    </>
  );
}
