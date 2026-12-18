import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { useApp } from './AppContext';
import { normalizeDocuments } from '../utils/projectDocuments';
import developerApi, { saveBlob } from '../services/developerApi';
import cmpConnectApi from '../services/cmpConnectApi';
import {
  mapProject, mapAvailability, mapEnquiry, mapMember, mapProfile, mapHome,
  toProjectPayload, toPartialPayload, toProfilePayload, errorCode
} from '../utils/developerMappers';

// Developer workspace store — pages hamesha isi ke functions use karte hain.
// /api/cmpConnect/developer/* (server hi source of truth — status, issues, counts).

const DeveloperContext = createContext(null);

export const PROJECT_STATUS = {
  LIVE: { label: 'Live', variant: 'success' },
  IN_REVIEW: { label: 'In review', variant: 'warning' },
  DRAFT: { label: 'Draft', variant: 'neutral' },
  HANDED_OVER: { label: 'Handed over', variant: 'accent' },
  SOLD_OUT: { label: 'Sold out', variant: 'brand' },
  REJECTED: { label: 'Sent back', variant: 'danger' }
};

export const ENQUIRY_STATUS = {
  NEW: 'New',
  CONTACTED: 'Contacted',
  QUALIFIED: 'Qualified',
  RESERVED: 'Reserved',
  LOST: 'Lost'
};

export const STAGES = ['Off-plan', 'Under Construction', 'Ready'];
export const EMIRATES = ['Dubai', 'Abu Dhabi', 'Sharjah', 'Ajman', 'Ras Al Khaimah', 'Umm Al Quwain', 'Fujairah'];
export const UNIT_KINDS = ['Apartment', 'Townhouse', 'Villa', 'Penthouse', 'Duplex', 'Plot'];
export const AMENITIES = [
  'Infinity pool', 'Rooftop pool', 'Community pool', 'Gym', 'Gym and studio', 'Spa', 'Kids play area',
  'Landscaped podium', 'Courtyard garden', 'Central park', 'Clubhouse', 'Nursery', 'Retail at ground level',
  'Covered parking', '24-hour security', 'Concierge', 'Private beach', 'Beach club', 'Cycling track', 'Metro access'
];
export const MIN_PHOTOS = 6;


// documents ko hamesha poora shape do + purane fields (rera / escrow) documents se sync
export const withDocuments = (p) => {
  const documents = normalizeDocuments(p);
  const dld = documents.dldRegistration.number;
  return {
    ...p,
    documents,
    rera: dld ? (/^RERA-/i.test(dld) ? dld : `RERA-${dld}`) : '',
    escrowAccount: documents.escrowLetter.number || '',
    escrowLetter: Boolean(documents.escrowLetter.fileName)
  };
};

export const unitTotals = (project) => {
  // List rows pe server totals deta hai
  if (project?.unitTotals && !project?.unitTypes?.length) {
    const t = project.unitTotals;
    return { total: t.total || 0, available: t.available || 0, reserved: t.reserved || 0, sold: t.sold || 0, soldValue: t.soldValue || 0 };
  }
  return (project?.unitTypes || []).reduce(
    (acc, u) => ({
      total: acc.total + (Number(u.total) || 0),
      available: acc.available + (Number(u.available) || 0),
      reserved: acc.reserved + (Number(u.reserved) || 0),
      sold: acc.sold + (Number(u.sold) || 0),
      soldValue: acc.soldValue + (Number(u.sold) || 0) * (Number(u.priceFrom) || 0)
    }),
    { total: 0, available: 0, reserved: 0, sold: 0, soldValue: 0 }
  );
};

export const fromPrice = (project) => {
  if (project?.fromPrice != null && !project?.unitTypes?.length) return project.fromPrice || null;
  const prices = (project?.unitTypes || []).map((u) => Number(u.priceFrom)).filter((n) => n > 0);
  return prices.length ? Math.min(...prices) : null;
};

// 2 decimal tak round (backend planSum jaisa) — warna 0.1 + 64.1 + 35.8 = 99.99999999999999
export const planTotal = (project) =>
  Math.round((project?.paymentPlan || []).reduce((s, m) => s + (Number(m.share) || 0), 0) * 100) / 100;

