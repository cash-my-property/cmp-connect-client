import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { NavLink, useSearchParams } from 'react-router-dom';
import { Coins, Star, Clock, X, Sparkles, RefreshCw, Crown, Info } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import cmpConnectApi from '../../services/cmpConnectApi';
import { toast } from '../../components/common/Feedback';
import { SkeletonTable, SkeletonStats } from '../../components/common/Skeleton';
import OfferingTabs, { matchesOffering } from '../../components/common/OfferingTabs';
import { useLiveRefresh } from '../../components/common/PlanChange';
import { RT_RESYNC, useRealtime } from '../../services/realtime';
import { fmtDate } from '../../utils/billing';

// Community Spotlight — hafta-war auction (Monday 00:00 Dubai) har community × offering.
//   GET /insights/spotlight → { settings, auctions, entries, current, eligible, minQuality }
//   POST /insights/spotlight/bids { listingId | rtoPropertyId, credits } → { auction, bid, charged, balance }
//   eligibleRto[] = Real Time Offer properties (SALE); bid/current rows: kind LISTING | RTO + item { reference, title, coverImage }
// Credits offer par foran katte hain; outbid → poore wapas (bell); leading raise → sirf farq.
const n = (v) => Number(v || 0).toLocaleString('en-US');
const keyOf = (s) => String(s || '').trim().toLowerCase();
const offeringLabel = (o) => (String(o).toUpperCase() === 'RENT' ? 'Rent' : 'Sale');

