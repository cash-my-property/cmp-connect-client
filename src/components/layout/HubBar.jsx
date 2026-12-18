import React, { useState, useRef, useEffect } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useApp } from '../../context/AppContext';
import { isManagedPlan } from '../../utils/billing';
import cmpConnectApi from '../../services/cmpConnectApi';
import { FreeAllowancePill, FreeAllowanceChip } from '../common/FreeAllowance';
import { RT_RESYNC, onRealtime, useRealtime } from '../../services/realtime';
import { Skel } from '../common/Skeleton';
import {
  Search,
  Coins,
  Bell,
  Sun,
  Moon,
  HelpCircle,
  Building,
  Radio,
  Plus,
  LogOut,
  Settings
} from 'lucide-react';

export default function HubBar() {
  const {
    platform,
    setPlatform,
    theme,
    toggleTheme,
    setIsSearchOpen,
    setIsNotificationsOpen,
    agency,
    logout,
    account,
    can,
    hasAny,
    authToken,
    isDeveloper,
    workspace,
    subscription,
    subscriptionLoading,
    walletBalance
  } = useApp();

  // Credits chip: balance badle to chhota "+500 / −60" flash (publish, top-up, real-time)
  const prevBalance = useRef(null);
  const [balanceDelta, setBalanceDelta] = useState(null);
  useEffect(() => {
    const now = walletBalance == null ? null : Number(walletBalance);
    const before = prevBalance.current;
    prevBalance.current = now;
    if (before == null || now == null || before === now) return undefined;
    setBalanceDelta({ n: now - before, k: Date.now() });
    const t = setTimeout(() => setBalanceDelta(null), 2600);
    return () => clearTimeout(t);
  }, [walletBalance]);

  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);

  // Live bell: real unread count — mount pe + har 60s (sirf tab visible ho tab)
  const [liveUnread, setLiveUnread] = useState(0);
  useEffect(() => {
    if (!authToken) return undefined;
    let cancelled = false;
    const fetchCount = () => {
      if (document.visibilityState === 'hidden') return;
      cmpConnectApi.getUnreadNotificationCount(authToken)
        .then((res) => {
          if (!cancelled) setLiveUnread(Number(res?.data?.unread) || 0);
        })
        .catch(() => {});
    };
    fetchCount();
    const timer = setInterval(fetchCount, 60000);
    // tab wapas aaye ya drawer/page ne kuch read kiya → turant refresh
    const onVisible = () => {
      if (document.visibilityState === 'visible') fetchCount();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('cmp:notifications-changed', fetchCount);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('cmp:notifications-changed', fetchCount);
    };
  }, [authToken]);

  // Real-time: nayi notification → count foran (payload mein unread); reconnect par dobara poochho
  useRealtime('notification:new', (p) => { if (p?.unread != null) setLiveUnread(Number(p.unread) || 0); });
  useRealtime(RT_RESYNC, () => window.dispatchEvent(new Event('cmp:notifications-changed')));

  // Messages tab badge: buyer threads jin mein unread hai — GET /messages/unread-count (har 60s + page ka signal)
  const canSeeMessages = !account || can('leads.view');
  const [msgUnread, setMsgUnread] = useState(0);
  useEffect(() => {
    if (!authToken || !account || !canSeeMessages) { setMsgUnread(0); return undefined; }
    let cancelled = false;
    const fetchCount = () => {
      if (document.visibilityState === 'hidden') return;
      cmpConnectApi.getMessagesUnreadCount()
        .then((res) => { if (!cancelled) setMsgUnread(Number(res?.data?.threads) || 0); })
        .catch(() => {});
    };
    fetchCount();
    const timer = setInterval(fetchCount, 60000);
    window.addEventListener('cmp:messages-changed', fetchCount);
    // Real-time: naya message / parh liya / assign-close → badge dobara
    const offs = ['message:new', 'message:read', 'conversation:updated', RT_RESYNC].map((ev) => onRealtime(ev, fetchCount));
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener('cmp:messages-changed', fetchCount);
      offs.forEach((off) => off());
    };
  }, [authToken, account, canSeeMessages]);
  const bellCount = liveUnread;
  const userMenuRef = useRef(null);

  const location = useLocation();
  const navigate = useNavigate();
  const pathname = location.pathname;

  // Close user menu on outside click
  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) {
        setIsUserMenuOpen(false);
      }
    };
    // Keyboard: Esc se menu band
    const handleEsc = (e) => { if (e.key === 'Escape') setIsUserMenuOpen(false); };
    if (isUserMenuOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
      document.addEventListener('keydown', handleEsc);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isUserMenuOpen]);

  const handleSignOut = () => {
    setIsUserMenuOpen(false);
    logout();
    navigate('/signin');
  };

  // Derive active hub information based on current URL path
  const getHubInfo = () => {
    if (isDeveloper) {
      if (pathname.startsWith('/developer/projects') || pathname.startsWith('/developer/availability')) {
        return {
          title: 'Projects',
          blurb: 'Every project you sell, its units, payment plan and registration.',
          tabs: [{ label: 'Portfolio', path: '/developer/projects' }, { label: 'Availability', path: '/developer/availability' }]
        };
      }
      if (pathname.startsWith('/developer/enquiries')) {
        return { title: 'Buyers', blurb: 'Enquiries on your projects, in one inbox for your sales team.', tabs: [] };
      }
      if (pathname.startsWith('/developer/team')) {
        return { title: 'Team', blurb: 'Who can get into your account, and which of them buyers see on a project.', tabs: [] };
      }
      if (pathname.startsWith('/developer/profile') || pathname.startsWith('/account')) {
        return {
          title: 'Account',
          blurb: 'Your developer details, sign-in security and what you get notified about.',
          tabs: [
            { label: 'Developer profile', path: '/developer/profile' },
            { label: 'Sign-in & security', path: '/account/security' },
            { label: 'Notifications', path: '/account/notifications' }
          ]
        };
      }
      if (pathname === '/developer') {
        return { title: 'Home', blurb: 'What needs you today, and how your projects are selling.', tabs: [{ label: 'Today', path: '/developer' }] };
      }
    }
    if (pathname.startsWith('/rto')) {
      const isNew = pathname === '/rto/new' || pathname.endsWith('/edit');
      const isTeam = pathname === '/rto/team' || pathname.startsWith('/rto/team/');
      const isMembers = pathname === '/rto/members' || pathname.startsWith('/rto/members/');
      const isEntries = pathname === '/rto/entries' || pathname === '/rto';
      const isResults = pathname === '/rto/results';
      const isOffers = pathname === '/rto/offers' || pathname === '/rto/bidders' || pathname === '/rto/cheques';
      const isDesk = pathname === '/rto/desk';
      const isDetail = pathname.startsWith('/rto/') && !isNew && !isTeam && !isMembers && !isEntries && !isResults && !isOffers && !isDesk;

      if (isMembers) {
        return {
          title: 'Members',
          blurb: 'Manage your agency team members, invitations, roles and RERA verification.',
          tabs: []
        };
      }

      if (isTeam) {
        const rtoTeamTabs = [];
        if (!account || can('insights.agents_view')) rtoTeamTabs.push({ label: 'Leaderboard', path: '/rto/team' });
        if (!account || can('roles.view')) rtoTeamTabs.push({ label: 'Roles & access', path: '/rto/team/roles' });
        return {
          title: 'Team',
          blurb: 'How your people are performing on Real Time Offer and what they can access.',
          tabs: rtoTeamTabs
        };
      }

      let title = 'Real Time Offer';
      let blurb = 'Real-Time Offers managed by CMP. Enter properties and monitor live buyer offers.';

      if (isNew) {
        title = 'Enter a property';
        blurb = 'Submit an agency property for a Real-Time Offer managed by CMP.';
      } else if (isDetail) {
        title = 'Live Desk';
        blurb = 'Live Real-Time Offer countdown, buyer offers, agency approval and property details.';
      } else if (isDesk) {
        title = 'Live Desk';
        blurb = 'Every property of yours taking instant offers against a live countdown clock.';
      } else if (isEntries) {
        title = 'Real Time Offer Entries';
        blurb = 'Properties submitted by your agency for Real-Time Offers managed by CMP.';
      } else if (isResults) {
        title = 'Real-Time Offer Results';
        blurb = 'Closed Real-Time Offers, final sale prices and performance history.';
      } else if (isOffers) {
        title = 'Offers';
        blurb = 'Registered buyers, live offer activity, identity verification and 10% security deposit cheques.';
      }

      const tabs = [];
      if (!account || can('listings.view')) {
        tabs.push({ label: 'Live desk', path: '/rto/desk' });
        tabs.push({ label: 'Entries', path: '/rto' });
      }
      if (!account || can('listings.view')) {
        tabs.push({ label: 'Offers', path: '/rto/offers' });
      }
      if (!account || can('listings.view')) {
        tabs.push({ label: 'Results', path: '/rto/results' });
      }

      return {
        title,
        blurb,
        tabs
      };
    }
    if (pathname.startsWith('/properties')) {
      const tabs = [];
      if (!account || can('listings.view')) {
        tabs.push({ label: 'Portfolio', path: '/properties' });
        tabs.push({ label: 'Compliance', path: '/properties/compliance' });
      }
      if (!account || can('listings.archive') || can('listings.view')) {
        tabs.push({ label: 'Archive', path: '/properties/archive' });
      }
      if (!account || can('company.watermark')) {
        tabs.push({ label: 'Brand kit', path: '/properties/brand-kit' });
      }

      return {
        title: 'Properties',
        blurb: 'Every property you market, its compliance and your brand on its photos.',
        tabs
      };
    }
    if (pathname.startsWith('/clients')) {
      const tabs = [];
      if (!account || can('leads.view')) {
        tabs.push({ label: 'Enquiries', path: '/clients/enquiries' });
        tabs.push({ label: 'Pipeline', path: '/clients' });
        tabs.push({ label: 'Contacts', path: '/clients/contacts' });
      }
      if (!account || can('leads.whatsapp_view') || can('leads.call_view') || can('leads.view')) {
        tabs.push({ label: 'Messages', path: '/clients/messages', badge: msgUnread });
      }

      return {
        title: 'Clients',
        blurb: 'Enquiries in, contacts kept, clients moved towards a deal.',
        tabs
      };
    }
    if (pathname.startsWith('/transactions')) {
      return {
        title: 'Transactions',
        blurb: 'Deals your agents closed on your Cash My Property listings.',
        tabs: []
      };
    }
    if (pathname.startsWith('/growth') || pathname.startsWith('/market') || pathname.startsWith('/insights')) {
      const tabs = [];
      if (!account || can('insights.listings_view')) {
        tabs.push({ label: 'Performance', path: '/growth' });
        tabs.push({ label: 'Market standing', path: '/growth/market' });
      }
      if (!account || can('insights.leads_view')) {
        tabs.push({ label: 'Enquiry insights', path: '/growth/insights' });
      }
      if (!account || can('listings.view')) {
        tabs.push({ label: 'Smart Boost', path: '/growth/smart-boost' });
      }
      if (!account || can('listings.spotlight')) {
        tabs.push({ label: 'Community Spotlight', path: '/growth/spotlight' });
        tabs.push({ label: 'Spotlighted', path: '/growth/spotlighted' });
      }

      return {
        title: 'Growth',
        blurb: 'Where your enquiries come from and how to get more of them.',
        tabs
      };
    }
    if (pathname.startsWith('/wallet') || pathname === '/billing') {
      const tabs = [];
      if (!account || can('contracts.view') || can('credits.calculator') || can('credits.history_view')) {
        tabs.push({ label: 'Balance & plan', path: '/wallet' });
      }
      // Package (Stripe) — har member dekh sakta hai
      tabs.push({ label: 'Billing', path: '/billing' });
      if (!account || can('credits.history_view') || can('contracts.view')) {
        tabs.push({ label: 'Activity', path: '/wallet/activity' });
      }
      if (!account || can('credits.return_request') || can('contracts.view')) {
        tabs.push({ label: 'Refunds', path: '/wallet/refunds' });
      }
      if (!account || can('contracts.view')) {
        // Contract tab chhupa hai — backend ne Contracts feature hata diya (page /wallet/contract rakha hai)
        tabs.push({ label: 'Invoices', path: '/wallet/invoices' });
      }

      return {
        title: 'Wallet',
        blurb: 'Your credits, your plan with Cash My Property and its invoices.',
        tabs
      };
    }
    if (pathname.startsWith('/members') || pathname.startsWith('/team/members')) {
      return {
        title: 'Members',
        blurb: 'Manage your agency team members, invitations, roles and RERA verification.',
        tabs: []
      };
    }
    if (pathname.startsWith('/team')) {
      const teamTabs = [];
      if (!account || can('insights.agents_view')) teamTabs.push({ label: 'Leaderboard', path: '/team' });
      if (!account || can('roles.view')) teamTabs.push({ label: 'Roles & access', path: '/team/roles' });

      return {
        title: 'Team',
        blurb: 'How your people are performing and what they can access.',
        tabs: teamTabs
      };
    }
    if (pathname.startsWith('/account')) {
      const tabs = [];
      if (!account || can('company.view')) {
        tabs.push({ label: 'Agency profile', path: '/account' });
      }
      tabs.push({ label: 'Sign-in & security', path: '/account/security' });
      if (!account || can('team.notifications_manage') || can('company.view')) {
        tabs.push({ label: 'Notifications', path: '/account/notifications' });
      }

      return {
        title: 'Account',
        blurb: 'Your agency’s details, sign-in security and what you get notified about.',
        tabs
      };
    }
    if (pathname.startsWith('/help')) {
      return {
        title: 'Help',
        blurb: 'Guides, product updates and a person to talk to.',
        tabs: [
          { label: 'Guides', path: '/help' },
          { label: "What’s new", path: '/help/whats-new' }
        ]
      };
    }
    // Default to Home
    return {
      title: 'Home',
      blurb: 'What needs you today, and how the agency is doing.',
      tabs: [
        { label: 'Today', path: '/' },
        { label: 'Activity log', path: '/activity' }
      ]
    };
  };

  const hub = getHubInfo();

  // Real Time Offer: sirf agency + listings.view (backend rtoRoutes) — warna switch ke baad 403 / redirect
  const canUseRto = !account || (account.accountType === 'AGENCY' && can('listings.view'));
  const handlePlatformChange = (targetPlatform) => {
    if (targetPlatform === 'auctions' && !canUseRto) return;
    setPlatform(targetPlatform);
    if (targetPlatform === 'auctions') {
      navigate('/rto');
    } else {
      navigate('/');
    }
  };

  return (
    <header className="hub-bar">
      <div className="hub-bar-top">
        {/* Dual Platform Switcher — developer workspace mein Listings / Real Time nahi */}
        {!isDeveloper && (<nav className="platform-switch" aria-label="Platform">
          <button
            type="button"
            className={!pathname.startsWith('/rto') && platform === 'listings' ? 'active' : ''}
            onClick={() => handlePlatformChange('listings')}
          >
            <Building size={16} />
            <span>Listings</span>
          </button>
          {canUseRto && (
            <button
              type="button"
              className={pathname.startsWith('/rto') || platform === 'auctions' ? 'active' : ''}
              onClick={() => handlePlatformChange('auctions')}
            >
              <Radio size={16} />
              <span>Real Time Offer</span>
            </button>
          )}
        </nav>)}

        {/* Global Search Button */}
        <button
          type="button"
          className="search-trigger"
          onClick={() => setIsSearchOpen(true)}
          aria-label="Search or jump to a page (Ctrl K)"
        >
          <Search size={16} />
          <span>Search properties, clients, pages…</span>
          <kbd>Ctrl K</kbd>
        </button>

        {/* Actions / Wallet / Notifications / Profile */}
        <div className="row" style={{ gap: '8px', marginInlineStart: 'auto', alignItems: 'center' }}>
          {/* Free allowance ("pehli 5 muft") counter */}
          <FreeAllowancePill />

          {/* Wallet Pill */}
          {/* Live: balance ki API abhi nahi (per-listing kataai backend par baqi). organization.credits aaye to wahi;
              warna plan ho to plan ke mahana credits (GET /billing/subscription → plan.monthlyCredits); dono na hon to "—" */}
          {(() => {
            // Pehli load: "— credits" ki jagah skeleton
            if (account && subscriptionLoading && walletBalance == null) {
              return (
                <span className="wallet-pill" aria-busy="true" aria-label="Loading credits">
                  <Coins size={16} style={{ color: 'var(--cmp-accent)' }} />
                  <Skel width={56} height={12} />
                </span>
              );
            }
            const liveCredits = account?.organization?.credits;
            const hasCredits = liveCredits != null;
            // Plan wali company: wallet ka asal balance (GET /billing/subscription → wallet.balance)
            // Bina plan ke bhi top-up credits pade hon to dikhao (kharch ho sakte hain)
            const hasWallet = liveCredits == null && walletBalance != null && (isManagedPlan(subscription) || Number(walletBalance) > 0);
            if (hasWallet) {
              const monthly = Number(subscription?.plan?.monthlyCredits) || 0;
              return (
                <NavLink
                  to="/wallet"
                  className={`wallet-pill${walletBalance <= 0 ? ' empty' : ''}${balanceDelta ? (balanceDelta.n > 0 ? ' bump-up' : ' bump-down') : ''}`}
                  key={balanceDelta?.k || 'pill'}
                  title={`Credit balance${monthly ? ` · ${subscription.plan?.name || 'Package'} adds ${monthly.toLocaleString('en-US')} a month` : ''}`}
                >
                  <Coins size={16} style={{ color: walletBalance <= 0 ? 'var(--cmp-danger)' : 'var(--cmp-accent)' }} />
                  <strong>{Number(walletBalance).toLocaleString('en-US')}</strong>
                  <span className="faint" style={{ fontSize: '12px' }}>credits</span>
                  {balanceDelta && (
                    <span className={`wallet-delta ${balanceDelta.n > 0 ? 'up' : 'down'}`} aria-live="polite">
                      {balanceDelta.n > 0 ? '+' : '−'}{Math.abs(balanceDelta.n).toLocaleString('en-US')}
                    </span>
                  )}
                </NavLink>
              );
            }
            const credits = liveCredits;
            const days = account?.organization?.creditsExpiryDays;
            return (
              <NavLink
                to="/wallet"
                className="wallet-pill"
                title={hasCredits && days != null ? `Credits expire in ${days} days` : 'Wallet coming soon'}
              >
                <Coins size={16} style={{ color: 'var(--cmp-accent)' }} />
                <strong>{hasCredits ? Number(credits || 0).toLocaleString('en-US') : '—'}</strong>
                <span className="faint" style={{ fontSize: '12px' }}>
                  credits{hasCredits && days != null ? ` · ${days}d` : ''}
                </span>
              </NavLink>
            );
          })()}

          {/* Notifications Button */}
          <button
            type="button"
            className="icon-button"
            aria-label="Notifications"
            onClick={() => setIsNotificationsOpen(true)}
          >
            <Bell size={18} />
            {bellCount > 0 && (
              <span className="dot-count">
                {bellCount > 9 ? '9+' : bellCount}
              </span>
            )}
          </button>

          {/* Theme Toggle Button */}
          <button
            type="button"
            className="icon-button hide-on-phone"
            aria-label="Toggle dark mode"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            style={{ position: 'relative' }}
          >
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'transform 0.4s cubic-bezier(0.34, 1.56, 0.64, 1)'
              }}
            >
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </span>
          </button>

          {/* Help Button */}
          <NavLink to="/help" className="icon-button hide-on-phone" aria-label="Help">
            <HelpCircle size={18} />
          </NavLink>

          {/* User Profile Avatar & Dropdown */}
          <div style={{ position: 'relative' }} ref={userMenuRef}>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => setIsUserMenuOpen((prev) => !prev)}
              style={{
                width: '38px',
                height: '38px',
                padding: 0,
                borderRadius: '50%',
                border: isUserMenuOpen ? '2px solid var(--cmp-brand)' : '1px solid var(--cmp-border)',
                background: 'var(--cmp-brand-subtle)',
                color: 'var(--cmp-brand)',
                fontWeight: 700,
                fontSize: '13px',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
              title={`${agency.currentUser.name} (${agency.currentUser.role})`}
              aria-label="User account menu"
              aria-expanded={isUserMenuOpen}
            >
              {agency.currentUser.initials}
            </button>

            {isUserMenuOpen && (
              <div
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 8px)',
                  right: 0,
                  width: '260px',
                  backgroundColor: 'var(--cmp-surface)',
                  border: '1px solid var(--cmp-border)',
                  borderRadius: '10px',
                  boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.15), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
                  padding: '12px',
                  zIndex: 1000,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px'
                }}
              >
                <div style={{ padding: '4px 6px', borderBottom: '1px solid var(--cmp-border)', paddingBottom: '10px' }}>
                  <p style={{ margin: 0, fontWeight: 600, fontSize: '14px', color: 'var(--cmp-text)' }}>
                    {agency.currentUser.name}
                  </p>
                  <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--cmp-text-muted)' }}>
                    {agency.currentUser.role}
                  </p>
                  <p style={{ margin: '4px 0 0', fontSize: '11.5px', color: 'var(--cmp-text-faint)', wordBreak: 'break-all' }}>
                    {agency.currentUser.email}
                  </p>
                </div>

                <NavLink
                  to={isDeveloper ? "/developer/profile" : "/account"}
                  onClick={() => setIsUserMenuOpen(false)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    color: 'var(--cmp-text)',
                    textDecoration: 'none',
                    fontSize: '13px',
                    transition: 'background-color 0.15s ease'
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--cmp-surface-sunken)')}
                  onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                >
                  <Settings size={15} style={{ color: 'var(--cmp-text-muted)' }} />
                  <span>{isDeveloper ? "Developer profile & settings" : "Agency Profile & Settings"}</span>
                </NavLink>

                {/* Phone: theme + help live here (the header icons are hidden to keep the header on one line) */}
                <button
                  type="button"
                  className="phone-only user-menu-item"
                  onClick={() => { toggleTheme(); setIsUserMenuOpen(false); }}
                >
                  {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
                  <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
                </button>
                <NavLink to="/help" className="phone-only user-menu-item" onClick={() => setIsUserMenuOpen(false)}>
                  <HelpCircle size={15} />
                  <span>Help</span>
                </NavLink>

                <p style={{ margin: 0, padding: "4px 10px", fontSize: "12px", color: "var(--cmp-text-faint)" }}>
                  Workspace: {isDeveloper ? "Developer" : "Real estate company"}
                </p>

                <button
                  type="button"
                  onClick={handleSignOut}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: 'transparent',
                    color: 'var(--cmp-danger, #ef4444)',
                    fontSize: '13px',
                    fontWeight: 500,
                    cursor: 'pointer',
                    textAlign: 'left',
                    transition: 'background-color 0.15s ease'
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'color-mix(in srgb, var(--cmp-danger, #ef4444) 10%, transparent)')}
                  onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                >
                  <LogOut size={15} />
                  <span>Sign out</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Hub Title and Sub-Tabs */}
      <div className="hub-bar-main">
        <div style={{ minWidth: 0 }}>
          <p className="hub-eyebrow">{hub.title}</p>
          <p className="hub-blurb">{hub.blurb}</p>
        </div>

        {pathname.startsWith('/properties') && (!account || can('listings.create')) && (
          <div className="row" style={{ gap: 10, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <FreeAllowanceChip kind="LISTING" />
            <NavLink to="/properties/new" className="btn btn-primary btn-sm">
              <Plus size={15} />
              <span>Add property</span>
            </NavLink>
          </div>
        )}
        {pathname.startsWith('/rto') && (!account || can('listings.create')) && (
          <div className="row" style={{ gap: 10, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <FreeAllowanceChip kind="RTO" />
            <NavLink to="/rto/new" className="btn btn-accent btn-sm">
              <Plus size={15} />
              <span>Enter a property</span>
            </NavLink>
          </div>
        )}
      </div>

      <nav className="hub-tabs" aria-label={`${hub.title} sections`}>
        {hub.tabs.map((tab) => (
          <NavLink
            key={tab.path}
            to={tab.path}
            end={tab.path === '/developer' || tab.path === '/developer/profile' || tab.path === '/' || tab.path === '/properties' || tab.path === '/clients' || tab.path === '/growth' || tab.path === '/wallet' || tab.path === '/team' || tab.path === '/rto/team' || tab.path === '/account' || tab.path === '/help' || tab.path === '/rto'}
            className={({ isActive }) =>
              isActive ||
              (tab.path === '/developer/projects' && pathname.startsWith('/developer/projects/')) ||
              (tab.path === '/rto/offers' &&
                (pathname.startsWith('/rto/bidders') || pathname.startsWith('/rto/cheques')))
                ? 'active'
                : ''
            }
          >
            {tab.label}
            {tab.badge > 0 && (
              <span className="badge badge-accent" style={{ marginInlineStart: 6, minWidth: 18, justifyContent: 'center', padding: '0 6px' }} aria-label={`${tab.badge} unread`}>
                {tab.badge > 99 ? '99+' : tab.badge}
              </span>
            )}
          </NavLink>
        ))}
      </nav>
    </header>
  );
}
