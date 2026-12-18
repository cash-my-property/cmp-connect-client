// Developer workspace: API shape ⇄ UI shape.
// Backend field names ek hi jagah — kuch alag nikle to sirf yahan theek karo.
import { PROJECT_DOCUMENTS, emptyDocument } from './projectDocuments';

const str = (v) => (v == null ? '' : String(v));
const numOrBlank = (v) => (v == null || v === '' ? '' : Number(v));
const numOrNull = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
const dateOnly = (v) => (v ? String(v).slice(0, 10) : '');
const isServerId = (v) => /^[a-f0-9]{24}$/i.test(String(v || ''));
const lastSegment = (url) => (url ? decodeURIComponent(String(url).split('?')[0].split('/').pop() || '') : '');

export const INTENT_LABELS = { LIVE_IN: 'Buying to live in', INVESTOR: 'Investor' };
export const CHANNEL_LABELS = { WEB: 'Website form', FORM: 'Website form', WEBSITE: 'Website form', CALL: 'Call', WHATSAPP: 'WhatsApp', EMAIL: 'Email', CHAT: 'Chat' };

const formatMoneyShort = (n) => {
  const v = Number(n);
  if (!v) return '';
  if (v >= 1000000) return `${(v / 1000000).toFixed(v % 1000000 ? 1 : 0)}m`;
  if (v >= 1000) return `${Math.round(v / 1000)}k`;
  return String(v);
};
export const budgetLabel = (b) => {
  if (!b) return '—';
  if (typeof b === 'string') return b;
  const min = formatMoneyShort(b.min);
  const max = formatMoneyShort(b.max);
  if (min && max) return `AED ${min} – ${max}`;
  if (min) return `AED ${min}+`;
  if (max) return `Up to AED ${max}`;
  return '—';
};

// ── Project ─────────────────────────────────────────────────
// Backend status (PENDING / APPROVED / REJECTED) → UI (SENT / CHECKED / REJECTED)
const DOC_STATUS_FROM_API = { PENDING: 'SENT', APPROVED: 'CHECKED', REJECTED: 'REJECTED', SENT: 'SENT', CHECKED: 'CHECKED' };
const docStatusOf = (d, hasFile) => (hasFile ? DOC_STATUS_FROM_API[String(d.status || '').toUpperCase()] || 'SENT' : 'NOT_SENT');

// Document ka "signature" — save par sirf badle hue documents bhejne ke liye (backend har bheje
// document ko PENDING kar deta hai, to bina badle bhejna approval mita deta tha)
const docSig = (d) => [d?.url || '', String(d?.number || '').trim(), String(d?.expiresOn ?? d?.expiry ?? '').slice(0, 10)].join('|');

export function mapDocuments(docs) {
  const src = docs || {};
  return Object.fromEntries(
    PROJECT_DOCUMENTS.map(({ key }) => {
      const d = src[key] || {};
      const hasFile = Boolean(d.url || d.fileName);
      return [key, {
        ...emptyDocument(),
        url: str(d.url),
        public_id: str(d.public_id),
        fileName: str(d.fileName || (d.url ? lastSegment(d.url) : '')),
        number: str(d.number),
        expiresOn: dateOnly(d.expiry ?? d.expiresOn),
        status: docStatusOf(d, hasFile),
        rejectionReason: str(d.rejectionReason),
        sentAt: str(d.sentAt || d.uploadedAt)
      }];
    })
  );
}

export const mapUnit = (u) => ({
  id: str(u.id || u._id),
  label: str(u.label),
  type: u.type || 'Apartment',
  beds: u.beds == null ? '' : u.beds,
  sizeFrom: numOrBlank(u.sizeFrom),
  sizeTo: numOrBlank(u.sizeTo),
  priceFrom: numOrBlank(u.priceFrom),
  total: Number(u.total) || 0,
  available: Number(u.available) || 0,
  reserved: Number(u.reserved) || 0,
  sold: Number(u.sold) || 0,
  soldPct: u.soldPct,
  soldValue: u.soldValue
});

