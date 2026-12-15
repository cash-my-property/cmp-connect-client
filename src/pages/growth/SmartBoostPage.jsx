import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { NavLink } from 'react-router-dom';
import { Zap, Calculator, Plus, Copy, Check, Star, RefreshCw } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import cmpConnectApi from '../../services/cmpConnectApi';
import { confirmDialog, toast } from '../../components/common/Feedback';
import { SkeletonTable } from '../../components/common/Skeleton';
import usePersistentState from '../../hooks/usePersistentState';
import { rateOf, fmtDate, placementInfo, placementKey, hasPlacement } from '../../utils/billing';
import { RT_RESYNC, useRealtime } from '../../services/realtime';

// Smart Boost — POST /listings/:id/boost (rate GET /billing/rates key "boost", admin badal sakta hai).
// Live listings: Featured / Premium / Spotlight wali par boost nahi (can.boost false) — wo pehle se upar hain.
// Opportunity = quality score se (backend suggestion API nahi): 80+ excellent, 60+ good, baqi low.
const communityOf = (loc) => String(loc || '').split(/,| - /)[0].trim() || '—';
const levelOf = (q) => (Number(q) >= 80 ? 'excellent' : Number(q) >= 60 ? 'good' : 'low');
const LEVEL = {
  excellent: { label: 'Excellent opportunity', color: 'var(--cmp-success)' },
  good: { label: 'Good opportunity', color: 'var(--cmp-brand)' },
  low: { label: 'Improve quality first', color: 'var(--cmp-warning)' }
};

