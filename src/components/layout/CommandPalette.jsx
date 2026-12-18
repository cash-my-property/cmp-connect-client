import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../context/AppContext';
import {
  Search,
  Building,
  Users,
  Home,
  Radio,
  CreditCard,
  Settings,
  HelpCircle,
  X,
  ArrowRight,
  Loader2,
  Shield
} from 'lucide-react';
import cmpConnectApi from '../../services/cmpConnectApi';

const EMPTY = { listings: [], members: [], clients: [] };
const STAGE = { NEW: 'New', CONTACTED: 'Contacted', QUALIFIED: 'Qualified', UNQUALIFIED: 'Unqualified' };

export default function CommandPalette() {
  const {
    isSearchOpen,
    setIsSearchOpen,
    authToken,
    account,
    can,
    hasAny,
    isDeveloper
  } = useApp();
  const [query, setQuery] = useState('');
  const [liveResults, setLiveResults] = useState(EMPTY);
  const [isSearchingLive, setIsSearchingLive] = useState(false);
  const navigate = useNavigate();
  const inputRef = useRef(null);

  useEffect(() => {
    if (isSearchOpen) {
      setQuery('');
      setLiveResults(EMPTY);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [isSearchOpen]);

  // Live search debounced query
  useEffect(() => {
    if (!authToken || !isSearchOpen) return;
    const clean = query.trim();
    if (clean.length < 2) {
      setLiveResults(EMPTY);
      setIsSearchingLive(false);
      return;
    }

    setIsSearchingLive(true);
    const timer = setTimeout(async () => {
      try {
        const res = await cmpConnectApi.globalSearch(clean, authToken);
        const data = res?.data || res || {};
        setLiveResults({
          listings: Array.isArray(data.listings) ? data.listings : [],
          members: Array.isArray(data.members) ? data.members : [],
          clients: Array.isArray(data.clients) ? data.clients : []
        });
      } catch (err) {
        console.warn('[CommandPalette] Live search error:', err.message);
        setLiveResults(EMPTY);
      } finally {
        setIsSearchingLive(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [query, authToken, isSearchOpen]);

  if (!isSearchOpen) return null;

  // Developer workspace: agency pages par bhejne se seedha /developer redirect hota tha
  const developerPages = [
    { title: 'Developer home', path: '/developer', icon: Home, category: 'Pages' },
    { title: 'Projects', path: '/developer/projects', icon: Building, category: 'Pages' },
    { title: 'Add new project', path: '/developer/projects/new', icon: Building, category: 'Pages', perm: () => !account || can('listings.create') },
    { title: 'Unit availability', path: '/developer/availability', icon: Building, category: 'Pages' },
    { title: 'Buyer enquiries', path: '/developer/enquiries', icon: Users, category: 'Pages', perm: () => !account || can('leads.view') },
    { title: 'Team', path: '/developer/team', icon: Users, category: 'Pages', perm: () => !account || can('team.view') },
    { title: 'Wallet & Credits', path: '/wallet', icon: CreditCard, category: 'Pages', perm: () => !account || hasAny('contracts.view', 'credits.calculator', 'credits.history_view') },
    { title: 'Developer profile', path: '/developer/profile', icon: Settings, category: 'Pages' },
    { title: 'Help & Knowledge Guides', path: '/help', icon: HelpCircle, category: 'Pages' }
  ].filter((p) => (!p.perm ? true : p.perm()));

  const quickPages = isDeveloper ? developerPages : [
    { title: 'Dashboard (Today)', path: '/', icon: Home, category: 'Pages' },
    { title: 'Properties Portfolio', path: '/properties', icon: Building, category: 'Pages', perm: () => !account || can('listings.view') },
    { title: 'Add New Property', path: '/properties/new', icon: Building, category: 'Pages', perm: () => !account || can('listings.create') },
    { title: 'CRM Client Pipeline', path: '/clients', icon: Users, category: 'Pages', perm: () => !account || can('leads.view') },
    { title: 'Enquiries Inbox', path: '/clients/enquiries', icon: Users, category: 'Pages', perm: () => !account || can('leads.view') },
    { title: 'Real Time Offer Live Desk', path: '/rto', icon: Radio, category: 'Pages', perm: () => !account || can('listings.view') },
    { title: 'Wallet & Credits', path: '/wallet', icon: CreditCard, category: 'Pages', perm: () => !account || hasAny('contracts.view', 'credits.calculator', 'credits.history_view') },
    { title: 'Agency Profile & Settings', path: '/account', icon: Settings, category: 'Pages', perm: () => !account || can('company.view') },
    { title: 'Brand Kit (Watermark)', path: '/properties/brand-kit', icon: Building, category: 'Pages', perm: () => !account || can('company.watermark') },
    { title: 'Activity Audit Log', path: '/activity', icon: Settings, category: 'Pages' },
    { title: 'Team Leaderboard', path: '/team', icon: Users, category: 'Pages', perm: () => !account || can('insights.agents_view') },
    { title: 'Team Members', path: '/team/members', icon: Users, category: 'Pages', perm: () => !account || can('team.view') },
    { title: 'Roles & Access Matrix', path: '/team/roles', icon: Settings, category: 'Pages', perm: () => !account || can('roles.view') },
    { title: 'Help & Knowledge Guides', path: '/help', icon: HelpCircle, category: 'Pages' }
  ].filter((p) => (!p.perm ? true : p.perm()));

  const filteredPages = quickPages.filter((p) =>
    p.title.toLowerCase().includes(query.toLowerCase())
  );

  const handleSelect = (path) => {
    setIsSearchOpen(false);
    navigate(path);
  };

  return (
    <div className="palette-backdrop" onClick={() => setIsSearchOpen(false)}>
      <div className="palette" onClick={(e) => e.stopPropagation()}>
        <div className="palette-input-box">
          <Search size={20} style={{ color: 'var(--cmp-text-faint)' }} />
          <input
            ref={inputRef}
            type="search"
            placeholder="Search properties, clients, or jump to page…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button
            type="button"
            className="icon-button"
            onClick={() => setIsSearchOpen(false)}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        <div className="palette-results">
          {isSearchingLive && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '12px 16px', color: 'var(--cmp-text-muted)', fontSize: '13px' }}>
              <Loader2 size={16} className="spin" />
              <span>Searching properties, clients and team members...</span>
            </div>
          )}

          {/* Quick Pages */}
          {filteredPages.length > 0 && (
            <div>
              <p className="palette-group">Navigation Pages</p>
              {filteredPages.map((page) => {
                const Icon = page.icon;
                return (
                  <button
                    key={page.path}
                    type="button"
                    className="palette-item"
                    onClick={() => handleSelect(page.path)}
                  >
                    <Icon size={16} style={{ color: 'var(--cmp-brand)' }} />
                    <span style={{ flex: 1 }}>{page.title}</span>
                    <ArrowRight size={14} className="faint" />
                  </button>
                );
              })}
            </div>
          )}

          {/* Live Data Mode: Live Properties */}
          {!isDeveloper && liveResults.listings.length > 0 && (
            <div>
              <p className="palette-group">Properties ({liveResults.listings.length})</p>
              {liveResults.listings.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  className="palette-item"
                  onClick={() => handleSelect(`/properties/${l.id}/edit`)}
                >
                  {(l.coverImageWatermarked || l.coverImage) ? (
                    <img
                      src={l.coverImageWatermarked || l.coverImage}
                      alt=""
                      style={{ width: '28px', height: '28px', borderRadius: '4px', objectFit: 'cover' }}
                    />
                  ) : (
                    <Building size={16} style={{ color: 'var(--cmp-accent)' }} />
                  )}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {l.title || 'Untitled Property'}
                    </div>
                    <div className="faint" style={{ fontSize: '12px' }}>
                      {l.listingRef || l.id} {l.location ? `· ${l.location}` : ''}
                    </div>
                  </div>
                  <span className="badge badge-brand">{l.status}</span>
                </button>
              ))}
            </div>
          )}

          {/* Clients / leads — naam, phone, email (GET /search → clients) */}
          {liveResults.clients.length > 0 && (
            <div>
              <p className="palette-group">Clients ({liveResults.clients.length})</p>
              {liveResults.clients.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="palette-item"
                  onClick={() => handleSelect(isDeveloper ? '/developer/enquiries' : `${c.kind === 'CTA' ? '/clients/enquiries' : '/clients'}?q=${encodeURIComponent(c.name || c.phone || c.email || '')}`)}
                >
                  <Users size={16} style={{ color: 'var(--cmp-success)' }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name || c.phone || c.email || 'Client'}</div>
                    <div className="faint" style={{ fontSize: '12px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {[c.phone, c.email, c.listing?.listingRef].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  <span className="badge badge-neutral">{STAGE[c.stage] || (c.kind === 'CTA' ? 'Enquiry' : 'Contact')}</span>
                </button>
              ))}
            </div>
          )}

          {/* Live Data Mode: Live Team Members */}
          {liveResults.members.length > 0 && (
            <div>
              <p className="palette-group">Team Members ({liveResults.members.length})</p>
              {liveResults.members.map((m) => {
                const roleName = m.role?.name || m.role || 'Member';
                return (
                  <button
                    key={m.id}
                    type="button"
                    className="palette-item"
                    onClick={() => handleSelect(isDeveloper ? '/developer/team' : '/team/members')}
                  >
                    <Users size={16} style={{ color: 'var(--cmp-info)' }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600 }}>{m.fullName}</div>
                      <div className="faint" style={{ fontSize: '12px' }}>
                        {m.email} · {roleName}
                      </div>
                    </div>
                    <span className="badge badge-neutral">{m.status}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Empty State */}
          {!isSearchingLive &&
            filteredPages.length === 0 &&
            liveResults.listings.length === 0 && liveResults.members.length === 0 && liveResults.clients.length === 0 && (
              <div style={{ padding: '30px 20px', textAlign: 'center' }} className="muted">
                No matching results found for "{query}".
              </div>
            )}
        </div>
      </div>
    </div>
  );
}