export function mapProject(p) {
  if (!p) return null;
  const stats = p.stats || {};
  const brochure = p.brochure && (p.brochure.url || p.brochure.fileName)
    ? { url: str(p.brochure.url), public_id: str(p.brochure.public_id), fileName: str(p.brochure.fileName || lastSegment(p.brochure.url)) }
    : '';
  return {
    id: str(p.id || p._id),
    projectRef: str(p.projectRef),
    name: str(p.name),
    community: str(p.community),
    emirate: p.emirate || 'Dubai',
    stage: str(p.stage),
    status: p.status || 'DRAFT',
    // Pehli dafa submit kab hua (credits sirf pehli dafa) — null = kabhi nahi
    firstSubmittedAt: p.firstSubmittedAt || null,
    rejectionReason: str(p.rejectionReason),
    // Paid placement: PREMIUM / FEATURED / STANDARD + kab tak; can.feature / can.premium (sirf LIVE)
    placement: p.placement || 'STANDARD',
    featuredUntil: p.featuredUntil || null,
    premiumUntil: p.premiumUntil || null,
    can: p.can || {},
    handoverDate: dateOnly(p.handoverDate),
    launchDate: dateOnly(p.launchDate),
    buildPct: Number(p.buildPct) || 0,
    ownershipType: p.ownershipType || 'Freehold',
    governmentFeePct: p.governmentFeePct ?? 4,
    buildingsCount: numOrBlank(p.buildingsCount),
    video: p.video?.url ? { url: str(p.video.url), public_id: str(p.video.public_id), fileName: lastSegment(p.video.url) } : null,
    geo: p.geo?.lat != null && p.geo?.lng != null ? { lat: Number(p.geo.lat), lng: Number(p.geo.lng) } : null,
    locationId: p.locationId || null, // location picker — backend fills community / emirate / geo from it
    rera: str(p.rera),
    escrowAccount: str(p.escrowAccount),
    escrowBank: str(p.escrowBank),
    serviceCharge: numOrBlank(p.serviceCharge),
    dldWaiver: numOrBlank(p.dldWaiver),
    description: str(p.description),
    amenities: Array.isArray(p.amenities) ? p.amenities : [],
    unitTypes: Array.isArray(p.unitTypes) ? p.unitTypes.map(mapUnit) : [],
    paymentPlan: Array.isArray(p.paymentPlan)
      ? p.paymentPlan.map((m, i) => ({ id: str(m.id || m._id || `pp${i}`), milestone: str(m.milestone), share: Number(m.share) || 0, due: str(m.due) }))
      : [],
    photos: Array.isArray(p.photos)
      ? [...p.photos]
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        .map((ph, i) => ({
          id: str(ph.id || ph._id || ph.public_id || `ph${i}`),
          url: str(ph.url),
          public_id: str(ph.public_id),
          name: str(ph.fileName || lastSegment(ph.url)),
          caption: str(ph.caption),
          cover: Boolean(ph.cover),
          kind: 'photo'
        }))
      : [],
    coverPhoto: p.coverPhoto || null,
    brochure,
    documents: mapDocuments(p.documents),
    // Server ka checklist — hamesha isi ko dikhana
    issues: Array.isArray(p.issues) ? p.issues : undefined,
    // List rows pe server se derived totals aate hain
    unitTotals: p.unitTotals || undefined,
    fromPrice: p.fromPrice ?? undefined,
    views30d: Number(stats.views30d ?? p.views30d) || 0,
    saves: Number(stats.saves ?? p.saves) || 0,
    enquiries30d: Number(stats.enquiries30d ?? p.enquiries30d) || 0,
    sellers: Array.isArray(p.sellers) ? p.sellers.map(mapSeller) : undefined,
    _detail: Array.isArray(p.unitTypes) || Boolean(p.documents),
    // Server par jo tha (save par sirf badla hua bhejna — documents / video / brochure ke public_id na mitein)
    _loaded: {
      docs: p.documents ? Object.fromEntries(Object.entries(mapDocuments(p.documents)).map(([k, d]) => [k, docSig(d)])) : null,
      videoUrl: p.video?.url || null,
      brochureUrl: p.brochure?.url || null
    }
  };
}

const mapSeller = (s) => ({
  id: str(s.id || s._id),
  name: str(s.name || s.fullName || [s.firstName, s.lastName].filter(Boolean).join(' ')),
  position: str(s.position || s.jobTitle || s.role?.name),
  brn: str(s.brn || s.compliance?.brn),
  shownToBuyers: Boolean(s.shownToBuyers)
});