export default function SmartBoostPage() {
  const { authToken, creditRates, walletBalance, agency, can } = useApp();
  const boostRate = rateOf(creditRates, 'boost');
  const cost = Number(boostRate?.credits) || 0;
  const days = boostRate?.durationDays || 7;
  // null = abhi pata nahi (load ho raha) — tab button band mat karo, backend 402 batayega
  const balance = walletBalance ?? agency?.credits ?? null;
  const balanceKnown = balance != null;

  const [listings, setListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [activeTab, setActiveTab] = usePersistentState('boost.tab', 'suggestions'); // 'suggestions' | 'results'
  const [opportunityFilter, setOpportunityFilter] = useState('all');
  const [budgetFilter, setBudgetFilter] = useState('');
  const [communityFilter, setCommunityFilter] = useState('All');
  const [copiedId, setCopiedId] = useState(null);

  const load = useCallback(async () => {
    if (!authToken) return;
    setError(null);
    try {
      const res = await cmpConnectApi.listListings({ status: 'LIVE', limit: 100, sort: 'newest' }, authToken);
      setListings(Array.isArray(res?.data) ? res.data : []);
    } catch (err) {
      setError(err?.message || 'Could not load your live listings.');
    } finally {
      setLoading(false);
    }
  }, [authToken]);
  useEffect(() => { load(); }, [load]);
  useRealtime(RT_RESYNC, () => load());

  const handleCopy = (ref) => {
    navigator.clipboard?.writeText(ref);
    setCopiedId(ref);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleBoost = async (l) => {
    const extend = hasPlacement(l, 'BOOST');
    const ok = await confirmDialog({
      title: `${extend ? 'Extend' : 'Turn on'} Smart Boost for ${l.listingRef || 'this listing'} for ${days} days?`,
      message: `It shows above standard listings in search and on the community page. This uses ${cost.toLocaleString('en-US')} credits from your wallet.`,
      confirmLabel: extend ? 'Extend boost' : 'Boost'
    });
    if (!ok) return;
    setBusyId(l.id);
    try {
      const res = await cmpConnectApi.boostListing(l.id);
      const updated = res?.data || null;
      setListings((prev) => prev.map((x) => (x.id === l.id ? { ...x, ...(updated || {}), boostedUntil: updated?.boostedUntil || x.boostedUntil, boosted: true } : x)));
      toast.success(`Smart Boost is on for ${l.listingRef || 'the listing'} until ${fmtDate(updated?.boostedUntil) || `${days} days from now`}.`);
    } catch (err) {
      toast.error(err?.message || 'Could not boost this listing.');
    } finally {
      setBusyId(null);
    }
  };

  const communities = useMemo(() => [...new Set(listings.map((l) => communityOf(l.location)))].filter((c) => c !== '—').sort(), [listings]);

  // Suggestions: boost ho sakti hain (abhi boost nahi); Results: abhi boosted
  const inTab = useCallback((l) => (activeTab === 'results' ? hasPlacement(l, 'BOOST') : l.can?.boost && !hasPlacement(l, 'BOOST')), [activeTab]);
  const base = useMemo(() => listings.filter(inTab).filter((l) => communityFilter === 'All' || communityOf(l.location) === communityFilter), [listings, inTab, communityFilter]);
  const filteredItems = useMemo(() => {
    const rows = base
      .filter((l) => opportunityFilter === 'all' || levelOf(l.qualityScore) === opportunityFilter)
      .sort((a, b) => (Number(b.qualityScore) || 0) - (Number(a.qualityScore) || 0));
    // Budget: sab se achhi listings jitni is budget mein boost ho saken
    const budget = Number(budgetFilter);
    if (activeTab === 'suggestions' && budget > 0 && cost > 0) return rows.slice(0, Math.floor(budget / cost));
    return rows;
  }, [base, opportunityFilter, budgetFilter, activeTab, cost]);
  const counts = {
    all: base.length,
    excellent: base.filter((l) => levelOf(l.qualityScore) === 'excellent').length,
    good: base.filter((l) => levelOf(l.qualityScore) === 'good').length,
    low: base.filter((l) => levelOf(l.qualityScore) === 'low').length
  };
  const boostedCount = listings.filter((l) => hasPlacement(l, 'BOOST')).length;
  const higherCount = listings.filter((l) => ['SPOTLIGHT', 'PREMIUM', 'FEATURED'].includes(placementKey(l))).length;
  const canBoost = can ? can('listings.update') : true;

  return (
    <div>
      {/* Title & Actions */}
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px', flexWrap: 'wrap', marginBottom: '18px' }}>
        <div>
          <h1 style={{ fontSize: '26px', display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Zap size={22} style={{ color: 'var(--cmp-brand)' }} /> Smart Boost
          </h1>
          <p className="muted" style={{ margin: '4px 0 0', fontSize: '14px', maxWidth: 760 }}>
            Move a live listing above standard listings in search and on its community page for {days} days
            {cost ? <> for <strong>{cost.toLocaleString('en-US')} credits</strong></> : null}. Boost ranks below Featured and Premium, so listings already on those are not shown here.
          </p>
        </div>
        <div className="row" style={{ gap: '8px', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => { setLoading(true); load(); }} disabled={loading} title="Refresh">
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
          </button>
          <NavLink to="/wallet" className="btn btn-outline btn-sm">
            <Calculator size={16} />
            <span>Calculate credits</span>
          </NavLink>
          <NavLink to="/wallet" className="btn btn-accent btn-sm">
            <Plus size={16} />
            <span>Add credits</span>
          </NavLink>
        </div>
      </div>

      {/* Segmented Tabs */}
      <div className="segmented" style={{ marginBottom: '18px' }}>
        <button type="button" role="tab" aria-selected={activeTab === 'suggestions'} onClick={() => setActiveTab('suggestions')}>
          Suggestions
        </button>
        <button type="button" role="tab" aria-selected={activeTab === 'results'} onClick={() => setActiveTab('results')}>
          Boosted ({boostedCount})
        </button>
      </div>

      {/* Filter Box */}
      <section className="card" style={{ padding: '18px', marginBottom: '16px', background: 'linear-gradient(135deg, var(--cmp-brand-subtle), var(--cmp-accent-subtle))' }}>
        <p className="row" style={{ margin: '0 0 12px', gap: '6px', fontWeight: 700 }}>
          <Zap size={16} style={{ color: 'var(--cmp-brand)' }} />
          <span>Filter listings by</span>
          <span className="faint" style={{ fontWeight: 500 }}>Optional</span>
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px', alignItems: 'end' }}>
          <div>
            <label htmlFor="opt-budget">Credits to spend</label>
            <input id="opt-budget" inputMode="numeric" placeholder={cost ? `e.g. ${cost * 4}` : 'e.g. 200'} value={budgetFilter}
              onChange={(e) => setBudgetFilter(e.target.value.replace(/[^\d]/g, ''))} style={{ height: '40px', fontSize: '13px' }} />
          </div>
          <div>
            <label htmlFor="opt-community">Community</label>
            <select id="opt-community" value={communityFilter} onChange={(e) => setCommunityFilter(e.target.value)} style={{ height: '40px', fontSize: '13px' }}>
              <option value="All">All communities</option>
              {communities.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <button type="button" className="btn btn-ghost" style={{ height: '40px' }}
              onClick={() => { setBudgetFilter(''); setCommunityFilter('All'); setOpportunityFilter('all'); }}>
              Clear all
            </button>
          </div>
        </div>
        <p className="muted" style={{ margin: '10px 0 0', fontSize: '13px' }}>
          Available credits: <strong>{balanceKnown ? Number(balance).toLocaleString('en-US') : '—'}</strong>
          {cost > 0 && balanceKnown && <> · enough for <strong>{Math.floor((Number(balance) || 0) / cost)}</strong> boost{Math.floor((Number(balance) || 0) / cost) === 1 ? '' : 's'}</>}
          {activeTab === 'suggestions' && Number(budgetFilter) > 0 && cost > 0 && <> · showing your best {Math.floor(Number(budgetFilter) / cost)} for {Number(budgetFilter).toLocaleString('en-US')} credits</>}
          {higherCount > 0 && <> · {higherCount} already on Featured, Premium or Spotlight</>}
        </p>
      </section>

      {/* Opportunity filter chips */}
      <div className="row chip-filters" style={{ gap: '8px', flexWrap: 'wrap', marginBottom: '14px' }}>
        {[['all', 'All'], ['excellent', 'Excellent opportunity'], ['good', 'Good opportunity'], ['low', 'Low opportunity']].map(([k, label]) => (
          <button key={k} type="button" className="chip" aria-pressed={opportunityFilter === k} onClick={() => setOpportunityFilter(k)}>
            {label} ({counts[k]})
          </button>
        ))}
      </div>

      {error && (
        <div className="card" role="alert" style={{ padding: '12px 16px', marginBottom: 14, color: 'var(--cmp-danger)', borderColor: 'var(--cmp-danger)' }}>
          {error} <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setLoading(true); load(); }}>Try again</button>
        </div>
      )}

      {/* Table */}
      <div className="card table-scroll">
        <table className="data">
          <thead>
            <tr>
              <th>Listing reference</th>
              <th>Opportunity</th>
              <th>Agent</th>
              <th>Quality score</th>
              <th>Placement</th>
              <th style={{ textAlign: 'end' }}>Action</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <SkeletonTable bare rows={5} cols={6} />
            ) : filteredItems.length === 0 ? (
              <tr>
                <td colSpan="6" style={{ textAlign: 'center', padding: '36px' }} className="muted">
                  {activeTab === 'results'
                    ? 'No boosted listings right now. Boost a live listing from Suggestions.'
                    : listings.length === 0
                      ? <>You have no live listings yet. <NavLink to="/properties">Publish a listing</NavLink> to boost it.</>
                      : 'No listings match these filters.'}
                </td>
              </tr>
            ) : (
              filteredItems.map((l) => {
                const lvl = LEVEL[levelOf(l.qualityScore)];
                const p = placementInfo(l);
                const short = cost > 0 && balanceKnown && Number(balance) < cost;
                return (
                  <tr key={l.id}>
                    <td style={{ minWidth: '200px' }}>
                      <span className="row" style={{ gap: '6px', display: 'inline-flex' }}>
                        <button type="button" onClick={() => handleCopy(l.listingRef || l.id)} title="Copy reference" aria-label="Copy reference"
                          style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', color: 'var(--cmp-text-faint)', display: 'inline-flex' }}>
                          {copiedId === (l.listingRef || l.id) ? <Check size={14} color="var(--cmp-brand)" /> : <Copy size={14} />}
                        </button>
                        <NavLink to={`/properties/${l.id}/edit`} style={{ color: 'var(--cmp-brand)', fontWeight: 600, fontSize: '13px', textDecoration: 'underline', textUnderlineOffset: '3px' }}>
                          {l.listingRef || 'Listing'}
                        </NavLink>
                      </span>
                      <span style={{ display: 'block', fontSize: '13px', fontWeight: 600 }}>{l.title}</span>
                      <span className="muted" style={{ display: 'block', fontSize: '12.5px' }}>{communityOf(l.location)} · {l.purpose === 'RENT' ? 'Rent' : 'Sale'}</span>
                    </td>
                    <td>
                      <span style={{ display: 'inline-flex', padding: '2px 10px', borderRadius: '999px', fontSize: '12px', fontWeight: 600, whiteSpace: 'nowrap', color: lvl.color, border: '1px solid currentColor' }}>
                        {lvl.label}
                      </span>
                    </td>
                    <td className="row" style={{ gap: '6px', whiteSpace: 'nowrap' }}>
                      <Star size={14} style={{ color: 'var(--cmp-accent)', fill: 'var(--cmp-accent)' }} />
                      {l.listedBy?.fullName || '—'}
                    </td>
                    <td>
                      <strong style={{ color: lvl.color }}>{l.qualityScore ?? '—'}</strong>
                      <span className="faint" style={{ fontSize: '12px' }}> / 100</span>
                    </td>
                    <td>
                      {p ? (
                        <span className={`badge ${p.badge}`}>{p.label} until {fmtDate(p.until) || '—'}</span>
                      ) : (
                        <span className="muted">Standard</span>
                      )}
                    </td>
                    <td style={{ textAlign: 'end' }}>
                      {l.can?.boost && canBoost ? (
                        <button type="button" className={`btn ${hasPlacement(l, 'BOOST') ? 'btn-outline' : 'btn-primary'} btn-sm`} style={{ minWidth: '110px' }}
                          disabled={busyId === l.id || short}
                          title={short ? `You need ${cost} credits. Add credits from the wallet.` : undefined}
                          onClick={() => handleBoost(l)}>
                          {busyId === l.id ? <RefreshCw size={14} className="spin" /> : <Zap size={14} />}
                          <span>{hasPlacement(l, 'BOOST') ? 'Extend' : 'Boost'}{cost ? ` (${cost})` : ''}</span>
                        </button>
                      ) : (
                        <span className="faint" style={{ fontSize: '12.5px' }}>—</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
