import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useApp } from '../../context/AppContext';
import {
  Home,
  Building,
  Users,
  Briefcase,
  TrendingUp,
  CreditCard,
  UserCheck,
  HelpCircle,
  Settings,
  Radio,
  DollarSign,
  Sparkles,
  PanelLeftClose,
  PanelLeftOpen,
  Building2,
  MessagesSquare,
  MoreHorizontal
} from 'lucide-react';

// Phone bottom nav: how many main items stay in the bar (the rest go under More)
const PHONE_PRIMARY = 4;

export default function AppRail({ isExpanded = false, onToggleExpand }) {
  const { platform, account, can, hasAny, isDeveloper } = useApp();
  const location = useLocation();
  const isRto = !isDeveloper && (platform === 'auctions' || location.pathname.startsWith('/rto'));
  const sideLabel = isDeveloper ? 'Developer' : isRto ? 'Real Time' : 'Listings';

  const p = location.pathname;
  // Phone bottom nav: the first PHONE_PRIMARY main items stay in the bar; the rest + Help / Account go under "More"
  const [moreOpen, setMoreOpen] = useState(false);
  useEffect(() => { setMoreOpen(false); }, [p, platform]);
  const show = (allowed) => !account || allowed;

  const main = (isDeveloper ? [
    { to: '/developer', end: true, icon: Home, label: 'Home' },
    { to: '/developer/projects', icon: Building2, label: 'Projects', active: (a) => a || p.startsWith('/developer/availability') },
    { to: '/developer/enquiries', icon: MessagesSquare, label: 'Buyers' },
    { to: '/developer/team', icon: UserCheck, label: 'Team' },
    { to: '/wallet', icon: CreditCard, label: 'Wallet', active: (a) => a || p === '/billing' }
  ] : !isRto ? [
    { to: '/', end: true, icon: Home, label: 'Home' },
    show(hasAny('listings.view', 'listings.create')) && { to: '/properties', icon: Building, label: 'Properties' },
    show(can('leads.view')) && { to: '/clients', icon: Users, label: 'Clients' },
    show(can('transactions.view')) && { to: '/transactions', icon: Briefcase, label: 'Transactions' },
    show(hasAny('insights.listings_view', 'insights.leads_view', 'listings.spotlight')) && { to: '/growth', icon: TrendingUp, label: 'Growth' },
    show(hasAny('contracts.view', 'credits.calculator', 'credits.history_view')) && { to: '/wallet', icon: CreditCard, label: 'Wallet', active: (a) => a || p === '/billing' },
    show(can('team.view')) && { to: '/members', icon: Users, label: 'Members', active: (a) => a || p.startsWith('/team/members') },
    show(hasAny('insights.agents_view', 'roles.view')) && { to: '/team', icon: UserCheck, label: 'Team', active: (a) => a && !p.startsWith('/team/members') }
  ] : [
    show(can('listings.view')) && { to: '/rto/desk', icon: Radio, label: 'Live desk' },
    show(can('listings.view')) && { to: '/rto', end: true, icon: Building, label: 'Entries' },
    show(hasAny('leads.view', 'contracts.view', 'transactions.view', 'listings.view')) && {
      to: '/rto/offers', icon: DollarSign, label: 'Offers',
      active: (a) => a || p.startsWith('/rto/bidders') || p.startsWith('/rto/cheques')
    },
    show(can('listings.view')) && { to: '/rto/results', icon: Sparkles, label: 'Results' },
    show(can('team.view')) && { to: '/rto/members', icon: Users, label: 'Members' },
    show(hasAny('insights.agents_view', 'roles.view')) && { to: '/rto/team', icon: UserCheck, label: 'Team' }
  ]).filter(Boolean);

  const bottom = [
    { to: '/help', icon: HelpCircle, label: 'Help', title: 'Help & Guides' },
    {
      to: isDeveloper ? '/developer/profile' : '/account', icon: Settings, label: 'Account',
      title: isDeveloper ? 'Developer account' : 'Agency Account',
      active: (a) => a || (isDeveloper && p.startsWith('/account'))
    }
  ];
  const overflow = [...main.slice(PHONE_PRIMARY), ...bottom];
  // Same matching as NavLink (prefix unless `end`), for the "More" button's active state
  const isOn = (it) => {
    const m = it.end ? p === it.to : p === it.to || p.startsWith(`${it.to.replace(/\/$/, '')}/`);
    return it.active ? it.active(m) : m;
  };
  const moreActive = overflow.some(isOn);

  return (
    <nav
      className={`app-rail ${isExpanded ? 'expanded' : 'collapsed'}`}
      aria-label="Main"
      data-side={isRto ? 'rto' : 'listings'}
    >
      <div className="rail-top">
        <NavLink className="rail-logo" aria-label="Home" to={isDeveloper ? '/developer' : isRto ? '/rto' : '/'}>
          <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true" style={{ flexShrink: 0 }}>
            <path
              d="M4 15 L16 5 L28 15 V27 a1 1 0 0 1-1 1 H5 a1 1 0 0 1-1-1 Z"
              fill="none"
              stroke={isRto ? '#E3A972' : '#6ED4A1'}
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
            <circle cx="16" cy="19" r="5" fill={isRto ? '#6ED4A1' : '#E3A972'} />
          </svg>
          {isExpanded && (
            <div className="rail-brand-text">
              <span className="rail-brand-title">CMP Connect</span>
              <span className="rail-side-inline">{sideLabel}</span>
            </div>
          )}
        </NavLink>
      </div>

      {!isExpanded && (
        <span className="rail-side">{sideLabel}</span>
      )}

      <div className="rail-group">
        {main.map((it, i) => (
          <NavLink
            key={it.to}
            to={it.to}
            end={it.end}
            className={({ isActive }) => `rail-link ${it.active ? (it.active(isActive) ? 'active' : '') : isActive ? 'active' : ''}${i >= PHONE_PRIMARY ? ' rail-overflow' : ''}`}
            title={it.title || it.label}
          >
            <it.icon size={19} />
            <span>{it.label}</span>
          </NavLink>
        ))}
        {/* Phone bottom nav: 4 main items + More (the rest in a sheet) */}
        <button
          type="button"
          className={`rail-link rail-more${moreActive ? ' active' : ''}`}
          aria-expanded={moreOpen}
          aria-haspopup="true"
          onClick={() => setMoreOpen((v) => !v)}
        >
          <MoreHorizontal size={19} />
          <span>More</span>
        </button>
      </div>

      <div className="rail-group rail-bottom">
        {onToggleExpand && (
          <button
            type="button"
            className="rail-toggle-btn"
            onClick={onToggleExpand}
            title={isExpanded ? 'Collapse sidebar' : 'Expand sidebar'}
            aria-label={isExpanded ? 'Collapse sidebar' : 'Expand sidebar'}
          >
            {isExpanded ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
          </button>
        )}
        {bottom.map((it) => (
          <NavLink
            key={it.to}
            to={it.to}
            className={({ isActive }) => `rail-link rail-overflow ${it.active ? (it.active(isActive) ? 'active' : '') : isActive ? 'active' : ''}`}
            title={it.title || it.label}
          >
            <it.icon size={19} />
            <span>{it.label}</span>
          </NavLink>
        ))}
      </div>

      {moreOpen && (
        <>
          <div className="rail-more-backdrop" aria-hidden="true" onClick={() => setMoreOpen(false)} />
          <div className="rail-more-sheet" aria-label="More pages">
            {overflow.map((it) => (
              <NavLink
                key={it.to}
                to={it.to}
                end={it.end}
                onClick={() => setMoreOpen(false)}
                className={({ isActive }) => `rail-more-item${(it.active ? it.active(isActive) : isActive) ? ' active' : ''}`}
              >
                <it.icon size={19} />
                <span>{it.title || it.label}</span>
              </NavLink>
            ))}
          </div>
        </>
      )}
    </nav>
  );
}