// UI form → API payload (POST / PATCH)
export function toProjectPayload(f) {
  const docs = f.documents || {};
  const loaded = f._loaded || null;
  // Sirf naye / badle hue documents (loaded snapshot na ho = naya project → sab)
  const documents = Object.fromEntries(
    PROJECT_DOCUMENTS
      .filter(({ key }) => !loaded?.docs || docSig(docs[key]) !== (loaded.docs[key] ?? docSig(null)))
      .map(({ key }) => {
        const d = docs[key] || {};
        return [key, {
          url: d.url && !String(d.url).startsWith('blob:') ? d.url : null,
          ...(d.public_id ? { public_id: d.public_id } : {}),
          fileName: d.fileName || null,
          number: str(d.number).trim() || null,
          expiry: d.expiresOn || null
        }];
      })
  );
  const brochureObj = f.brochure && typeof f.brochure === 'object' && f.brochure.url
    ? { url: f.brochure.url, ...(f.brochure.public_id ? { public_id: f.brochure.public_id } : {}), ...(f.brochure.fileName ? { fileName: f.brochure.fileName } : {}) }
    : null;
  const videoObj = f.video?.url && !String(f.video.url).startsWith('blob:')
    ? { url: f.video.url, ...(f.video.public_id ? { public_id: f.video.public_id } : {}) }
    : null;
  // Video / brochure wahi hain jo server par the → mat bhejo (server ka public_id bacha rahe)
  const sameVideo = loaded && (videoObj?.url || null) === loaded.videoUrl;
  const sameBrochure = loaded && (brochureObj?.url || null) === loaded.brochureUrl;
  return {
    name: str(f.name).trim(),
    community: str(f.community).trim(),
    emirate: f.emirate,
    stage: f.stage,
    handoverDate: f.handoverDate || null,
    buildPct: Math.max(0, Math.min(100, Number(f.buildPct) || 0)),
    ownershipType: f.ownershipType || 'Freehold',
    ...(f.governmentFeePct === '' || f.governmentFeePct == null ? {} : { governmentFeePct: Math.max(0, Math.min(10, Number(f.governmentFeePct) || 0)) }),
    buildingsCount: f.buildingsCount === '' || f.buildingsCount == null ? null : Math.max(0, Math.round(Number(f.buildingsCount) || 0)),
    ...(sameVideo ? {} : { video: videoObj }),
    geo: f.geo && f.geo.lat != null && f.geo.lng != null ? { lat: Number(f.geo.lat), lng: Number(f.geo.lng) } : null,
    locationId: f.locationId || null,
    rera: str(docs.dldRegistration?.number || f.rera).trim() || null,
    escrowAccount: str(docs.escrowLetter?.number || f.escrowAccount).trim() || null,
    escrowBank: str(f.escrowBank).trim() || null,
    serviceCharge: numOrNull(f.serviceCharge),
    dldWaiver: numOrNull(f.dldWaiver),
    description: str(f.description),
    amenities: f.amenities || [],
    unitTypes: (f.unitTypes || []).map((u) => ({
      ...(isServerId(u.id) ? { id: u.id } : {}),
      label: str(u.label).trim(),
      type: u.type,
      beds: u.beds === '' || u.beds == null ? null : Number(u.beds),
      sizeFrom: numOrNull(u.sizeFrom),
      sizeTo: numOrNull(u.sizeTo),
      priceFrom: numOrNull(u.priceFrom),
      total: Number(u.total) || 0
    })),
    paymentPlan: (f.paymentPlan || []).map((m) => ({ milestone: str(m.milestone).trim(), share: Number(m.share) || 0, due: str(m.due).trim() })),
    photos: (f.photos || [])
      .filter((p) => p.url && !String(p.url).startsWith('blob:'))
      .map((p, i) => ({ url: p.url, public_id: p.public_id || null, caption: str(p.caption), cover: Boolean(p.cover), order: i })),
    ...(sameBrochure ? {} : { brochure: brochureObj }),
    ...(Object.keys(documents).length ? { documents } : {})
  };
}

