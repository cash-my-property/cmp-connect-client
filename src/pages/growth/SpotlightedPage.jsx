import React, { useState, useEffect, useCallback } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { fmtDate } from '../../utils/billing';
import { RT_RESYNC, useRealtime } from '../../services/realtime';
import {
  Sparkles,
  Copy,
  Check,
  ArrowRight,
  Building,
  Award,
  ExternalLink,
  RefreshCw,
  AlertCircle,
  Info
} from 'lucide-react';
import { cmpConnectApi } from '../../services/cmpConnectApi';
import OfferingTabs, { matchesOffering } from '../../components/common/OfferingTabs';
import QualityScoreCircle from '../../components/ui/QualityScoreCircle';

export default function SpotlightedPage() {
  const [copiedId, setCopiedId] = useState(null);
  const [offering, setOffering] = useState('all');
  const [apiData, setApiData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const navigate = useNavigate();

  const fetchSpotlightData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await cmpConnectApi.getInsightsSpotlight();
      const payload = res?.data?.eligible || res?.data?.entries ? res.data : (res?.data?.data || res?.data || res);
      if (payload) {
        setApiData(payload);
      }
    } catch (err) {
      console.error('Error fetching spotlight data:', err);
      setError(err.message || 'Failed to fetch spotlighted data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSpotlightData();
  }, [fetchSpotlightData]);
  useRealtime(['spotlight:update', RT_RESYNC], () => fetchSpotlightData());

  const eligibleListings = [
    ...(apiData?.eligible || []).map((l) => ({ ...l, kind: 'LISTING' })),
    ...(apiData?.eligibleRto || []).map((r) => ({ ...r, purpose: r.purpose || 'SALE', kind: 'RTO' }))
  ].filter((l) => matchesOffering(offering, l.purpose));
  const itemOf = (c) => c?.item || c?.listing || c?.rtoProperty || null;

  const minQuality = apiData?.minQuality || 80;
  const biddingAvailable = apiData?.biddingAvailable || false;
  // Meri jo listings abhi spotlight par hain (auction jeet kar)
  const mineNow = (apiData?.current || []).filter((c) => c.mine);
  const spotlightUntilOf = (l) => l.spotlightUntil || mineNow.find((c) => String(itemOf(c)?.id) === String(l.id))?.spotlightUntil || null;

  const handleCopy = (id, e) => {
    e.stopPropagation();
    navigator.clipboard?.writeText(id);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div style={{ display: 'grid', gap: '22px' }}>
      {/* Header */}
      <div
        className="row"
        style={{
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: '16px',
          flexWrap: 'wrap'
        }}
      >
        <div>
          <h1
            style={{
              fontSize: '24px',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'baseline',
              gap: '10px',
              letterSpacing: '-0.02em',
              margin: 0
            }}
          >
            Spotlighted properties
            <span
              style={{
                display: 'inline-grid',
                placeItems: 'center',
                minWidth: '26px',
                height: '22px',
                padding: '0 8px',
                borderRadius: '999px',
                background: 'var(--cmp-brand-subtle)',
                color: 'var(--cmp-brand)',
                fontSize: '12px',
                fontWeight: 800
              }}
            >
              {mineNow.length}
            </span>
          </h1>
          <p className="muted" style={{ margin: '6px 0 0', fontSize: '14px', maxWidth: '820px' }}>
            Listings pinned at the top of a community’s search results. Make an offer in this week’s Community Spotlight auction to win a spot.
          </p>
        </div>

        <div className="row" style={{ gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            onClick={fetchSpotlightData}
            className="btn btn-outline btn-sm"
            disabled={loading}
            title="Refresh"
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
          </button>

          <NavLink to="/growth/spotlight" className="btn btn-accent btn-sm">
            <Sparkles size={14} />
            <span>Make an offer for a community</span>
          </NavLink>
        </div>
      </div>

      {/* Info notice about Bidding and Credits */}
      <div
        className="card"
        style={{
          padding: '14px 18px',
          background: 'var(--cmp-surface-sunken)',
          borderColor: 'var(--cmp-border)',
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          fontSize: '13px'
        }}
      >
        <Info size={18} style={{ color: 'var(--cmp-brand)', flexShrink: 0 }} />
        <span style={{ color: 'var(--cmp-text-muted)' }}>
          <strong>Community Spotlight:</strong> a weekly auction paid with wallet credits. If someone offers more, your credits come back.
          Properties below are live and meet the <strong>quality score {minQuality}+</strong> needed to take part.
        </span>
      </div>

      {error && (
        <div
          className="card"
          style={{
            padding: '14px 18px',
            background: 'var(--cmp-danger-subtle, rgba(220, 38, 38, 0.08))',
            borderColor: 'var(--cmp-danger)',
            color: 'var(--cmp-danger)',
            fontSize: '13px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px'
          }}
        >
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {mineNow.length > 0 ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))', gap: 12 }}>
          {mineNow.map((c) => (
            <NavLink key={c.id} to={itemOf(c) ? (c.kind === 'RTO' ? `/rto/${itemOf(c).id}` : `/properties/${itemOf(c).id}/edit`) : '/growth/spotlight'} className="card"
              style={{ padding: 14, display: 'flex', gap: 12, alignItems: 'center', borderColor: 'var(--cmp-brand)', color: 'inherit', textDecoration: 'none' }}>
              {itemOf(c)?.coverImage
                ? <img src={itemOf(c).coverImage} alt="" style={{ width: 56, height: 56, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }} />
                : <span style={{ width: 56, height: 56, borderRadius: 8, background: 'var(--cmp-brand-subtle)', display: 'grid', placeItems: 'center', flexShrink: 0 }}><Sparkles size={22} color="var(--cmp-brand)" /></span>}
              <div style={{ minWidth: 0 }}>
                <span className="badge badge-brand">Spotlight</span>
                <strong style={{ display: 'block', marginTop: 4 }}>{itemOf(c)?.reference || itemOf(c)?.title || 'Your listing'}{c.kind === 'RTO' ? ' · Real Time Offer' : ''}</strong>
                <span className="muted" style={{ fontSize: 12.5 }}>{c.community} · {String(c.offering).toUpperCase() === 'RENT' ? 'Rent' : 'Sale'} · until {fmtDate(c.spotlightUntil) || '—'}</span>
              </div>
            </NavLink>
          ))}
        </div>
      ) : (
      <div className="card" style={{ padding: '0', overflow: 'hidden' }}>
        <div style={{ display: 'grid', placeItems: 'center', textAlign: 'center', padding: '48px 20px', gap: '14px' }}>
          <div
            style={{
              width: '80px',
              height: '80px',
              borderRadius: '50%',
              background: 'var(--cmp-brand-subtle)',
              color: 'var(--cmp-brand)',
              display: 'grid',
              placeItems: 'center'
            }}
          >
            <Sparkles size={36} />
          </div>
          <h2 style={{ fontSize: '20px', fontWeight: 700, margin: 0 }}>No spotlight listings yet</h2>
          <p className="muted" style={{ margin: 0, maxWidth: '520px', fontSize: '14px', lineHeight: 1.5 }}>
            When your offer wins a community’s weekly auction, the property appears here for the length of its spotlight.
          </p>
          <NavLink to="/growth/spotlight" className="btn btn-primary btn-sm">See this week’s auctions</NavLink>
        </div>
      </div>
      )}

      {/* Eligible Listings Table */}
      <div>
        <div style={{ marginBottom: '14px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '12px', flexWrap: 'wrap' }}>
          <div>
          <h2 style={{ fontSize: '18px', fontWeight: 700, margin: '0 0 4px' }}>
            Ready for the spotlight ({eligibleListings.length})
          </h2>
          <p className="muted" style={{ margin: 0, fontSize: '13.5px' }}>
            Active, live listings scoring {minQuality} or higher in quality with no holds.
          </p>
          </div>
          <OfferingTabs value={offering} onChange={setOffering} />
        </div>

        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ overflowX: 'auto' }}>
            <table className="mob-cards" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--cmp-border)', background: 'var(--cmp-surface-sunken)' }}>
                  <th style={{ padding: '12px 20px', fontWeight: 600, color: 'var(--cmp-text-muted)' }}>Reference</th>
                  <th style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--cmp-text-muted)' }}>Property</th>
                  <th style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--cmp-text-muted)' }}>Agent</th>
                  <th style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--cmp-text-muted)', textAlign: 'center' }}>Purpose</th>
                  <th style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--cmp-text-muted)', textAlign: 'center' }}>Quality Score</th>
                  <th style={{ padding: '12px 20px', fontWeight: 600, color: 'var(--cmp-text-muted)', textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={6} style={{ padding: '40px 20px', textAlign: 'center', color: 'var(--cmp-text-muted)' }}>
                      Loading eligible properties...
                    </td>
                  </tr>
                ) : eligibleListings.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: '44px 20px' }} className="muted">
                      No eligible listings found. Live properties with a quality score of {minQuality}+ will appear here.
                    </td>
                  </tr>
                ) : (
                  eligibleListings.map((listing) => {
                    const ref = listing.reference || listing.listingRef || listing.id;
                    const quality = listing.qualityScore ?? listing.quality ?? 80;
                    const agentName = listing.listedBy?.fullName || listing.listedBy || listing.agent || '—';
                    const location = listing.location || listing.community || '—';

                    return (
                      <tr
                        key={listing.id}
                        style={{ borderBottom: '1px solid var(--cmp-border)', transition: 'background 0.15s ease' }}
                      >
                        <td style={{ padding: '14px 20px' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                            <button
                              type="button"
                              onClick={(e) => handleCopy(ref, e)}
                              title="Copy reference"
                              style={{
                                border: 'none',
                                background: 'transparent',
                                padding: 0,
                                cursor: 'pointer',
                                color: 'var(--cmp-text-faint)'
                              }}
                            >
                              {copiedId === ref ? (
                                <Check size={14} style={{ color: 'var(--cmp-brand)' }} />
                              ) : (
                                <Copy size={14} />
                              )}
                            </button>
                            <NavLink
                              to={listing.kind === 'RTO' ? `/rto/${listing.id}` : `/properties/${listing.id}/edit`}
                              style={{
                                color: 'var(--cmp-brand)',
                                fontWeight: 600,
                                fontSize: '13px',
                                textDecoration: 'underline',
                                textUnderlineOffset: '3px'
                              }}
                            >
                              {ref}
                            </NavLink>
                          </span>
                        </td>
                        <td style={{ padding: '14px 16px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                            {listing.coverImage && (
                              <img
                                src={listing.coverImage}
                                alt={listing.title || 'Property'}
                                style={{
                                  width: '42px',
                                  height: '42px',
                                  borderRadius: '8px',
                                  objectFit: 'cover',
                                  flexShrink: 0,
                                  border: '1px solid var(--cmp-border)'
                                }}
                              />
                            )}
                            <div>
                              <span style={{ fontWeight: 600, color: 'var(--cmp-text)', display: 'block' }}>
                                {listing.title || listing.propertyTitle}
                              </span>
                              {listing.kind === 'RTO' && <span className="badge badge-accent" style={{ fontSize: 10.5, marginBottom: 2 }}>Real Time Offer</span>}
                              <span className="faint" style={{ fontSize: '12px' }}>
                                {location}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td style={{ padding: '14px 16px' }}>
                          <span style={{ fontSize: '13px' }}>{agentName}</span>
                        </td>
                        <td style={{ padding: '14px 16px', textAlign: 'center' }}>
                          <span
                            className="chip"
                            style={{
                              fontSize: '11px',
                              fontWeight: 700,
                              padding: '2px 8px',
                              background: listing.purpose === 'SALE' ? 'var(--cmp-brand-subtle)' : 'var(--cmp-info-subtle)',
                              color: listing.purpose === 'SALE' ? 'var(--cmp-brand)' : 'var(--cmp-info)',
                              border: 'none'
                            }}
                          >
                            {listing.purpose || 'SALE'}
                          </span>
                        </td>
                        <td style={{ padding: '14px 16px', textAlign: 'center' }}>
                          <div
                            style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                            title={listing.kind === 'RTO' ? 'Real Time Offers are checked by CMP, so no quality score is needed' : `Quality Score: ${quality} / 100`}
                          >
                            {listing.kind === 'RTO' ? <span className="faint">—</span> : (<>
                            <QualityScoreCircle score={quality} size={36} strokeWidth={3}>
                              <span
                                style={{
                                  fontSize: '11.5px',
                                  fontWeight: 800,
                                  color:
                                    quality >= 80
                                      ? 'var(--cmp-success, #16a34a)'
                                      : quality >= 60
                                      ? 'var(--cmp-warning, #d97706)'
                                      : 'var(--cmp-danger, #dc2626)'
                                }}
                              >
                                {quality}
                              </span>
                            </QualityScoreCircle>
                            </>)}
                          </div>
                        </td>
                        <td style={{ padding: '14px 20px', textAlign: 'right' }}>
                          {spotlightUntilOf(listing) ? (
                            <span className="badge badge-brand" title="In the spotlight">Spotlight until {fmtDate(spotlightUntilOf(listing))}</span>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              disabled={!biddingAvailable}
                              style={{ height: '32px', padding: '0 12px', opacity: !biddingAvailable ? 0.6 : 1 }}
                              title="Make an offer in this week's auction"
                              onClick={() => navigate(`/growth/spotlight?${listing.kind === 'RTO' ? 'rto' : 'listing'}=${listing.id}`)}
                            >
                              <span>Make an offer</span>
                            </button>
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
      </div>
    </div>
  );
}
