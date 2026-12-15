import React, { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { AlertTriangle, Coins } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { cmpConnectApi } from '../../services/cmpConnectApi';
import { fmtAed, quoteCredits } from '../../utils/billing';
import './freeAllowance.css';

// Publish / submit se pehle: "is ka kitna lagega?" — GET /pricing/quote (ya /listings/:id/price).
// Sirf plan walon ke liye (credits wahi katte hain); bina plan muft counter (FreeAllowanceNote) chalta hai.
// RTO aur project hamesha SALE rate par (backend creditsFor jaisa).

const KIND = {
  LISTING: { verb: 'Publishing this listing', when: 'when it first goes live' },
  RTO: { verb: 'Entering this Real Time Offer property', when: 'when you submit it' },
  PROJECT: { verb: 'Submitting this project', when: 'when you submit it' }
};

// { location, offering } ya { listingId } → { loading, quote, credits, error, blocked }
export function useCreditQuote({ location, offering, listingId, enabled = true }) {
  const [state, setState] = useState({ loading: false, quote: null, credits: null, error: '', blocked: false });
  const loc = String(location || '').trim();
  const off = String(offering || '').toUpperCase();

  useEffect(() => {
    if (!enabled || (!listingId && (!loc || !['SALE', 'RENT'].includes(off)))) {
      setState({ loading: false, quote: null, credits: null, error: '', blocked: false });
      return undefined;
    }
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: '', blocked: false }));
    // Location type karte waqt har harf par call nahi
    const t = setTimeout(async () => {
      try {
        const res = listingId ? await cmpConnectApi.getListingPrice(listingId) : await cmpConnectApi.getPricingQuote({ location: loc, offering: off });
        if (!alive) return;
        const quote = res?.data || null;
        setState({ loading: false, quote, credits: quoteCredits(quote), error: '', blocked: false });
      } catch (err) {
        if (!alive) return;
        setState({ loading: false, quote: null, credits: null, error: err?.message || 'Could not work out the credit cost.', blocked: err?.status === 409 });
      }
    }, listingId ? 0 : 450);
    return () => { alive = false; clearTimeout(t); };
  }, [enabled, listingId, loc, off]);

  return state;
}

// Credits katte hain? Backend (subscriptionOf) ACTIVE / TRIALING ke saath PAST_DUE / UNPAID (grace) par bhi kaatta hai.
// app = useApp() ka object (ya { hasActivePlan, isPaymentOverdue })
export function planChargesCredits(app) {
  return Boolean(app?.hasActivePlan || app?.isPaymentOverdue);
}

// Plan hai (grace samet) aur ye pehli dafa live / submit ho raha hai → credits lagenge
export function useChargesCredits() {
  return planChargesCredits(useApp());
}

/**
 * Note: "Publishing this listing in Dubai Marina uses 60 credits. Your wallet has 7,300."
 * kind: LISTING | RTO | PROJECT · already: pehle live/submit ho chuka (dobara muft) → kuch nahi dikhta
 */
