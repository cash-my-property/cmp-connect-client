// Billing (Stripe) helpers — /api/cmpConnect/billing/*
// Card kabhi hamare paas nahi aata: checkout aur portal dono Stripe ke hosted page hain.
import { cmpConnectApi } from '../services/cmpConnectApi';

export const SUB_STATUS = {
  ACTIVE: { label: 'Active', tone: 'success' },
  TRIALING: { label: 'Trial', tone: 'success' },
  PAST_DUE: { label: 'Payment overdue', tone: 'danger' },
  UNPAID: { label: 'Unpaid', tone: 'danger' },
  PAUSED: { label: 'Paused', tone: 'warning' },
  INCOMPLETE: { label: 'Waiting for payment', tone: 'warning' },
  CANCELED: { label: 'Cancelled', tone: 'neutral' }
};

// Aisi subscription jise Stripe portal se chalaya jata hai (plan badalna, card, cancel).
// INCOMPLETE = checkout shuru hua par pay nahi hua → abhi koi plan nahi.
export const isManagedPlan = (sub) => ['ACTIVE', 'TRIALING', 'PAST_DUE', 'UNPAID', 'PAUSED'].includes(sub?.status);

export const periodLabel = (p) => (p === 'YEARLY' ? 'Yearly' : 'Monthly');

// Plan khatam hone wala hai? Stripe ka naya API portal cancel par `cancel_at` deta hai,
// purana `cancel_at_period_end` — dono ko maano. Date ya null.
export const subEndsAt = (sub) => {
  if (!sub) return null;
  if (sub.cancelAt) return sub.cancelAt;
  return sub.cancelAtPeriodEnd ? sub.currentPeriodEnd || null : null;
};