// Saare pages (limit 100 har dafa) — backend max 100 deta hai; 20 pages (2000) par ruk jao
async function fetchAllPages(fetchPage, params) {
  const first = await fetchPage({ ...params, page: 1, limit: 100 });
  let rows = Array.isArray(first?.data) ? first.data : [];
  const pages = Math.min(20, Number(first?.pagination?.pages) || 1);
  for (let page = 2; page <= pages; page += 1) {
    const res = await fetchPage({ ...params, page, limit: 100 });
    rows = rows.concat(Array.isArray(res?.data) ? res.data : []);
  }
  return { ...first, data: rows };
}

// Go-live checklist. Server bheje to wahi (source of truth); warna wahi rule client pe
// (RERA number, escrow letter, ≥1 unit type, plan = 100%, handover date, ≥6 photos).
export function localProjectIssues(project) {
  if (!project) return [];
  const issues = [];
  const docs = project.documents || normalizeDocuments(project);
  if (!String(docs.dldRegistration?.number || project.rera || '').trim()) issues.push('RERA project registration number');
  if (!docs.escrowLetter?.fileName) issues.push('escrow account letter');
  if (!(project.unitTypes || []).length) issues.push('at least one unit type');
  if (planTotal(project) !== 100) issues.push('a payment plan that adds up to 100%');
  if (!project.handoverDate) issues.push('a handover date');
  if ((project.photos || []).length < MIN_PHOTOS) issues.push('six photos or renders');
  return issues;
}
export function projectIssues(project) {
  if (!project) return [];
  if (Array.isArray(project.issues)) return project.issues;
  return localProjectIssues(project);
}

export const formatAed = (n) => {
  const v = Number(n);
  if (!v) return '—';
  if (v >= 1000000) return `AED ${(v / 1000000).toFixed(2)}m`;
  return `AED ${v.toLocaleString('en-AE')}`;
};