export function CreditCostNote({ kind = 'LISTING', location, offering, listingId, already = false, style }) {
  const { walletBalance, canChangePackage } = useApp();
  const charges = useChargesCredits();
  const enabled = charges && !already;
  const q = useCreditQuote({ location, offering: kind === 'LISTING' ? offering : 'SALE', listingId, enabled });
  if (!enabled) return null;
  const t = KIND[kind] || KIND.LISTING;

  if (!listingId && !String(location || '').trim()) {
    return (
      <div className="fa-note" role="status" style={style}>
        <Coins size={17} className="fa-note-icon" />
        <div>{t.verb} uses credits {t.when}. Add the {kind === 'PROJECT' ? 'community' : 'location'} to see the cost.</div>
      </div>
    );
  }
  if (q.loading && q.credits == null) {
    return (
      <div className="fa-note" role="status" aria-busy="true" style={style}>
        <Coins size={17} className="fa-note-icon" />
        <div>Working out the credit cost…</div>
      </div>
    );
  }
  if (q.error) {
    return (
      <div className={`fa-note${q.blocked ? ' out' : ''}`} role="status" style={style}>
        <AlertTriangle size={17} className="fa-note-icon" />
        <div>
          {q.blocked
            ? <><strong>No price is set for this location yet.</strong> CMP needs to add it before this can go live. <NavLink to="/help">Contact CMP</NavLink>.</>
            : <>Could not work out the credit cost right now. It will be shown in your wallet after it is charged.</>}
        </div>
      </div>
    );
  }
  if (q.credits == null) return null;
  if (q.credits === 0) {
    return (
      <div className="fa-note" role="status" style={style}>
        <Coins size={17} className="fa-note-icon" />
        <div><strong>No credits needed</strong> for this location.</div>
      </div>
    );
  }

  const place = q.quote?.location?.name && !q.quote?.location?.isDefault ? q.quote.location.name : String(location || '').trim() || null;
  const balance = walletBalance != null ? Number(walletBalance) : null;
  const short = balance != null && balance < q.credits;
  const aed = q.quote?.total != null ? ` (about ${fmtAed(q.quote.total)} incl. VAT)` : '';

  return (
    <div className={`fa-note${short ? ' out' : ''}`} role="status" style={style} data-credit-cost={q.credits}>
      {short ? <AlertTriangle size={17} className="fa-note-icon" /> : <Coins size={17} className="fa-note-icon" />}
      <div>
        <strong>
          {t.verb}{place ? ` in ${place}` : ''} uses {q.credits.toLocaleString('en-US')} credit{q.credits === 1 ? '' : 's'}
        </strong>
        {aed}, taken {t.when}.{' '}
        {balance != null && (
          short ? (
            <>
              Your wallet has {balance.toLocaleString('en-US')}, so {(q.credits - balance).toLocaleString('en-US')} more are needed.{' '}
              {canChangePackage ? <NavLink to="/wallet">Buy credits</NavLink> : 'Ask the account owner to add credits.'}
            </>
          ) : (
            <>Your wallet has {balance.toLocaleString('en-US')}.</>
          )
        )}
        {q.quote?.usedDefault && <span className="fa-note-sub"> Standard rate: this location has no price of its own yet.</span>}
      </div>
    </div>
  );
}

// Publish button se pehle confirm text (Portfolio) — null = poochhne ki zaroorat nahi
export async function publishCostConfirm(listing, { hasActivePlan, isPaymentOverdue, walletBalance }) {
  if (!planChargesCredits({ hasActivePlan, isPaymentOverdue }) || !listing?.id || listingWasLive(listing)) return null;
  try {
    const res = await cmpConnectApi.getListingPrice(listing.id);
    const credits = quoteCredits(res?.data);
    if (!credits) return null;
    const where = res?.data?.location?.name && !res.data.location.isDefault ? ` in ${res.data.location.name}` : '';
    const bal = walletBalance != null ? ` Your wallet has ${Number(walletBalance).toLocaleString('en-US')}.` : '';
    return `Publishing${where} uses ${credits.toLocaleString('en-US')} credits.${bal} Publish now?`;
  } catch {
    return null; // publish khud 402 / 409 batayega
  }
}

// Pehle live ho chuki (dobara publish muft). API firstPublishedAt deta hai (null = kabhi live nahi hui);
// purane jawab mein field na ho to publishedAt / UNPUBLISHED se andaza
export function listingWasLive(l) {
  if (!l) return false;
  if (Object.prototype.hasOwnProperty.call(l, 'firstPublishedAt')) return Boolean(l.firstPublishedAt);
  const st = String(l.status || l.rawStatus || '').toUpperCase();
  return st === 'LIVE' || st === 'UNPUBLISHED' || Boolean(l.publishedAt);
}