export const fmtDate = (d) => {
  if (!d) return null;
  const x = new Date(d);
  return Number.isNaN(x.getTime()) ? null : x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const fmtAed = (n) => {
  const v = Number(n) || 0;
  const d = Number.isInteger(v) ? 0 : 2;
  return `AED ${v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`;
};

// Overdue ka jumla — grace ke andar (publish chal raha hai) ya khatam (ruka hua)
// grace = { graceDays, since, until, daysLeft, inGrace } (backend)
export function overdueText(grace, planName) {
  const what = planName ? `Your ${planName} package payment` : 'Your package payment';
  if (grace?.inGrace) {
    const d = Number(grace.daysLeft) || 0;
    const until = fmtDate(grace.until);
    const left = d <= 1 ? 'less than a day' : `${d} more days`;
    return {
      tone: 'warning',
      title: 'Payment failed',
      text: `${what} failed. Publishing continues for ${left}${until ? ` (until ${until})` : ''}. Update the card to avoid an interruption.`
    };
  }
  return {
    tone: 'danger',
    title: 'Payment overdue',
    text: `${what} is overdue${grace?.graceDays ? ` and the ${grace.graceDays}-day grace period has ended` : ''}, so publishing is paused until the card is updated.`
  };
}

// Ek saal ka kharcha (VAT samet) — monthly aur yearly plans ko ek paimane par
const yearOf = (priceAed, billingPeriod) => (Number(priceAed) || 0) * (billingPeriod === 'YEARLY' ? 1 : 12);

/**
 * Chalu plan ke muqable mein ye card kya hai:
 *   'current' | 'upgrade' | 'downgrade' | 'period' (wahi plan, doosra Type)
 * `card` = /public/packages ka card, `sub` = /billing/subscription.
 */
export function compareToCurrent(card, sub) {
  if (!sub || !card) return null;
  // Portal se agli renewal par badalna chuna hua hai
  if (sub.scheduledPlan?.key && card.key === sub.scheduledPlan.key) return 'scheduled';
  if (sub.packageKey && card.key === sub.packageKey) return 'current';
  const curName = String(sub.plan?.name || '').trim().toLowerCase();
  if (curName && String(card.name).trim().toLowerCase() === curName) {
    return card.billingPeriod === sub.plan?.billingPeriod ? 'current' : 'period';
  }
  const mine = yearOf(sub.plan?.priceAed, sub.plan?.billingPeriod);
  const theirs = yearOf(card.pricing?.price?.total, card.billingPeriod);
  return theirs >= mine ? 'upgrade' : 'downgrade';
}

// Server ke jawab ko seedhe jumle mein (status code ke hisaab se)
export function billingErrorText(err, fallback = 'Something went wrong. Please try again.') {
  if (!err) return fallback;
  if (err.status === 503) return err.message || 'Payments are not available yet. Please try again later.';
  if (err.status === 403) return err.message || 'Only the company owner can change the plan or payment details.';
  return err.message || fallback;
}

// Plan kharido → Stripe Checkout par bhej do
// Pehli khareed CMP approval mangti ho (202, approvalRequired) → redirect nahi, { approvalRequired, request } wapas
export async function goToCheckout(key) {
  // Pay ke baad seedha confirmation page; cancel par Billing
  const res = await cmpConnectApi.startCheckout(key, { _silent: true }, { successPath: '/billing/success', cancelPath: '/billing' });
  if (res?.data?.approvalRequired) return { approvalRequired: true, request: res.data.request || null };
  const url = res?.data?.url;
  if (!url) throw new Error('Could not open the payment page. Please try again.');
  window.location.assign(url);
}

// Top-up pack kharido → Stripe (ek dafa ki payment). Wapas /billing/success?topup=success&session_id=…
// CMP approval switch ON ho (202, approvalRequired) → redirect nahi, { approvalRequired, request } wapas
export async function goToTopupCheckout(key) {
  const res = await cmpConnectApi.startTopupCheckout(key, { successPath: '/billing/success', cancelPath: '/wallet' }, { _silent: true });
  if (res?.data?.approvalRequired) return { approvalRequired: true, request: res.data.request || null };
  const url = res?.data?.url;
  if (!url) throw new Error('Could not open the payment page. Please try again.');
  window.location.assign(url);
}

// Rate card se ek cheez ({ key, credits, durationDays })
// Paid placement badge: SPOTLIGHT > PREMIUM > FEATURED > BOOST (backend placementOf jaisa)
export const PLACEMENT = {
  SPOTLIGHT: { label: 'Spotlight', field: 'spotlightUntil', badge: 'badge-brand', bg: 'var(--cmp-brand)' },
  PREMIUM: { label: 'Premium', field: 'premiumUntil', badge: 'badge-accent', bg: 'var(--cmp-accent)' },
  FEATURED: { label: 'Featured', field: 'featuredUntil', badge: 'badge-neutral', bg: 'var(--cmp-info)' },
  BOOST: { label: 'Boosted', field: 'boostedUntil', badge: 'badge-neutral', bg: 'var(--cmp-success)' }
};
const isFuture = (d) => !!d && new Date(d) > new Date();
// Ye placement abhi chal raha hai? (date se; backend placement sirf PREMIUM/FEATURED/STANDARD deta hai)
export function hasPlacement(l, kind) {
  const p = l && PLACEMENT[kind];
  if (!p) return false;
  if (kind === 'BOOST' && l.boosted === true) return true;
  return isFuture(l[p.field]) || (l[p.field] === undefined && l.placement === kind);
}
// Sab se ooncha chalta placement: SPOTLIGHT > PREMIUM > FEATURED > BOOST > null
export function placementKey(l) {
  return l ? ['SPOTLIGHT', 'PREMIUM', 'FEATURED', 'BOOST'].find((k) => hasPlacement(l, k)) || null : null;
}
// { label, until, badge, bg, key } ya null
export function placementInfo(l) {
  const key = placementKey(l);
  const p = key && PLACEMENT[key];
  return p ? { ...p, key, until: l[p.field] || null } : null;
}

export const rateOf = (rates, key) => (Array.isArray(rates) ? rates.find((r) => r.key === key) : null) || null;

// Stripe billing portal (plan badalna yahan nahi — POST /billing/plan-changes).
//   goToPortal()                    card, invoices
//   goToPortal({ cancel: true })    cancel flow → /billing/success?change=cancelled
export async function goToPortal(body = {}) {
  const res = await cmpConnectApi.openBillingPortal({ _silent: true }, body);
  const url = res?.data?.url;
  if (!url) throw new Error('Could not open billing. Please try again.');
  window.location.assign(url);
}

// ── Credit wallet (GET /billing/wallet) ──
// Ledger ki har row: type GRANT/DEDUCT/REVERSAL/ADJUST, reason, credits (+ jama / − kharch)
export const LEDGER_TYPE = {
  GRANT: { label: 'Added', tone: 'success' },
  DEDUCT: { label: 'Used', tone: 'neutral' },
  REVERSAL: { label: 'Reversed', tone: 'warning' },
  ADJUST: { label: 'Adjusted', tone: 'accent' },
  EXPIRE: { label: 'Expired', tone: 'danger' }
};

const LEDGER_REASON = {
  PLAN_INVOICE: 'Package credits',
  PLAN_UPGRADE: 'Upgrade credits',
  LISTING_PUBLISH: 'Listing published',
  REFUND: 'Refund',
  DISPUTE_LOST: 'Payment dispute',
  ADMIN: 'Adjustment by CMP',
  TOPUP: 'Credits top-up',
  LISTING_REFRESH: 'Listing refreshed',
  LISTING_FEATURED: 'Featured placement',
  LISTING_PREMIUM: 'Premium placement',
  LISTING_BOOST: 'Smart Boost',
  SPOTLIGHT_BID: 'Community Spotlight offer',
  SPOTLIGHT_RETURN: 'Spotlight offer returned',
  PLAN_EXPIRE: 'Unused plan credits expired',
  PERIOD_END: 'Unused plan credits expired',
  EXPIRE: 'Unused plan credits expired',
  RTO_SUBMIT: 'Real Time Offer property entered',
  RTO_FEATURED: 'Real Time Offer · Featured placement',
  RTO_PREMIUM: 'Real Time Offer · Premium placement',
  RTO_BOOST: 'Real Time Offer · Smart Boost',
  PROJECT_SUBMIT: 'Project submitted',
  PROJECT_FEATURED: 'Featured project',
  PROJECT_PREMIUM: 'Premium project',
  CREDIT_RETURN: 'Credits returned by CMP',
  TOPUP_EXPIRED: 'Top-up credits expired'
};

// Top-up grant row: "450 of 500 left · valid until 30 Dec 2026" (expiresAt null = kabhi expire nahi)
export function topupGrantInfo(e) {
  if (!e || e.bucket !== 'TOPUP' || !(Number(e.credits) > 0)) return '';
  const parts = [];
  if (e.remaining != null) parts.push(Number(e.remaining) > 0 ? `${Number(e.remaining).toLocaleString('en-US')} of ${Number(e.credits).toLocaleString('en-US')} left` : 'all used or expired');
  if (Number(e.remaining) > 0 || e.remaining == null) {
    const d = fmtDate(e.expiresAt);
    parts.push(d ? (new Date(e.expiresAt) < new Date() ? `expired ${d}` : `valid until ${d}`) : 'never expires');
  }
  return parts.join(' · ');
}

// Request ki qism (GET /billing/plan-changes rows) — NEW / TOPUP mein from null hota hai
export const PLAN_CHANGE_DIRECTION = { NEW: 'New plan', UPGRADE: 'Upgrade', DOWNGRADE: 'Downgrade', TOPUP: 'Top-up' };

// Plan change requests (POST /billing/plan-changes)
export const PLAN_CHANGE_STATUS = {
  PENDING: { label: 'Waiting for CMP', tone: 'warning' },
  APPROVED: { label: 'Approved, being applied', tone: 'accent' },
  APPLIED: { label: 'Done', tone: 'success' },
  REJECTED: { label: 'Not approved', tone: 'danger' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
  FAILED: { label: 'Payment failed', tone: 'danger' }
};

// Quote → credits (backend creditsFor jaisa: rate ke credits, warna net ÷ AED per credit)
export function quoteCredits(q) {
  if (!q) return null;
  if (q.rate?.credits != null) return Math.max(0, Math.round(Number(q.rate.credits)));
  const per = Number(q.rate?.aedPerCredit);
  if (per > 0 && q.net != null) return Math.max(0, Math.ceil(Number(q.net) / per));
  return q.credits != null ? Math.max(0, Math.round(Number(q.credits))) : null;
}

// Ledger entry kis cheez ki hai → link (ref.listingId RTO/project ke liye unka id hota hai)
export function ledgerLink(e) {
  if (e?.ref?.projectId) return { to: `/developer/projects/${e.ref.projectId}`, label: 'View project' };
  const id = e?.ref?.listingId;
  if (!id) return null;
  if (String(e.reason || '').startsWith('RTO_')) return { to: `/rto/${id}`, label: 'View property' };
  if (String(e.reason || '').startsWith('PROJECT_')) return { to: `/developer/projects/${id}`, label: 'View project' };
  return { to: `/properties/${id}/edit`, label: 'View listing' };
}

// Credit return requests (Wallet → Refunds)
export const RETURN_STATUS = {
  PENDING: { label: 'Pending', tone: 'warning' },
  APPROVED: { label: 'Approved', tone: 'success' },
  REJECTED: { label: 'Rejected', tone: 'danger' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' }
};

// Contracts (Wallet → Contract)
export const CONTRACT_STATUS = {
  ACTIVE: { label: 'Active', tone: 'success' },
  EXPIRED: { label: 'Expired', tone: 'neutral' },
  TERMINATED: { label: 'Terminated', tone: 'danger' },
  DRAFT: { label: 'Not started', tone: 'warning' }
};

const TONE_VAR = { success: 'var(--cmp-success)', warning: 'var(--cmp-warning)', danger: 'var(--cmp-danger)', accent: 'var(--cmp-brand)', neutral: 'var(--cmp-text-muted)' };
// Chhota rang wala pill (status) — inline style
export const pillStyle = (tone = 'neutral') => {
  const c = TONE_VAR[tone] || TONE_VAR.neutral;
  return {
    display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '2px 10px', borderRadius: '999px', fontSize: '12px', fontWeight: 600, whiteSpace: 'nowrap',
    color: c, border: `1px solid color-mix(in srgb, ${c} 55%, transparent)`, background: `color-mix(in srgb, ${c} 10%, transparent)`
  };
};

export function ledgerTitle(e) {
  return LEDGER_REASON[e?.reason] || LEDGER_TYPE[e?.type]?.label || 'Credits';
}

// "Dubai Marina · SALE · AED 450" jaisa note, warna location / package
export function ledgerDetail(e) {
  if (!e) return '';
  // Top-up note mein "· valid until 2027-01-01" — expiry topupGrantInfo dikhata hai (remaining ke saath)
  if (e.note) return e.bucket === 'TOPUP' ? e.note.replace(/\s*·\s*valid until \d{4}-\d{2}-\d{2}/, '') : e.note;
  return e.ref?.location || e.ref?.packageKey || '';
}

export const fmtCredits = (n) => {
  const v = Number(n) || 0;
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toLocaleString('en-US')}`;
};

export const fmtDateTime = (d) => {
  if (!d) return '';
  const x = new Date(d);
  return Number.isNaN(x.getTime()) ? '' : x.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