// "2d 4h", "3h 12m", "12m", "Closed"
function timeLeft(iso, now) {
  const ms = new Date(iso).getTime() - now;
  if (!iso || Number.isNaN(ms)) return '—';
  if (ms <= 0) return 'Closed';
  const m = Math.floor(ms / 60000);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m % 60}m`;
  return `${Math.max(1, m)}m`;
}

function useNow(ms = 30000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

// Bid / winner row ka card: item (naya) ya listing / rtoProperty (purana)
const itemOf = (x) => x?.item || x?.listing || x?.rtoProperty || null;
const itemLink = (x) => (x?.kind === 'RTO' ? `/rto/${itemOf(x)?.id}` : `/properties/${itemOf(x)?.id}/edit`);

export default function CommunitySpotlightPage() {
  const { authToken, walletBalance, agency } = useApp();
  const [params, setParams] = useSearchParams();
  const now = useNow();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [offering, setOffering] = useState('all');

  // Offer modal
  const [lot, setLot] = useState(null);
  const [listingId, setListingId] = useState('');
  const [amount, setAmount] = useState('');
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await cmpConnectApi.getInsightsSpotlight(authToken);
      setData(res?.data || null);
      setError(null);
    } catch (err) {
      setError(err?.message || 'Could not load the spotlight auctions.');
    } finally {
      setLoading(false);
    }
  }, [authToken]);
  useEffect(() => { load(); }, [load]);
  // Koi aur offer kare / outbid / window band → board dobara
  useRealtime(['spotlight:update', RT_RESYNC], () => load());
  useLiveRefresh(load, { active: true, intervalMs: 30000 });

  const settings = data?.settings || {};
  const auctions = Array.isArray(data?.auctions) ? data.auctions : [];
  // Listings + Real Time Offer properties ek hi list mein (id dono collections mein unique)
  const eligible = useMemo(() => [
    ...(Array.isArray(data?.eligible) ? data.eligible : []).map((l) => ({ ...l, kind: 'LISTING' })),
    ...(Array.isArray(data?.eligibleRto) ? data.eligibleRto : []).map((r) => ({ ...r, purpose: r.purpose || 'SALE', kind: 'RTO' }))
  ], [data]);
  const current = Array.isArray(data?.current) ? data.current : [];
  const minQuality = data?.minQuality || 80;
  // null = abhi pata nahi — tab offer band mat karo, backend 402 batayega
  const balance = walletBalance ?? agency?.credits ?? null;

  const listingsFor = useCallback((a) => eligible.filter((l) => keyOf(l.location) === keyOf(a.community) && String(l.purpose).toUpperCase() === String(a.offering).toUpperCase()), [eligible]);
  const visible = auctions
    .filter((a) => matchesOffering(offering, a.offering))
    .sort((a, b) => Number(b.leading) - Number(a.leading) || (b.highestCredits || 0) - (a.highestCredits || 0) || String(a.community).localeCompare(b.community));
  const leadingBids = auctions.filter((a) => a.leading && a.myBid);
  const held = leadingBids.reduce((s, a) => s + (Number(a.myBid.credits) || 0), 0);
  const closesAt = settings.closesAt || auctions[0]?.closesAt;

  const openOffer = useCallback((a, preferListingId = null) => {
    const options = listingsFor(a);
    setLot(a);
    const mineId = a.myBid?.rtoPropertyId || a.myBid?.listingId;
    setListingId(String(preferListingId || mineId || options[0]?.id || ''));
    setAmount(String(a.minNextCredits || settings.minCredits || 100));
  }, [listingsFor, settings.minCredits]);

  // /growth/spotlight?listing=<id> (Spotlighted page se) → us listing ka auction khol do
  useEffect(() => {
    const want = params.get('listing') || params.get('rto');
    if (!want || !data) return;
    const l = eligible.find((x) => String(x.id) === want);
    const a = l && auctions.find((x) => keyOf(x.community) === keyOf(l.location) && String(x.offering).toUpperCase() === String(l.purpose).toUpperCase());
    if (a) openOffer(a, l.id);
    else if (want) toast.error('This listing is not eligible for a spotlight offer right now.');
    params.delete('listing');
    params.delete('rto');
    setParams(params, { replace: true });
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const minNext = Number(lot?.minNextCredits || settings.minCredits || 0);
  const value = Number(amount) || 0;
  const raising = Boolean(lot?.leading && lot?.myBid);
  const chargeNow = raising ? Math.max(0, value - Number(lot.myBid.credits || 0)) : value;
  const tooLow = value < minNext;
  const short = balance != null && chargeNow > Number(balance);

  const submit = async (e) => {
    e.preventDefault();
    if (!lot || !listingId || tooLow) return;
    setSending(true);
    try {
      const picked = eligible.find((x) => String(x.id) === String(listingId));
      const res = await cmpConnectApi.placeSpotlightBid(picked?.kind === 'RTO' ? { rtoPropertyId: listingId, credits: value } : { listingId, credits: value }, authToken);
      const d = res?.data || {};
      toast.success(
        `${raising ? 'Offer raised' : 'Offer placed'} for ${lot.community} (${offeringLabel(lot.offering)}): ${n(value)} credits. ${n(d.charged ?? chargeNow)} taken from your wallet${d.balance != null ? `, ${n(d.balance)} left` : ''}.`,
        { title: 'You are leading' }
      );
      setLot(null);
    } catch (err) {
      toast.error(err?.message || 'Could not place your offer.');
      // 409: koi aage nikal gaya / window band — naya highest dikhao
      if (err?.status === 409) setLot(null);
    } finally {
      setSending(false);
      load();
    }
  };

  const statusBadge = (a) => {
    if (a.leading) return <span className="badge badge-success">Leading</span>;
    const s = a.myBid?.status;
    if (s === 'OUTBID') return <span className="badge badge-warning" title="Your credits were returned">Outbid</span>;
    if (s === 'WON') return <span className="badge badge-brand">Won</span>;
    if (s === 'REFUNDED') return <span className="badge badge-neutral">Returned</span>;
    return null;
  };

  return (
    <div>
      {/* Title */}
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap', marginBottom: 18 }}>
        <div>
          <h1 style={{ fontSize: '26px' }}>Community Spotlight</h1>
          <p className="muted" style={{ margin: '6px 0 0', fontSize: '14px', maxWidth: '820px' }}>
            Win the top spot in a community’s search results for {settings.days || 7} days. The highest offer when the weekly window closes wins.
          </p>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => { setLoading(true); load(); }} disabled={loading} title="Refresh" aria-label="Refresh">
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
          </button>
          <NavLink to="/growth/spotlighted" className="btn btn-outline btn-sm"><Sparkles size={14} /><span>Spotlighted properties</span></NavLink>
        </div>
      </div>

      {/* Rules */}
      <div className="card" role="note" style={{ padding: '12px 16px', marginBottom: 18, display: 'flex', gap: 12, alignItems: 'flex-start', background: 'var(--cmp-surface-sunken)', fontSize: 13 }}>
        <Info size={18} style={{ color: 'var(--cmp-brand)', flexShrink: 0, marginTop: 1 }} />
        <ul className="muted" style={{ margin: 0, paddingInlineStart: 16, display: 'grid', gap: 3 }}>
          <li>A new window opens every Monday at 00:00 Dubai time for each community, separately for sale and rent.</li>
          <li>Offers start at <strong>{n(settings.minCredits || 100)} credits</strong> and go up in steps of <strong>{n(settings.stepCredits || 10)}</strong>. Credits are taken from your wallet when you make an offer.</li>
          <li>If someone offers more, all your credits come straight back. Raising your own leading offer only takes the difference.</li>
          <li>When the window closes, the highest offer’s listing is in the spotlight for {settings.days || 7} days. Only live listings with a quality score of {minQuality}+ can take part.</li>
        </ul>
      </div>

      {error && (
        <div className="card" role="alert" style={{ padding: '12px 16px', marginBottom: 14, color: 'var(--cmp-danger)', borderColor: 'var(--cmp-danger)' }}>
          {error} <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setLoading(true); load(); }}>Try again</button>
        </div>
      )}

      {/* Stats */}
      {loading && !data ? <SkeletonStats count={3} style={{ marginBottom: 20 }} /> : (
        <div className="stat-grid" style={{ marginBottom: '20px' }}>
          <div className="card" style={{ padding: '18px' }}>
            <p className="row muted" style={{ margin: 0, gap: '8px', fontSize: '13px', fontWeight: 600 }}><Coins size={16} /> Available credits</p>
            <p style={{ margin: '8px 0 0', fontSize: '26px', fontWeight: 800 }}>{balance != null ? n(balance) : '—'}</p>
            <NavLink to="/wallet" className="faint" style={{ fontSize: 12 }}>Add credits</NavLink>
          </div>
          <div className="card" style={{ padding: '18px' }}>
            <p className="row muted" style={{ margin: 0, gap: '8px', fontSize: '13px', fontWeight: 600 }}><Star size={16} /> You are leading</p>
            <p style={{ margin: '8px 0 0', fontSize: '26px', fontWeight: 800 }}>{leadingBids.length}</p>
            <p className="faint" style={{ margin: '2px 0 0', fontSize: '12px' }}>{n(held)} credits on offer</p>
          </div>
          <div className="card" style={{ padding: '18px' }}>
            <p className="row muted" style={{ margin: 0, gap: '8px', fontSize: '13px', fontWeight: 600 }}><Clock size={16} /> This window closes</p>
            <p style={{ margin: '8px 0 0', fontSize: '26px', fontWeight: 800 }}>{closesAt ? timeLeft(closesAt, now) : '—'}</p>
            {closesAt && <p className="faint" style={{ margin: '2px 0 0', fontSize: '12px' }}>{new Date(closesAt).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>}
          </div>
        </div>
      )}

      {/* On spotlight now */}
      {current.length > 0 && (
        <section style={{ marginBottom: 20 }}>
          <h2 style={{ fontSize: 17, margin: '0 0 10px' }}>In the spotlight now</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 260px), 1fr))', gap: 12 }}>
            {current.map((c) => (
              <div key={c.id} className="card" style={{ padding: 14, display: 'flex', gap: 12, alignItems: 'center', borderColor: c.mine ? 'var(--cmp-brand)' : undefined }}>
                {itemOf(c)?.coverImage
                  ? <img src={itemOf(c).coverImage} alt="" style={{ width: 48, height: 48, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }} />
                  : <span style={{ width: 48, height: 48, borderRadius: 8, background: 'var(--cmp-brand-subtle)', display: 'grid', placeItems: 'center', flexShrink: 0 }}><Crown size={20} color="var(--cmp-brand)" /></span>}
                <div style={{ minWidth: 0 }}>
                  <strong style={{ display: 'block' }}>{c.community} · {offeringLabel(c.offering)}</strong>
                  <span className="muted" style={{ fontSize: 12.5, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {c.mine ? (itemOf(c) ? <NavLink to={itemLink(c)}>{itemOf(c).reference || itemOf(c).title}</NavLink> : 'Your listing') : 'Another company'}
                    {c.mine && c.kind === 'RTO' && <span className="faint"> · Real Time Offer</span>}
                  </span>
                  <span className="faint" style={{ fontSize: 12 }}>Until {fmtDate(c.spotlightUntil) || '—'}</span>
                </div>
                {c.mine && <span className="badge badge-brand" style={{ marginInlineStart: 'auto' }}>Yours</span>}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Offering: All / Sale / Rent */}
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap', marginBottom: '12px' }}>
        <h2 style={{ fontSize: 17, margin: 0 }}>This week’s auctions</h2>
        <OfferingTabs value={offering} onChange={setOffering} />
      </div>

      {/* Auctions */}
      <div className="card table-scroll">
        <table className="data">
          <thead>
            <tr>
              <th>Community</th>
              <th>Offering</th>
              <th>Highest offer</th>
              <th>Your offer</th>
              <th>Closes in</th>
              <th style={{ textAlign: 'end' }}>Action</th>
            </tr>
          </thead>
          <tbody>
            {loading && !data ? (
              <SkeletonTable bare rows={4} cols={6} />
            ) : visible.length === 0 ? (
              <tr>
                <td colSpan="6" style={{ textAlign: 'center', padding: '36px' }} className="muted">
                  {eligible.length === 0
                    ? <>None of your live listings or Real Time Offers can take part yet. A listing needs a quality score of {minQuality}+. <NavLink to="/properties">Improve a listing</NavLink></>
                    : auctions.length === 0 ? 'No spotlight auctions are open right now.' : `No ${offering} auctions in your communities.`}
                </td>
              </tr>
            ) : (
              visible.map((a) => {
                const closed = a.status !== 'OPEN' || new Date(a.closesAt).getTime() <= now;
                const options = listingsFor(a);
                return (
                  <tr key={a.id}>
                    <td><strong>{a.community}</strong></td>
                    <td>{offeringLabel(a.offering)}</td>
                    <td style={{ fontVariantNumeric: 'tabular-nums' }}>
                      {a.highestCredits ? (
                        <>
                          <strong>{n(a.highestCredits)} credits</strong>
                          <span className="faint" style={{ display: 'block', fontSize: '12px' }}>{a.bidsCount || 0} {a.bidsCount === 1 ? 'company' : 'companies'} offered</span>
                        </>
                      ) : (
                        <>
                          <span className="muted">No offers yet</span>
                          <span className="faint" style={{ display: 'block', fontSize: '12px' }}>Minimum {n(settings.minCredits || a.minNextCredits)}</span>
                        </>
                      )}
                    </td>
                    <td>
                      {a.myBid ? (
                        <>
                          <span className="row" style={{ gap: 6, display: 'inline-flex', alignItems: 'center' }}>
                            <span style={{ fontWeight: 700, color: a.leading ? 'var(--cmp-success)' : 'var(--cmp-text-muted)' }}>{n(a.myBid.credits)}</span>
                            {statusBadge(a)}
                          </span>
                          {itemOf(a.myBid) && <span className="faint" style={{ display: 'block', fontSize: 12 }}>{itemOf(a.myBid).reference || itemOf(a.myBid).title}{a.myBid.kind === 'RTO' ? ' · Real Time Offer' : ''}</span>}
                        </>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <span className="row" style={{ gap: '6px', display: 'inline-flex' }}>
                        <Clock size={14} className="faint" />
                        <span>{timeLeft(a.closesAt, now)}</span>
                      </span>
                    </td>
                    <td style={{ textAlign: 'end' }}>
                      <button type="button" className={`btn ${a.leading ? 'btn-outline' : 'btn-primary'} btn-sm`} disabled={closed || options.length === 0}
                        title={closed ? 'This window has closed' : options.length === 0 ? 'No eligible listing here' : undefined}
                        onClick={() => openOffer(a)}>
                        {a.leading ? 'Raise offer' : a.myBid?.status === 'OUTBID' ? 'Offer again' : 'Offer'}
                      </button>
                      {!a.leading && !closed && <span className="faint" style={{ display: 'block', fontSize: 11.5, marginTop: 3 }}>from {n(a.minNextCredits)}</span>}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Offer modal */}
      {lot && (
        <div className="cmp-confirm-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !sending) setLot(null); }}>
          <div className="cmp-confirm primary" role="dialog" aria-modal="true" aria-labelledby="spot-title" style={{ maxWidth: 460 }}>
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <h2 id="spot-title" style={{ fontSize: 18, margin: 0 }}>{raising ? 'Raise your offer' : 'Offer'} · {lot.community} {offeringLabel(lot.offering).toLowerCase()}</h2>
              <button type="button" className="cmp-toast-x" aria-label="Close" onClick={() => setLot(null)} disabled={sending}><X size={16} /></button>
            </div>
            <p className="muted" style={{ margin: '0 0 14px', fontSize: 13.5 }}>
              {lot.highestCredits ? <>Highest offer now: <strong>{n(lot.highestCredits)} credits</strong>{lot.leading ? ' (yours)' : ''}.</> : 'No offers yet.'} Closes in {timeLeft(lot.closesAt, now)}.
            </p>
            <form onSubmit={submit} style={{ display: 'grid', gap: 14 }}>
              <div>
                <label htmlFor="spot-listing">Property to put in the spotlight</label>
                <select id="spot-listing" value={listingId} onChange={(e) => setListingId(e.target.value)} required style={{ width: '100%', height: 40 }}>
                  {listingsFor(lot).map((l) => (
                    <option key={l.id} value={l.id}>{l.reference} · {l.title} · {l.kind === 'RTO' ? 'Real Time Offer' : `quality ${l.qualityScore}`}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="spot-credits">Your offer (credits)</label>
                <input id="spot-credits" type="number" inputMode="numeric" required min={minNext} step={settings.stepCredits || 10} value={amount}
                  onChange={(e) => setAmount(e.target.value)} style={{ width: '100%', height: 40, fontSize: 15, fontWeight: 700 }} aria-describedby="spot-help" />
                <p id="spot-help" className="faint" style={{ margin: '4px 0 0', fontSize: 12 }}>
                  At least {n(minNext)} credits.{' '}
                  {value > 0 && !tooLow && (raising
                    ? <>Takes <strong>{n(chargeNow)}</strong> more from your wallet (the difference).</>
                    : <>Takes <strong>{n(chargeNow)}</strong> from your wallet now. You get it all back if someone offers more.</>)}
                </p>
                {tooLow && value > 0 && <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--cmp-danger)' }}>The offer must be at least {n(minNext)} credits.</p>}
                {short && !tooLow && <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--cmp-danger)' }}>You have {n(balance)} credits. <NavLink to="/wallet">Add credits</NavLink></p>}
              </div>
              <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-ghost" onClick={() => setLot(null)} disabled={sending}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={sending || tooLow || short || !listingId}>
                  {sending && <RefreshCw size={14} className="spin" />}
                  <span>{raising ? 'Raise offer' : 'Make offer'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