export const formatDate = (iso) => {
  if (!iso) return 'Not set';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const timeAgo = (iso) => {
  if (!iso) return '—';
  const diff = Date.now() - new Date(iso).getTime();
  const h = Math.floor(diff / 3600000);
  if (h < 1) return 'Just now';
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
  const d = Math.floor(h / 24);
  return `${d} day${d === 1 ? '' : 's'} ago`;
};

export const newId = (prefix) => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// ── Counts / totals jab server na bheje ──────
const countBy = (rows, key, keys) => {
  const c = { ALL: rows.length };
  keys.forEach((k) => { c[k] = 0; });
  rows.forEach((r) => { c[r[key]] = (c[r[key]] || 0) + 1; });
  return c;
};

// Server ne totals na bheje hon to list se gin lo
function projectTotalsOf(projects, enquiries) {
  return projects.reduce((acc, p) => {
    const t = unitTotals(p);
    return {
      liveProjects: acc.liveProjects + (p.status === 'LIVE' ? 1 : 0),
      unitsAvailable: acc.unitsAvailable + t.available,
      unitsReserved: acc.unitsReserved + t.reserved,
      unitsSold: acc.unitsSold + t.sold,
      enquiries30d: acc.enquiries30d + (p.enquiries30d || 0),
      views30d: acc.views30d + (p.views30d || 0)
    };
  }, { liveProjects: 0, unitsAvailable: 0, unitsReserved: 0, unitsSold: 0, enquiries30d: 0, views30d: 0, notPickedUp: enquiries.filter((e) => !e.pickedUpBy && e.status === 'NEW').length });
}

// Server options ya local defaults (server fail) — ek hi shape
export function buildProjectOptions(o) {
  const list = (v, fallback) => (Array.isArray(v) && v.length ? v : fallback);
  const statusLabels = Object.fromEntries(Object.entries(PROJECT_STATUS).map(([k, v]) => [k, v.label]));
  (o?.statuses || []).forEach((st) => { if (st?.value) statusLabels[st.value] = st.label || statusLabels[st.value] || st.value; });
  const documentLabels = {};
  (o?.documents || []).forEach((d) => { if (d?.key && d.label) documentLabels[d.key] = d.label; });
  return {
    fromServer: Boolean(o),
    stages: list(o?.stages, STAGES),
    emirates: list(o?.emirates, EMIRATES),
    unitKinds: list(o?.unitKinds, UNIT_KINDS),
    amenities: list(o?.amenities, AMENITIES),
    statusOrder: (o?.statuses || []).map((st) => st.value).filter(Boolean),
    statusLabels,
    documentLabels
  };
}
const DEFAULT_OPTIONS = buildProjectOptions(null);

// Provider ke bahar bhi safe (badge / editor kahin bhi render ho)
export function useProjectOptions() {
  const ctx = useContext(DeveloperContext);
  return ctx?.projectOptions || DEFAULT_OPTIONS;
}

export function DeveloperProvider({ children }) {
  const { account } = useApp();

  // Server caches
  const [liveProjects, setLiveProjects] = useState([]);
  const [liveProjectMeta, setLiveProjectMeta] = useState({ counts: null, totals: null });
  const [liveDetails, setLiveDetails] = useState({});
  const [liveEnquiries, setLiveEnquiries] = useState([]);
  const [liveEnquiryMeta, setLiveEnquiryMeta] = useState({ counts: null, notPickedUp: 0 });
  const [liveTeam, setLiveTeam] = useState([]);
  const [liveTeamMeta, setLiveTeamMeta] = useState({ summary: null, projects: {} });
  const [liveProfile, setLiveProfile] = useState(null);
  const [liveHome, setLiveHome] = useState(null);
  const [liveAvailability, setLiveAvailability] = useState(null);
  const [roles, setRoles] = useState([]);
  const [options, setOptions] = useState(null);

  const liveDetailsRef = useRef(liveDetails);
  liveDetailsRef.current = liveDetails;
  const liveProfileRef = useRef(liveProfile);
  liveProfileRef.current = liveProfile;

  const companyName = account?.organization?.companyName || account?.organization?.name || liveProfile?.name || '';

  // ── Projects ──────────────────────────────────────────────
  const projectsReq = useRef(0);
  const loadProjects = useCallback(async (params = {}) => {
    const reqId = ++projectsReq.current;
    const res = await fetchAllPages((p) => developerApi.listProjects(p), params);
    if (reqId !== projectsReq.current) return; // purana jawab
    setLiveProjects((res?.data || []).map(mapProject));
    setLiveProjectMeta({ counts: res?.counts || null, totals: res?.totals || null });
  }, []);

  const loadProject = useCallback(async (id) => {
    const res = await developerApi.getProject(id);
    const p = mapProject(res?.data);
    setLiveDetails((prev) => ({ ...prev, [p.id]: p }));
    return p;
  }, []);

  const loadOptions = useCallback(async () => {
    const res = await developerApi.projectOptions().catch(() => null);
    if (res?.data) setOptions(res.data);
    return res?.data || null;
  }, []);

  // Form options (stages, emirates, unit kinds, labels, amenities) — server se, ek dafa
  useEffect(() => {
    if (!options) loadOptions();
  }, [options, loadOptions]);

  // Save ka jawab (toDetail) sellers [] aur stats 0 bhejta hai — pehle wale rakho
  const keepDetailExtras = (p, prev) => {
    if (!prev) return p;
    const out = { ...p };
    if ((!p.sellers || !p.sellers.length) && prev.sellers?.length) out.sellers = prev.sellers;
    if (!p.views30d && !p.saves && !p.enquiries30d) {
      out.views30d = prev.views30d || 0;
      out.saves = prev.saves || 0;
      out.enquiries30d = prev.enquiries30d || 0;
    }
    return out;
  };
  const storeSaved = (p) => storeDetail(keepDetailExtras(p, liveDetailsRef.current[p.id]));

  const storeDetail = (p) => {
    setLiveDetails((prev) => ({ ...prev, [p.id]: p }));
    setLiveProjects((prev) => {
      const exists = prev.some((x) => x.id === p.id);
      return exists ? prev.map((x) => (x.id === p.id ? { ...x, ...p } : x)) : [p, ...prev];
    });
  };

  // Save (create / edit). Returns saved project (status + issues server se)
  const saveProject = useCallback(async (form, { isNew } = {}) => {
    const payload = toProjectPayload(form);
    const res = isNew ? await developerApi.createProject(payload) : await developerApi.updateProject(form.id, payload);
    const p = mapProject(res?.data);
    storeSaved(p);
    return p;
  }, []);

  // Partial update (photos / brochure / documents tab se)
  const updateProject = useCallback(async (id, patch) => {
    const current = liveDetailsRef.current[id];
    if (!current) throw new Error('Project is still loading. Please try again.');
    const merged = { ...current, ...patch };
    const res = await developerApi.updateProject(id, toPartialPayload(merged, Object.keys(patch)));
    const p = mapProject(res?.data);
    storeSaved(p);
    return p;
  }, []);

  const updateDocument = useCallback((projectId, key, patch) => {
    const current = liveDetailsRef.current[projectId];
    if (!current) return Promise.resolve(null);
    return updateProject(projectId, { documents: { ...current.documents, [key]: { ...current.documents[key], ...patch } } });
  }, [updateProject]);

  const deleteProject = useCallback(async (id) => {
    await developerApi.deleteProject(id);
    setLiveProjects((prev) => prev.filter((p) => p.id !== id));
    setLiveDetails((prev) => { const n = { ...prev }; delete n[id]; return n; });
  }, []);

  const markSoldOut = useCallback(async (id) => {
    const res = await developerApi.markSoldOut(id);
    if (res?.data) storeDetail(mapProject(res.data));
    else await loadProject(id);
  }, [loadProject]);

  // Featured / Premium (credits) — kind FEATURED | PREMIUM
  const placeProject = useCallback(async (id, kind) => {
    const res = await (kind === 'PREMIUM' ? developerApi.premiumProject(id) : developerApi.featureProject(id));
    if (res?.data) {
      const mapped = mapProject(res.data);
      storeDetail(mapped);
      setLiveProjects((prev) => prev.map((p) => (p.id === id ? { ...p, placement: mapped.placement, featuredUntil: mapped.featuredUntil, premiumUntil: mapped.premiumUntil, can: mapped.can } : p)));
    } else await loadProject(id);
  }, [loadProject]);

  // ── Availability ─────────────────────────────────────────
  const loadAvailability = useCallback(async () => {
    const res = await developerApi.availability();
    setLiveAvailability(mapAvailability(res));
  }, []);

  const moveUnit = useCallback(async (projectId, unitId, action, enquiryId) => {
    await developerApi.moveUnit(projectId, unitId, action, enquiryId);
    await loadAvailability();
    if (liveDetailsRef.current[projectId]) loadProject(projectId).catch(() => {});
  }, [loadAvailability, loadProject]);

  const loadMovements = useCallback(async (projectId) => {
    const res = await developerApi.movements(projectId);
    const d = res?.data;
    return Array.isArray(d) ? d : Array.isArray(d?.data) ? d.data : d?.rows || [];
  }, []);

  // ── Enquiries ────────────────────────────────────────────
  const enquiriesReq = useRef(0);
  const loadEnquiries = useCallback(async (params = {}) => {
    const reqId = ++enquiriesReq.current;
    const res = await fetchAllPages((p) => developerApi.listEnquiries(p), params);
    if (reqId !== enquiriesReq.current) return;
    setLiveEnquiries((res?.data || []).map(mapEnquiry));
    setLiveEnquiryMeta({ counts: res?.counts || null, notPickedUp: Number(res?.notPickedUp) || 0 });
  }, []);

  const pickUpEnquiry = useCallback(async (id) => {
    try {
      const res = await developerApi.pickUpEnquiry(id);
      if (res?.data) setLiveEnquiries((prev) => prev.map((e) => (e.id === id ? mapEnquiry(res.data) : e)));
      else await loadEnquiries();
      return { ok: true };
    } catch (err) {
      if (errorCode(err) === 'ALREADY_PICKED_UP' || err.status === 409) {
        await loadEnquiries().catch(() => {});
        return { ok: false, taken: true, message: err?.data?.message || 'Someone on your team picked this up first.' };
      }
      throw err;
    }
  }, [loadEnquiries]);

  const updateEnquiry = useCallback(async (id, patch) => {
    const body = {};
    if (patch.status) body.stage = patch.status;
    if ('pickedUpBy' in patch) body.pickedUpBy = patch.pickedUpBy || null;
    const res = await developerApi.updateEnquiry(id, body);
    if (res?.data) setLiveEnquiries((prev) => prev.map((e) => (e.id === id ? mapEnquiry(res.data) : e)));
    else await loadEnquiries();
  }, [loadEnquiries]);

  // ── Team ─────────────────────────────────────────────────
  const loadTeam = useCallback(async () => {
    const res = await developerApi.listMembers();
    setLiveTeam((res?.data || []).map(mapMember));
    const projMap = res?.projects || {};
    setLiveTeamMeta({ summary: res?.summary || null, projects: projMap });
  }, []);

  const loadRoles = useCallback(async () => {
    const res = await developerApi.listRoles().catch(() => null);
    const list = res?.data?.roles || [];
    setRoles(list);
    return list;
  }, []);

  // patch: { shownToBuyers?, projectIds?, brn?, languages? }
  const updateMember = useCallback(async (id, patch) => {
    const res = await developerApi.updateMember(id, patch);
    if (res?.data && (res.data.id || res.data._id)) setLiveTeam((prev) => prev.map((m) => (m.id === id ? mapMember(res.data) : m)));
    else await loadTeam();
  }, [loadTeam]);

  // Invite (existing route) phir developer fields PATCH
  const addMember = useCallback(async (member) => {
    const res = await developerApi.inviteMember({
      firstName: member.firstName,
      lastName: member.lastName || undefined,
      email: member.email,
      mobile: member.mobile,
      roleId: member.roleId,
      ...(member.brn ? { brn: member.brn } : {})
    });
    const newId = res?.data?.id || res?.data?._id || res?.data?.member?.id;
    // Invite ho chuka — iske baad ki PATCH fail ho to bhi "invite fail" nahi; warning wapas do
    let warning = '';
    if (newId && (member.projectIds?.length || member.shownToBuyers)) {
      try {
        await developerApi.updateMember(newId, { projectIds: member.projectIds, shownToBuyers: member.shownToBuyers, ...(member.brn ? { brn: member.brn } : {}) });
      } catch (err) {
        warning = err?.data?.message || err?.message || 'Projects and buyer visibility could not be saved.';
      }
    }
    await loadTeam().catch(() => {});
    return { warning };
  }, [loadTeam]);

  const resendMemberInvite = useCallback(async (id) => {
    await cmpConnectApi.resendInvite(id);
    await loadTeam().catch(() => {});
  }, [loadTeam]);

  const reactivateMember = useCallback(async (id) => {
    await developerApi.setMemberStatus(id, 'ACTIVE');
    await loadTeam();
  }, [loadTeam]);

  const removeMember = useCallback(async (id) => {
    await developerApi.setMemberStatus(id, 'INACTIVE');
    await loadTeam();
  }, [loadTeam]);

  // ── Profile ──────────────────────────────────────────────
  const loadProfile = useCallback(async () => {
    const res = await developerApi.getProfile();
    setLiveProfile(mapProfile(res?.data));
  }, []);

  const saveProfile = useCallback(async (form) => {
    const payload = toProfilePayload(form, liveProfileRef.current);
    if (!Object.keys(payload).length) return { requiresReview: false };
    const res = await developerApi.updateProfile(payload);
    let saved = null;
    if (res?.data && (res.data.company || res.data.registration)) { saved = mapProfile(res.data); setLiveProfile(saved); }
    else await loadProfile();
    return { requiresReview: Boolean(res?.requiresReview ?? res?.data?.requiresReview), saved };
  }, [loadProfile]);

  // ── Home ─────────────────────────────────────────────────
  const loadHome = useCallback(async () => {
    const res = await developerApi.home();
    setLiveHome(mapHome(res));
  }, []);

  // ── Uploads + exports ────────────────────────────────────
  // kind: photo | brochure | document | video | logo | cover
  const uploadFile = useCallback(async (file, kind) => (
    kind === 'logo' || kind === 'cover' ? developerApi.uploadLogo(file, kind) : developerApi.uploadProjectFile(file, kind)
  ), []);

  // Doosra argument (purana local CSV builder) ab istemal nahi hota — server CSV deta hai
  const exportCsv = useCallback(async (what) => {
    const blob = what === 'projects' ? await developerApi.exportProjects() : await developerApi.exportEnquiries();
    saveBlob(blob, `${what}.csv`);
  }, []);

  // ── Exposed state ────────────────────────────────────────
  const projectOptions = useMemo(() => buildProjectOptions(options), [options]);

  const value = useMemo(() => {
    const projects = liveProjects;
    const enquiries = liveEnquiries;
    const team = liveTeam;

    const getProject = (id) => liveDetails[id] || liveProjects.find((p) => p.id === id) || null;

    const projectCounts = liveProjectMeta.counts
      ? { ALL: 0, ...liveProjectMeta.counts }
      : countBy(projects, 'status', Object.keys(PROJECT_STATUS));
    const projectTotals = liveProjectMeta.totals || projectTotalsOf(projects, enquiries);

    const enquiryCounts = liveEnquiryMeta.counts
      ? { ALL: 0, ...liveEnquiryMeta.counts }
      : countBy(enquiries, 'status', Object.keys(ENQUIRY_STATUS));
    const notPickedUp = liveEnquiryMeta.notPickedUp;

    const projectName = (id) =>
      projects.find((p) => p.id === id)?.name || liveTeamMeta.projects?.[id]?.name || '';

    const teamSummary = liveTeamMeta.summary || {
      total: team.length,
      pendingInvites: team.filter((m) => m.status === 'Invited').length,
      shownToBuyers: team.filter((m) => m.shownToBuyers).length,
      projectsCovered: new Set(team.flatMap((m) => m.projectIds || [])).size
    };

    // Assign karne layak projects (team page) — team API ka map ya projects list
    const assignableProjects = liveTeamMeta.projects && Object.keys(liveTeamMeta.projects).length
      ? Object.entries(liveTeamMeta.projects).map(([id, p]) => ({ id, name: p.name }))
      : projects.map((p) => ({ id: p.id, name: p.name }));

    return {
      isLive: true,
      isConnected: true,
      companyName,
      company: liveProfile,
      options,
      projectOptions,
      roles,

      projects,
      projectCounts,
      projectTotals,
      getProject,
      projectName,
      loadProjects,
      loadProject,
      loadOptions,
      saveProject,
      updateProject,
      updateDocument,
      deleteProject,
      markSoldOut,
      placeProject,

      availability: liveAvailability,
      loadAvailability,
      moveUnit,
      loadMovements,

      enquiries,
      enquiryCounts,
      notPickedUp,
      loadEnquiries,
      pickUpEnquiry,
      updateEnquiry,

      team,
      teamSummary,
      assignableProjects,
      loadTeam,
      loadRoles,
      updateMember,
      addMember,
      removeMember,
      resendMemberInvite,
      reactivateMember,

      loadProfile,
      saveProfile,

      home: liveHome,
      loadHome,

      uploadFile,
      exportCsv
    };
  }, [
    companyName, options, projectOptions, roles, liveProjects, liveProjectMeta, liveDetails,
    liveEnquiries, liveEnquiryMeta, liveTeam, liveTeamMeta, liveProfile,
    liveHome, liveAvailability, loadProjects, loadProject, loadOptions, saveProject, updateProject, updateDocument,
    deleteProject, markSoldOut, placeProject, loadAvailability, moveUnit, loadMovements, loadEnquiries, pickUpEnquiry, updateEnquiry,
    loadTeam, loadRoles, updateMember, addMember, removeMember, resendMemberInvite, reactivateMember, loadProfile, saveProfile, loadHome, uploadFile, exportCsv
  ]);

  return <DeveloperContext.Provider value={value}>{children ?? <Outlet />}</DeveloperContext.Provider>;
}

export function useDeveloper() {
  const ctx = useContext(DeveloperContext);
  if (!ctx) throw new Error('useDeveloper must be used within a DeveloperProvider');
  return ctx;
}

// Page pe live data load karne ka chhota hook: { loading, error, reload }
export function useLoad(loader, deps = []) {
  const { isLive } = useDeveloper();
  const [state, setState] = useState({ loading: isLive, error: '' });
  const run = useCallback(async () => {
    if (!isLive) { setState({ loading: false, error: '' }); return; }
    setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      await loader();
      setState({ loading: false, error: '' });
    } catch (err) {
      setState({ loading: false, error: err?.data?.message || err?.message || 'Could not load this page.' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLive, ...deps]);
  useEffect(() => { run(); }, [run]);
  return { ...state, reload: run };
}