// PATCH ke liye sirf badle hue UI keys ka payload
const PATCH_KEYS = {
  photos: ['photos'],
  video: ['video'],
  brochure: ['brochure'],
  documents: ['documents', 'rera', 'escrowAccount'],
  status: []
};
export function toPartialPayload(merged, changedKeys) {
  const full = toProjectPayload(merged);
  const out = {};
  changedKeys.forEach((k) => (PATCH_KEYS[k] || [k]).forEach((pk) => { if (pk in full) out[pk] = full[pk]; }));
  return out;
}

// ── Availability ────────────────────────────────────────────
export function mapAvailability(data) {
  const d = data?.data ?? data ?? {};
  // handle() wrap: { status, data: { data: rows, totals } }
  const list = Array.isArray(d) ? d : Array.isArray(d.data) ? d.data : d.projects || d.rows || [];
  return {
    projects: list.map((p) => ({
      id: str(p.id || p._id || p.projectId),
      name: str(p.name),
      community: str(p.community),
      status: p.status || 'LIVE',
      soldPct: p.soldPct ?? p.totals?.soldPct,
      soldValue: p.soldValue ?? p.totals?.soldValue,
      movesAllowed: p.movesAllowed !== false && p.status !== 'DRAFT',
      unitTypes: (p.units || p.unitTypes || []).map(mapUnit)
    })),
    totals: d.totals || null
  };
}

// ── Enquiries ───────────────────────────────────────────────
export function mapEnquiry(e) {
  const b = e.buyer || {};
  return {
    id: str(e.id || e._id),
    buyer: str(b.name) || 'Unknown buyer',
    phone: str(b.phone),
    email: str(b.email),
    nationality: str(b.nationality),
    intent: INTENT_LABELS[b.intent] || str(b.intent),
    projectId: str(e.project?.id),
    projectName: str(e.project?.name),
    projectRef: str(e.project?.projectRef),
    unit: str(e.unitTypeLabel),
    channel: CHANNEL_LABELS[String(e.channel || '').toUpperCase()] || str(e.channel),
    budget: budgetLabel(e.budget),
    message: str(e.message),
    status: e.stage || 'NEW',
    pickedUpBy: str(e.pickedUpBy?.id),
    pickedUpByName: str(e.pickedUpBy?.name),
    pickedUpAt: e.pickedUpAt || null,
    createdAt: e.createdAt
  };
}

// ── Team ────────────────────────────────────────────────────
// Developer ki zabaan mein system roles (backend /roles bhi yehi naam deta hai)
const DEV_ROLE = { OWNER: 'Owner', DIRECTOR: 'Admin', AGENT: 'Sales', COORDINATOR: 'Marketing', VIEWER: 'Viewer', OFFICE_ADMIN: 'Office admin', ACCOUNTS: 'Accounts' };
const roleLabel = (k) => DEV_ROLE[String(k || '').toUpperCase()] || String(k || '').toLowerCase().replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const MEMBER_STATUS = { ACTIVE: 'Active', INVITED: 'Invited', INACTIVE: 'Inactive' };
export function mapMember(m) {
  const name = str(m.fullName || [m.firstName, m.lastName].filter(Boolean).join(' '));
  return {
    id: str(m.id || m._id),
    name,
    firstName: str(m.firstName),
    lastName: str(m.lastName),
    position: str(m.jobTitle || m.position || m.designation || m.profile?.jobTitle),
    email: str(m.email),
    mobile: str(m.mobile),
    access: str(typeof m.role === 'string' ? roleLabel(m.role) : (m.role?.isSystem !== false && DEV_ROLE[m.role?.key]) || m.role?.name || m.access),
    roleId: str(m.role?.id),
    isOwner: Boolean(m.isOwner || m.role?.key === 'OWNER' || m.role === 'OWNER'),
    isSelf: Boolean(m.isSelf),
    brn: str(m.brn ?? m.compliance?.brn),
    projectIds: Array.isArray(m.projectIds) ? m.projectIds.map(String) : [],
    shownToBuyers: Boolean(m.shownToBuyers),
    languages: Array.isArray(m.languages) ? m.languages : [],
    status: MEMBER_STATUS[m.status] || str(m.status)
  };
}

// ── Profile ─────────────────────────────────────────────────
export function mapProfile(d) {
  const c = d?.company || {};
  const e = d?.enquiryContacts || {};
  const r = d?.registration || {};
  return {
    name: str(c.companyName || c.name),
    nameAr: str(c.companyNameAr),
    developerType: str(c.developerType),
    emirate: str(c.emirate),
    founded: str(c.founded),
    website: str(c.website),
    about: str(c.about),
    address: str(c.officeAddress),
    logo: typeof c.logo === 'string' ? { url: c.logo, public_id: '' } : c.logo || null,
    cover: typeof c.coverImage === 'string' ? { url: c.coverImage, public_id: '' } : c.coverImage || c.cover || null,
    salesEmail: str(e.salesEmail || e.email),
    salesPhone: str(e.salesPhone || e.phone),
    whatsapp: str(e.whatsapp),
    tradeLicence: str(r.tradeLicenceNumber),
    dldNumber: str(r.dldDeveloperNumber),
    trn: str(r.trnNumber),
    verified: Boolean(r.verified ?? r.verificationStatus === 'VERIFIED'),
    verificationStatus: str(r.verificationStatus),
    memberSince: d?.memberSince || '',
    accountManager: d?.accountManager || null,
    publicPreview: {
      projects: (d?.publicPreview?.projects || []).map(mapProject),
      members: (d?.publicPreview?.members || []).map(mapSeller)
    }
  };
}

const PROFILE_FIELDS = {
  nameAr: 'companyNameAr',
  about: 'about',
  founded: 'founded',
  salesEmail: 'salesEmail',
  salesPhone: 'salesPhone',
  whatsapp: 'whatsapp',
  website: 'website',
  address: 'officeAddress',
  tradeLicence: 'tradeLicenceNumber',
  dldNumber: 'dldDeveloperNumber',
  trn: 'trnNumber'
};
export const REGISTRATION_FIELDS = ['tradeLicence', 'dldNumber', 'trn'];

// Sirf badli hui fields bhejo (registration bina wajah re-verify na ho)
export function toProfilePayload(form, original) {
  const out = {};
  Object.entries(PROFILE_FIELDS).forEach(([ui, api]) => {
    if (str(form[ui]) === str(original?.[ui])) return;
    const v = str(form[ui]).trim();
    // founded number hai — khaali ho to null
    if (ui === 'founded') {
      // Sirf 4 hindson ka saal; ghalat ho to bhejo hi mat (page pehle hi rok deta hai) — NaN → null se saal mit jata tha
      if (!v) out[api] = null;
      else if (/^\d{4}$/.test(v)) out[api] = Number(v);
      return;
    }
    out[api] = v;
  });
  if (form.logo?.url && form.logo.url !== original?.logo?.url) out.logo = { url: form.logo.url, public_id: form.logo.public_id || null };
  if (form.cover?.url && form.cover.url !== original?.cover?.url) out.cover = { url: form.cover.url, public_id: form.cover.public_id || null };
  return out;
}

// ── Home ────────────────────────────────────────────────────
export function mapHome(d) {
  const x = d?.data ?? d ?? {};
  const s = x.stats || {};
  return {
    stats: {
      liveProjects: Number(s.liveProjects) || 0,
      // Home sirf 6 projects bhejta hai — length se total nahi banta; server total na de to null
      totalProjects: s.totalProjects ?? x.totalProjects ?? null,
      unitsAvailable: Number(s.unitsAvailable) || 0,
      unitsReserved: Number(s.unitsReserved) || 0,
      unitsSold: Number(s.unitsSold) || 0,
      enquiriesWaiting: Number(s.enquiriesWaiting) || 0,
      oldestWaitingSince: s.oldestWaitingSince || null,
      nextHandover: s.nextHandover || null
    },
    needsYou: Array.isArray(x.needsYou) ? x.needsYou : [],
    projects: (x.projects || []).map(mapProject)
  };
}

// API error → user message (+ code)
export const errorMessage = (err, fallback = 'Something went wrong. Please try again.') =>
  err?.data?.message || err?.message || fallback;
export const errorCode = (err) => err?.data?.code || err?.data?.errorCode || null;
