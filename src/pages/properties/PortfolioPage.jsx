import React, { useState, useMemo, useCallback, useEffect } from 'react';
import usePersistentState from '../../hooks/usePersistentState';
import { confirmDialog, toast } from '../../components/common/Feedback';
import { SkeletonTable } from '../../components/common/Skeleton';
import { NavLink } from 'react-router-dom';
import { useApp } from '../../context/AppContext';
import { rateOf, fmtDate, placementInfo, placementKey, hasPlacement } from '../../utils/billing';
import {
  CountBadge,
  SearchInput,
  QualityScoreCircle,
  Drawer
} from '../../components/ui';
import { useDebounce } from '../../hooks';
import cmpConnectApi from '../../services/cmpConnectApi';
import { publicListingUrl } from '../../utils/publicLinks';
import CardCarousel from '../../components/common/CardCarousel';
import { publishCostConfirm, listingWasLive, planChargesCredits } from '../../components/common/CreditCost';
import { dubaiToday, dubaiDateToPastIso } from '../../utils/dubaiTime';

import {
  Grid,
  List,
  Plus,
  Sliders,
  SlidersHorizontal,
  Bell,
  ChevronDown,
  Download,
  Copy,
  Check,
  AlertTriangle,
  AlertOctagon,
  Tag,
  Maximize2,
  Bed,
  Bath,
  MapPin,
  Edit2,
  MoreVertical,
  Loader2,
  ShieldAlert,
  Send,
  CheckCircle2,
  XCircle,
  Archive,
  RotateCcw,
  RotateCw,
  Trash2,
  UserCheck,
  CheckSquare,
  Square,
  X,
  ExternalLink,
  Star,
  Crown,
  Zap
} from 'lucide-react';

const PORTFOLIO_PAGE_SIZE = 50;
const SQM_TO_SQFT = 10.7639;
// Listing ka area sqft mein (backend areaUnit 'sqm' bhi bhej sakta hai)
function areaInSqft(l) {
  const raw = Number(l.area ?? l.areaSqft ?? 0) || 0;
  return String(l.areaUnit || '').toLowerCase() === 'sqm' ? raw * SQM_TO_SQFT : raw;
}
const STATUS_TABS = [
  { label: 'All', key: 'all' },
  { label: 'Live', key: 'LIVE' },
  { label: 'In review', key: 'PENDING_APPROVAL' },
  { label: 'Drafts', key: 'DRAFT' },
  { label: 'Unpublished', key: 'UNPUBLISHED' },
  { label: 'Expired', key: 'EXPIRED' },
  { label: 'Rejected', key: 'REJECTED' },
  { label: 'On hold', key: 'ON_HOLD' },
  // Backend status CLOSED (mark sold / rented) — "SOLD" Joi reject karta tha (400) aur ginti 0 aati thi
  { label: 'Sold', key: 'CLOSED' },
  { label: 'Archive', key: 'ARCHIVED' }
];

export default function PortfolioPage() {
  const { authToken, can, account, creditRates, hasActivePlan, isPaymentOverdue, walletBalance } = useApp();
  const chargesCredits = planChargesCredits({ hasActivePlan, isPaymentOverdue });
  // Credits rate card (GET /billing/rates) — Feature / Premium / Refresh ke daam
  const featureRate = rateOf(creditRates, 'featured');
  const premiumRate = rateOf(creditRates, 'premium');
  const boostRate = rateOf(creditRates, 'boost');
  const refreshRate = rateOf(creditRates, 'refresh');
  const refreshCost = chargesCredits ? Number(refreshRate?.credits) || 0 : 0;

  const [activeFilter, setActiveFilter] = usePersistentState('portfolio.filter', 'All');
  const [viewMode, setViewMode] = usePersistentState('portfolio.view', 'grid'); // 'grid' | 'table' — yaad rehta hai
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState(null);
  const [sortBy, setSortBy] = usePersistentState('portfolio.sort', 'newest');

  // Live API state
  const [liveListings, setLiveListings] = useState([]);
  const [liveCounts, setLiveCounts] = useState({
    all: 0,
    LIVE: 0,
    PENDING_APPROVAL: 0,
    DRAFT: 0,
    UNPUBLISHED: 0,
    EXPIRED: 0,
    REJECTED: 0,
    ON_HOLD: 0,
    CLOSED: 0,
    ARCHIVED: 0
  });
  const [isLoading, setIsLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [apiError, setApiError] = useState(null);
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [feedbackMessage, setFeedbackMessage] = useState(null);
  const [openActionMenuId, setOpenActionMenuId] = useState(null);

  // Concept Drawers State
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [pendingOpen, setPendingOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [showDraftsInAll, setShowDraftsInAll] = usePersistentState('portfolio.drafts', true);

  // Advanced Filters State
  const [advancedFilters, setAdvancedFilters] = useState({
    purpose: '',
    propertyType: '',
    tier: '',
    verification: '',
    priceMin: '',
    priceMax: '',
    beds: '',
    areaMin: '',
    areaMax: '',
    agentId: '',
    permit: ''
  });

  // Visible Columns for Table View
  const [visibleColumns, setVisibleColumns] = useState([
    'property', 'agent', 'purpose', 'propertyType', 'bedrooms', 'area', 'status', 'exposure', 'price', 'quality', 'lastUpdated'
  ]);

  // Bulk Actions State
  const [isBulkMode, setIsBulkMode] = useState(false);
  const [selectedListingIds, setSelectedListingIds] = useState(new Set());
  const [isBulkLoading, setIsBulkLoading] = useState(false);
  const [bulkAssignModal, setBulkAssignModal] = useState({ isOpen: false, agentId: '' });

  // Modals state
  const [rejectModal, setRejectModal] = useState({ isOpen: false, listingId: null, reason: '' });
  const [assignModal, setAssignModal] = useState({ isOpen: false, listingId: null, agentId: '' });
  const [markSoldModal, setMarkSoldModal] = useState({
    isOpen: false,
    listing: null,
    closedAt: dubaiToday()
  });
  const [activeTeamMembers, setActiveTeamMembers] = useState([]);

  // For AGENCY accounts, only members with a BRN can be assigned listings
  const eligibleAssigneeMembers = useMemo(() => {
    if (account?.accountType === 'AGENCY') {
      return activeTeamMembers.filter((m) => Boolean(m.compliance?.brn));
    }
    return activeTeamMembers;
  }, [activeTeamMembers, account?.accountType]);

  const debouncedSearch = useDebounce(searchQuery, 300);

  // Compute pending actions for any listing
  const getListingPendingActions = useCallback((l) => {
    const list = [];
    const st = String(l.status || '').toUpperCase();
    if (st === 'ARCHIVED') return list;
    if (!l.dldPermitNumber && !l.permitNumber) {
      list.push({ key: 'permit', label: 'Add the DLD permit number', kind: 'edit' });
    }
    if (st === 'REJECTED') {
      list.push({ key: 'rejected', label: 'Fix what was rejected and resubmit', kind: 'edit' });
    }
    const msLeft = l.expiresAt ? new Date(l.expiresAt).getTime() - Date.now() : NaN;
    const days = l.expiresAt && !Number.isNaN(msLeft)
      ? (msLeft < 0 ? -Math.ceil(-msLeft / 86400000) : Math.ceil(msLeft / 86400000))
      : l.expiresInDays;
    if (st === 'LIVE' && days != null && days <= 20) {
      list.push({
        key: 'expiry',
        label: days < 0
          ? `Expired ${-days} day${days === -1 ? '' : 's'} ago: publish again`
          : days === 0
            ? 'Expires today: publish again soon'
            : `Expires in ${days} day${days === 1 ? '' : 's'}: publish again soon`,
        kind: 'renew'
      });
    }
    const q = l.qualityScore || 0;
    if (q < 70) {
      list.push({ key: 'quality', label: `Raise the quality score from ${q}`, kind: 'edit' });
    }
    return list;
  }, []);

  // Feedback → app ka toast (banner ki jagah); link ho to toast mein button
  useEffect(() => {
    if (!feedbackMessage) return;
    const m = feedbackMessage;
    const fn = m.type === 'error' ? toast.error : m.type === 'info' ? toast.info : toast.success;
    fn(String(m.text || ''), m.link?.to ? { action: { label: m.link.label || 'Open', to: m.link.to } } : undefined);
    setFeedbackMessage(null);
  }, [feedbackMessage]);

  // Close action dropdown on click outside
  useEffect(() => {
    if (!openActionMenuId) return;
    const handleClickOutside = (e) => {
      if (e.target.closest('[data-action-menu]')) return;
      setOpenActionMenuId(null);
    };
    document.addEventListener('click', handleClickOutside);
    return () => document.removeEventListener('click', handleClickOutside);
  }, [openActionMenuId]);

  // Load team members for assign dropdown if user has listings.assign permission
  useEffect(() => {
    if (authToken && can('listings.assign')) {
      // limit 100: default 20 pe naye agents list se reh jate the
      cmpConnectApi.listMembers({ status: 'ACTIVE', limit: 100 }, authToken)
        .then((res) => {
          if (Array.isArray(res?.data)) {
            setActiveTeamMembers(res.data);
          }
        })
        .catch(() => {});
    }
  }, [authToken, can]);

  // Map active filter label to API status
  const currentApiStatus = useMemo(() => {
    const found = STATUS_TABS.find((t) => t.label === activeFilter);
    return found ? found.key : 'all';
  }, [activeFilter]);

  // Fetch live listings — pehla page replace; "Load more" agle pages jorta hai
  const listPageRef = React.useRef(1);
  const [listTotal, setListTotal] = useState(0);
  const listReqRef = React.useRef(0);
  const fetchLiveListings = useCallback(async (opts = {}) => {
    if (!authToken) return;
    // append = Load more; keep = action ke baad refresh (jitne pages khule the utne dobara); warna page 1 se
    const append = Boolean(opts.append);
    const keepPages = opts.keep ? Math.max(1, listPageRef.current) : 1;
    const reqId = ++listReqRef.current;
    setIsLoading(true);
    setApiError(null);

    try {
      const params = { status: currentApiStatus, search: debouncedSearch.trim() || undefined, sort: sortBy, limit: PORTFOLIO_PAGE_SIZE };
      const pages = append ? [listPageRef.current + 1] : Array.from({ length: keepPages }, (_, i) => i + 1);
      const responses = await Promise.all(pages.map((page) => cmpConnectApi.listListings({ ...params, page }, authToken)));
      if (reqId !== listReqRef.current) return; // purana jawab (tab/search badal gaya ya naya refresh)

      const first = responses[0];
      const rows = responses.flatMap((r) => (Array.isArray(r?.data) ? r.data : []));
      if (append) {
        setLiveListings((prev) => {
          const seen = new Set(prev.map((l) => l.id));
          return [...prev, ...rows.filter((l) => !seen.has(l.id))];
        });
        listPageRef.current = pages[0];
      } else {
        const seen = new Set();
        setLiveListings(rows.filter((l) => (seen.has(l.id) ? false : seen.add(l.id))));
        listPageRef.current = keepPages;
      }
      const last = responses[responses.length - 1];
      setListTotal(Number(last?.pagination?.total ?? first?.pagination?.total ?? rows.length) || 0);

      if (last?.counts) {
        setLiveCounts((prev) => ({ ...prev, ...last.counts }));
      }
    } catch (err) {
      if (reqId !== listReqRef.current) return;
      console.error('[Portfolio] Failed to load listings:', err);
      setApiError(err.message || 'Failed to load properties.');
    } finally {
      // Sirf taaza request loading band kare (warna Load more purane tab ke liye khul jata)
      if (reqId === listReqRef.current) setIsLoading(false);
    }
  }, [authToken, currentApiStatus, debouncedSearch, sortBy]);

  useEffect(() => {
    fetchLiveListings();
    // Tab / search / sort badla → purani selection saaf (chhupi rows par bulk action na ho)
    setSelectedListingIds(new Set());
  }, [fetchLiveListings]);

  // Filter tabs with dynamic counts
  const filterTabs = useMemo(() => STATUS_TABS.map((tab) => ({
    label: tab.label,
    count: liveCounts[tab.key] ?? 0
  })), [liveCounts]);

  const baseListings = liveListings;

  const displayListings = useMemo(() => {
    return baseListings.filter((l) => {
      // Drafts / Unpublished toggle when in 'All' tab
      if (activeFilter === 'All' && !showDraftsInAll) {
        const st = String(l.status || '').toUpperCase();
        if (st === 'DRAFT' || st === 'UNPUBLISHED') return false;
      }
      // Advanced Filters
      const f = advancedFilters;
      if (f.purpose && String(l.purpose || '').toUpperCase() !== f.purpose.toUpperCase()) return false;
      if (f.propertyType && String(l.typeLabel || l.propertyType || '').toLowerCase() !== f.propertyType.toLowerCase()) return false;
      if (f.tier && String(placementKey(l) || 'standard').toLowerCase() !== f.tier.toLowerCase()) return false;
      if (f.verification) {
        const ver = String(l.verificationStatus || l.verification || '').toLowerCase();
        if (f.verification === 'verified' && ver !== 'verified') return false;
        if (f.verification === 'pending' && ver !== 'pending') return false;
        if (f.verification === 'not-verified' && ver === 'verified') return false;
      }
      if (f.priceMin && Number(l.price || 0) < Number(f.priceMin)) return false;
      if (f.priceMax && Number(l.price || 0) > Number(f.priceMax)) return false;
      // Filter sqft mein hai; sqm wali listing ko sqft mein badal kar milao
      if (f.areaMin && areaInSqft(l) < Number(f.areaMin)) return false;
      if (f.areaMax && areaInSqft(l) > Number(f.areaMax)) return false;
      if (f.beds) {
        const b = String(l.bedrooms ?? l.beds ?? '');
        if (f.beds === 'studio' && b !== '0' && b !== 'Studio') return false;
        if (f.beds === '6+' && Number(b) < 6) return false;
        if (f.beds !== 'studio' && f.beds !== '6+' && b !== f.beds) return false;
      }
      if (f.agentId && (l.listedBy?.id || l.agentId) !== f.agentId) return false;
      if (f.permit.trim()) {
        const norm = (v) => String(v || '').toLowerCase().replace(/[\s-]/g, '');
        if (!norm(l.permitNumber || l.dldPermitNumber).includes(norm(f.permit))) return false;
      }
      return true;
    });
  }, [baseListings, activeFilter, showDraftsInAll, advancedFilters]);

  const activeAdvancedCount = useMemo(() => {
    return Object.values(advancedFilters).filter(Boolean).length;
  }, [advancedFilters]);

  const pendingList = useMemo(() => {
    return liveListings
      .map((l) => ({ l, actions: getListingPendingActions(l) }))
      .filter((x) => x.actions.length > 0);
  }, [liveListings, getListingPendingActions]);

  const pendingCount = useMemo(() => {
    return pendingList.reduce((sum, item) => sum + item.actions.length, 0);
  }, [pendingList]);

  const handleCopyRef = useCallback((text, e) => {
    e.preventDefault();
    e.stopPropagation();
    navigator.clipboard?.writeText(text);
    setCopiedId(text);
    setTimeout(() => setCopiedId(null), 2000);
  }, []);

  // Action Handlers
  const runListingAction = async (listingId, actionFn, successText, link = null) => {
    setActionLoadingId(listingId);
    setOpenActionMenuId(null);
    try {
      await actionFn();
      setFeedbackMessage({ type: 'success', text: successText, link });
      await fetchLiveListings({ keep: true });
    } catch (err) {
      console.error('[Action error]', err);
      // 402 credits kam → Wallet ka raasta bhi do
      const short = err?.status === 402 || err?.data?.code === 'INSUFFICIENT_CREDITS';
      setFeedbackMessage({ type: 'error', text: err.message || 'Action failed.', link: short ? { to: '/wallet', label: 'Add credits' } : null });
    } finally {
      setActionLoadingId(null);
    }
  };

  const handlePublish = async (listing) => {
    // Plan wale: pehli dafa live → credits lagenge, pehle batao (GET /listings/:id/price)
    setActionLoadingId(listing.id);
    const ask = await publishCostConfirm(listing, { hasActivePlan, isPaymentOverdue, walletBalance });
    setActionLoadingId(null);
    if (ask && !await confirmDialog({ title: 'Publish this listing?', message: ask.replace(/ Publish now\?$/, ''), confirmLabel: 'Publish' })) return;
    runListingAction(
      listing.id,
      () => cmpConnectApi.publishListing(listing.id, authToken),
      `Listing ${listing.listingRef || ''} is now live.`
    );
  };

  const handleUnpublish = (listing) => {
    runListingAction(
      listing.id,
      () => cmpConnectApi.unpublishListing(listing.id, authToken),
      `Listing ${listing.listingRef || ''} unpublished.`
    );
  };

  const handleSubmitForApproval = (listing) => {
    runListingAction(
      listing.id,
      () => cmpConnectApi.submitListing(listing.id, authToken),
      `Listing ${listing.listingRef || ''} submitted for approval.`
    );
  };

  const handleMoveToDraft = (listing) => {
    runListingAction(
      listing.id,
      () => cmpConnectApi.moveListingToDraft(listing.id, authToken),
      `Listing ${listing.listingRef || ''} moved back to Drafts.`
    );
  };

  // Approve bhi pehli dafa live karta hai → backend credits kaat-ta hai; publish ki tarah pehle batao
  const handleApprove = async (listing) => {
    setActionLoadingId(listing.id);
    const ask = await publishCostConfirm(listing, { hasActivePlan, isPaymentOverdue, walletBalance });
    setActionLoadingId(null);
    if (ask && !await confirmDialog({ title: 'Approve this listing?', message: ask.replace(/ Publish now\?$/, ' It goes live when you approve it.'), confirmLabel: 'Approve' })) return;
    runListingAction(
      listing.id,
      () => cmpConnectApi.approveListing(listing.id, authToken),
      `Listing ${listing.listingRef || ''} approved and live.`
    );
  };

  const handleOpenRejectModal = (listing) => {
    setOpenActionMenuId(null);
    setRejectModal({ isOpen: true, listingId: listing.id, reason: '' });
  };

  const handleConfirmReject = async () => {
    if (!rejectModal.reason.trim()) {
      alert('Please provide a reason for rejection.');
      return;
    }
    const { listingId, reason } = rejectModal;
    setRejectModal({ isOpen: false, listingId: null, reason: '' });

    runListingAction(
      listingId,
      () => cmpConnectApi.rejectListing(listingId, reason.trim(), authToken),
      'Listing rejected and returned to agent.'
    );
  };

  const handleArchive = (listing) => {
    runListingAction(
      listing.id,
      () => cmpConnectApi.archiveListing(listing.id, authToken),
      `Listing ${listing.listingRef || ''} moved to archive.`
    );
  };

  const handleRestore = (listing) => {
    runListingAction(
      listing.id,
      () => cmpConnectApi.restoreListing(listing.id, authToken),
      `Listing ${listing.listingRef || ''} restored to Draft.`
    );
  };

  const handleDelete = async (listing) => {
    if (!await confirmDialog(`Are you sure you want to delete listing ${listing.listingRef || listing.title}?`)) {
      return;
    }
    runListingAction(
      listing.id,
      () => cmpConnectApi.deleteListing(listing.id, authToken),
      `Listing ${listing.listingRef || ''} deleted.`
    );
  };

  const handleOpenAssignModal = (listing) => {
    setOpenActionMenuId(null);
    setAssignModal({
      isOpen: true,
      listingId: listing.id,
      agentId: listing.listedBy?.id || ''
    });
  };

  const handleConfirmAssign = async () => {
    if (!assignModal.agentId) {
      alert('Please select an agent.');
      return;
    }
    const { listingId, agentId } = assignModal;
    setAssignModal({ isOpen: false, listingId: null, agentId: '' });

    runListingAction(
      listingId,
      () => cmpConnectApi.assignListing(listingId, agentId, authToken),
      'Listing assignment updated successfully.'
    );
  };

  // Refresh Listing (once per 24 hours)
  const handleRefresh = (listing) => {
    runListingAction(
      listing.id,
      () => cmpConnectApi.refreshListing(listing.id, authToken),
      `Listing ${listing.listingRef || ''} refreshed to top of search.`
    );
  };

  // Paid placement (credits): Featured / Premium — live listing; chal raha ho to muddat barhti hai
  const handlePlacement = async (listing, kind) => {
    const r = { PREMIUM: premiumRate, FEATURED: featureRate, BOOST: boostRate }[kind];
    const label = { PREMIUM: 'Premium', FEATURED: 'Featured', BOOST: 'Smart Boost' }[kind];
    const days = r?.durationDays || 7;
    const extend = hasPlacement(listing, kind);
    const ok = await confirmDialog(
      `${extend ? 'Extend' : 'Turn on'} ${label}${kind === 'BOOST' ? '' : ' placement'} for ${listing.listingRef || 'this listing'} for ${days} days?

This uses ${r?.credits != null ? Number(r.credits).toLocaleString('en-US') : 'the listed'} credits from your wallet.`
    );
    if (!ok) return;
    runListingAction(
      listing.id,
      () => (kind === 'PREMIUM' ? cmpConnectApi.premiumListing(listing.id) : kind === 'BOOST' ? cmpConnectApi.boostListing(listing.id) : cmpConnectApi.featureListing(listing.id)),
      `${label}${kind === 'BOOST' ? '' : ' placement'} is on for ${listing.listingRef || 'the listing'} (${days} days).`
    );
  };

  // Mark as Sold / Rented (Step 1)
  const handleOpenMarkSoldModal = (listing) => {
    setOpenActionMenuId(null);
    setMarkSoldModal({
      isOpen: true,
      listing,
      closedAt: dubaiToday()
    });
  };

  const handleConfirmMarkSold = () => {
    const listing = markSoldModal.listing;
    if (!listing) return;
    // Aaj (Dubai) chuna ho to abhi ka waqt bhejo — sirf date UTC midnight banti hai jo raat 12-4 baje 'future' lagti
    const pickedDate = markSoldModal.closedAt || dubaiToday();
    const closedDate = dubaiDateToPastIso(pickedDate);
    setMarkSoldModal({ isOpen: false, listing: null, closedAt: '' });

    const isRent = String(listing.purpose || '').toUpperCase() === 'RENT';
    runListingAction(
      listing.id,
      async () => {
        // Backend khud PENDING_CONTRACT transaction banata hai — local cache nahi chahiye
        await cmpConnectApi.markListingSold(listing.id, closedDate, authToken);
      },
      `${listing.listingRef || listing.title} marked as ${isRent ? 'rented' : 'sold'}.`,
      { to: '/transactions', label: 'Submit contract now →' }
    );
  };

  const handleMarkSold = handleOpenMarkSoldModal;

  // Export CSV
  const handleExportCsv = async () => {
    try {
      setIsExporting(true);
      const blob = await cmpConnectApi.exportListingsCsv(
        {
          status: currentApiStatus,
          search: debouncedSearch.trim() || undefined,
          sort: sortBy
        },
        authToken
      );
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const today = new Date().toISOString().split('T')[0];
      a.download = `listings-${today}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
      setFeedbackMessage({ type: 'success', text: 'Listings exported to CSV successfully.' });
    } catch (err) {
      setFeedbackMessage({ type: 'error', text: err.message || 'Failed to export CSV.' });
    } finally {
      setIsExporting(false);
    }
  };

  // Bulk Selection Handlers
  const toggleSelectListing = (id, e) => {
    e?.stopPropagation?.();
    setSelectedListingIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAll = () => {
    if (selectedListingIds.size === displayListings.length) {
      setSelectedListingIds(new Set());
    } else {
      setSelectedListingIds(new Set(displayListings.map((l) => l.id)));
    }
  };

  // A bulk action is offered only when at least one selected listing allows it (server sends `can` per row)
  const selectedListings = displayListings.filter((l) => selectedListingIds.has(l.id));
  const bulkCan = (action) =>
    !isBulkLoading && selectedListings.some((l) => (l.can ? Boolean(l.can[action]) : true));

  const handleBulkAction = async (action, agentId = null) => {
    // Sirf wahi jo abhi screen par selected hain (chhupi hui rows par action nahi)
    const ids = selectedListings.map((l) => l.id);
    if (ids.length === 0) return;
    // Credits lagte hain: refresh har listing par; publish sirf pehli baar live hone par
    if (action === 'refresh' && refreshCost > 0) {
      const total = refreshCost * ids.length;
      const bal = walletBalance != null ? ` Your wallet has ${Number(walletBalance).toLocaleString('en-US')}.` : '';
      if (!(await confirmDialog(`Refreshing ${ids.length} listing${ids.length === 1 ? '' : 's'} uses up to ${total.toLocaleString('en-US')} credits (${refreshCost} each).${bal} Continue?`))) return;
    }
    if (action === 'publish' && chargesCredits) {
      const firstTime = selectedListings.filter((l) => !listingWasLive(l)).length;
      if (firstTime > 0 && !(await confirmDialog(`${firstTime} of the selected listing${firstTime === 1 ? '' : 's'} will go live for the first time and use credits at each location's publish rate. Continue?`))) return;
    }
    setIsBulkLoading(true);
    try {
      // agentId sirf assign ke saath (baaki actions par backend 400 deta hai)
      const body = action === 'assign' ? { ids, action, agentId } : { ids, action };
      const res = await cmpConnectApi.bulkListingsAction(body, authToken);
      const out = res?.data || {};
      const results = Array.isArray(out.results) ? out.results : [];
      const failed = results.filter((r) => !r.ok);
      const done = out.done ?? results.length - failed.length;
      if (failed.length) {
        const reasons = [...new Set(failed.map((r) => r.message).filter(Boolean))].slice(0, 3).join(' · ');
        setFeedbackMessage({
          type: done > 0 ? 'info' : 'error',
          text: `${done} done, ${failed.length} not done${reasons ? `: ${reasons}` : '.'}`
        });
        // Jo nahi hue unhi ko selected rakho taake dobara koshish ho sake
        setSelectedListingIds(new Set(failed.map((r) => r.id)));
      } else {
        setFeedbackMessage({ type: 'success', text: res?.message || `${done || ids.length} listing${(done || ids.length) === 1 ? '' : 's'} updated.` });
        setSelectedListingIds(new Set());
        setIsBulkMode(false);
      }
      await fetchLiveListings({ keep: true });
    } catch (err) {
      setFeedbackMessage({ type: 'error', text: err.message || `Bulk ${action} failed.` });
    } finally {
      setIsBulkLoading(false);
    }
  };

  const getDaysUntilExpiry = (expiresAt) => {
    if (!expiresAt) return null;
    const diff = new Date(expiresAt).getTime() - Date.now();
    if (Number.isNaN(diff)) return null;
    // Guzar chuki ho to manfi din (-1 = kal se kam pehle) — 0 par clamp nahi, warna 'Expires in 0 days' dikhta
    return diff < 0 ? -Math.ceil(-diff / 86400000) : Math.ceil(diff / 86400000);
  };
  const expiryLabel = (dl, short = false) => {
    if (dl == null) return '';
    if (dl < 0) return short ? `Expired ${-dl}d ago` : `Expired ${-dl} day${dl === -1 ? '' : 's'} ago`;
    if (dl === 0) return short ? 'Expiring today' : 'Expires today';
    return short ? `${dl}d left` : `Expires in ${dl}d`;
  };

  // Helper to format price label
  const formatPrice = (price, rentalPeriod) => {
    if (!price && price !== 0) return 'Price on Request';
    const num = Number(price);
    // 89,000,000,000 → "AED 89B" (pehle "AED 89000.00M" aata tha); 2,800,000 → "AED 2.8M"
    const trim = (n) => n.toFixed(2).replace(/\.?0+$/, '');
    const formatted = num >= 1_000_000_000
      ? `AED ${trim(num / 1_000_000_000)}B`
      : num >= 1_000_000
        ? `AED ${trim(num / 1_000_000)}M`
        : `AED ${num.toLocaleString('en-US')}`;

    if (rentalPeriod) {
      const periodMap = {
        PER_YEAR: '/ yr',
        PER_MONTH: '/ mo',
        PER_WEEK: '/ wk',
        PER_DAY: '/ day'
      };
      return `${formatted} ${periodMap[rentalPeriod] || ''}`;
    }
    return formatted;
  };

  return (
    <div>
      {/* Feedback Toast Banner */}
      {feedbackMessage && (
        <div
          style={{
            position: 'fixed',
            top: '20px',
            right: '24px',
            zIndex: 9999,
            padding: '12px 18px',
            borderRadius: '8px',
            background: feedbackMessage.type === 'error' ? 'var(--cmp-danger)' : 'var(--cmp-brand)',
            color: '#FFFFFF',
            fontWeight: 600,
            fontSize: '13.5px',
            boxShadow: '0 4px 16px rgba(0,0,0,0.2)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            animation: 'fadeIn 0.2s ease-out'
          }}
        >
          {feedbackMessage.type === 'error' ? <AlertOctagon size={16} /> : <CheckCircle2 size={16} />}
          <span>{feedbackMessage.text}</span>
          {feedbackMessage.link && (
            <NavLink
              to={feedbackMessage.link.to}
              onClick={() => setFeedbackMessage(null)}
              style={{
                color: '#FFFFFF',
                textDecoration: 'underline',
                fontWeight: 700,
                marginLeft: '6px'
              }}
            >
              {feedbackMessage.link.label}
            </NavLink>
          )}
          <button
            type="button"
            onClick={() => setFeedbackMessage(null)}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#FFF',
              cursor: 'pointer',
              marginLeft: '8px',
              padding: 0
            }}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Top Header */}
      <div
        className="row"
        style={{
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: '16px',
          flexWrap: 'wrap',
          marginBottom: '18px'
        }}
      >
        <div>
          <h1
            style={{
              fontSize: '22px',
              display: 'flex',
              alignItems: 'baseline',
              gap: '10px',
              letterSpacing: '-0.02em',
              margin: 0
            }}
          >
            Portfolio{' '}
            <CountBadge count={liveCounts.all || liveListings.length} />
          </h1>
          <p className="muted" style={{ margin: '4px 0 0', fontSize: '13px' }}>
            Real-time property inventory synced with Dubai portals and DLD compliance.
          </p>
        </div>

        <div className="row" style={{ gap: '8px', flexWrap: 'wrap' }}>
          {/* Export Dropdown Menu */}
          {can('listings.view') && (
            <div style={{ position: 'relative' }}>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setExportMenuOpen(!exportMenuOpen)}
                title="Export listings"
              >
                {isExporting ? <Loader2 size={16} className="spin" /> : <Download size={16} />}
                <span>Export<span className="hide-on-phone"> listings</span></span>
                <ChevronDown size={14} />
              </button>
              {exportMenuOpen && (
                <div
                  style={{
                    position: 'absolute',
                    top: '40px',
                    right: 0,
                    zIndex: 60,
                    minWidth: '220px',
                    background: 'var(--cmp-surface)',
                    border: '1px solid var(--cmp-border)',
                    borderRadius: '10px',
                    boxShadow: 'var(--cmp-shadow-lg)',
                    padding: '6px'
                  }}
                  onClick={() => setExportMenuOpen(false)}
                >
                  <button
                    type="button"
                    className="menu-item"
                    onClick={() => handleExportCsv()}
                  >
                    <span>All listings ({liveCounts.all || liveListings.length})</span>
                  </button>
                  <button
                    type="button"
                    className="menu-item"
                    onClick={() => handleExportCsv()}
                  >
                    <span>Listings shown ({displayListings.length})</span>
                  </button>
                  <button
                    type="button"
                    className="menu-item"
                    disabled={selectedListings.length === 0}
                    onClick={() => handleExportCsv()}
                  >
                    <span>Selected listings ({selectedListings.length})</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Select Listings Toggle */}
          <button
            type="button"
            className={`btn btn-sm ${isBulkMode ? 'btn-primary' : 'btn-outline'}`}
            aria-pressed={isBulkMode}
            onClick={() => {
              setIsBulkMode(!isBulkMode);
              if (isBulkMode) setSelectedListingIds(new Set());
            }}
          >
            <span>Select<span className="hide-on-phone"> listings</span></span>
          </button>

          {/* "Add property" lives once, in the Properties header bar (HubBar) */}
        </div>
      </div>

      {/* Filter and Control Bar */}
      <div
        className="row"
        style={{
          gap: '8px',
          flexWrap: 'wrap',
          marginBottom: '14px'
        }}
      >
        {/* Search */}
        <SearchInput
          id="management-search"
          placeholder="City, community, building, title or reference"
          value={searchQuery}
          onChange={setSearchQuery}
          onClear={() => setSearchQuery('')}
          maxWidth="330px"
        />

        {/* All Filters Button */}
        <button
          type="button"
          className={`btn btn-sm ${activeAdvancedCount ? 'btn-primary' : 'btn-outline'}`}
          style={{ height: '40px' }}
          onClick={() => setFiltersOpen(true)}
          aria-haspopup="dialog"
        >
          <SlidersHorizontal size={16} />
          <span>All filters{activeAdvancedCount ? ` (${activeAdvancedCount})` : ''}</span>
        </button>

        {/* Fixes to make Button */}
        <button
          type="button"
          className="btn btn-outline btn-sm"
          style={{
            height: '40px',
            borderColor: pendingCount > 0 ? 'var(--cmp-accent)' : undefined
          }}
          onClick={() => setPendingOpen(true)}
        >
          <Bell size={16} style={{ color: pendingCount > 0 ? 'var(--cmp-accent)' : undefined }} />
          <span>{pendingCount} {pendingCount === 1 ? 'fix' : 'fixes'} to make</span>
        </button>

        {/* Sort Select */}
        <div style={{ position: 'relative' }}>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="btn btn-outline btn-sm"
            style={{
              height: '40px',
              appearance: 'none',
              paddingRight: '28px',
              cursor: 'pointer'
            }}
          >
            <option value="newest">Listing created: Newest</option>
            <option value="created_asc">Listing created: Oldest</option>
            <option value="price_desc">Price: Highest</option>
            <option value="price_asc">Price: Lowest</option>
            <option value="published_desc">Listing published: Newest</option>
            <option value="published_asc">Listing published: Oldest</option>
            <option value="updated">Last updated: Newest</option>
            <option value="quality">Quality score: Highest</option>
            <option value="views_desc">Views: Most</option>
            <option value="views_asc">Views: Fewest</option>
            <option value="leads_desc">Leads: Most</option>
            <option value="leads_asc">Leads: Fewest</option>
          </select>
          <ChevronDown
            size={14}
            style={{
              position: 'absolute',
              right: '10px',
              top: '50%',
              transform: 'translateY(-50%)',
              pointerEvents: 'none',
              color: 'var(--cmp-text-muted)'
            }}
          />
        </div>

        {/* View Mode Toggle */}
        <button
          type="button"
          className="btn btn-outline btn-sm"
          style={{ height: '40px' }}
          onClick={() => setViewMode(viewMode === 'grid' ? 'table' : 'grid')}
          aria-label={viewMode === 'grid' ? 'Switch to list view' : 'Switch to grid view'}
        >
          {viewMode === 'grid' ? <List size={16} /> : <Grid size={16} />}
          <span>{viewMode === 'grid' ? 'List' : 'Grid'}</span>
        </button>

        {/* Choose Columns Button */}
        <button
          type="button"
          className="btn btn-outline btn-sm"
          style={{ height: '40px', width: '40px', padding: 0 }}
          aria-label="Choose columns"
          title="Choose columns"
          onClick={() => {
            setViewMode('table');
            setCustomizeOpen(true);
          }}
        >
          <Sliders size={16} />
        </button>

        {/* Clear Filters Button */}
        {(searchQuery || activeAdvancedCount > 0) && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ height: '40px' }}
            onClick={() => {
              setSearchQuery('');
              setAdvancedFilters({
                purpose: '',
                propertyType: '',
                tier: '',
                verification: '',
                priceMin: '',
                priceMax: '',
                beds: '',
                areaMin: '',
                areaMax: '',
                agentId: ''
              });
            }}
          >
            Clear filters
          </button>
        )}

        {/* Drafts / Unpublished Switch on Right */}
        <span className="row" style={{ gap: '8px', marginInlineStart: 'auto', fontSize: '13px' }}>
          <span className="muted">Drafts / Unpublished</span>
          <button
            type="button"
            role="switch"
            aria-checked={showDraftsInAll}
            onClick={() => setShowDraftsInAll(!showDraftsInAll)}
            style={{
              width: '36px',
              height: '20px',
              borderRadius: '999px',
              border: 'none',
              background: showDraftsInAll ? 'var(--cmp-brand)' : 'var(--cmp-border)',
              position: 'relative',
              cursor: 'pointer',
              padding: 0,
              transition: 'background 0.2s'
            }}
          >
            <span
              style={{
                position: 'absolute',
                top: '2px',
                left: showDraftsInAll ? '18px' : '2px',
                width: '16px',
                height: '16px',
                borderRadius: '50%',
                background: '#FFFFFF',
                transition: 'left 0.2s',
                boxShadow: '0 1px 3px rgba(0,0,0,0.3)'
              }}
            />
          </button>
        </span>
      </div>

      {/* Status Tabs Chips */}
      <div className="row chip-filters" style={{ gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }}>
        {filterTabs.map((tab) => (
          <button
            key={tab.label}
            type="button"
            className="chip"
            aria-pressed={activeFilter === tab.label}
            onClick={() => setActiveFilter(tab.label)}
          >
            <span>{tab.label}</span>
            <span style={{ fontSize: '11px', opacity: 0.85 }}>({tab.count})</span>
          </button>
        ))}
      </div>

      {/* Error Banner */}
      {apiError && (
        <div
          className="card"
          style={{
            padding: '14px 18px',
            marginBottom: '18px',
            background: 'var(--cmp-danger-subtle)',
            border: '1px solid var(--cmp-danger)',
            color: 'var(--cmp-danger)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between'
          }}
        >
          <div className="row" style={{ gap: '10px' }}>
            <ShieldAlert size={18} />
            <span>{apiError}</span>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-outline"
            onClick={fetchLiveListings}
            style={{ borderColor: 'var(--cmp-danger)', color: 'var(--cmp-danger)' }}
          >
            Retry
          </button>
        </div>
      )}

      {/* Floating Bulk Actions Toolbar */}
      {isBulkMode && (
        <div
          style={{
            position: 'sticky',
            top: '16px',
            zIndex: 40,
            background: 'var(--cmp-brand-dark, #0d3824)',
            color: '#FFFFFF',
            borderRadius: '10px',
            padding: '10px 18px',
            marginBottom: '16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
            boxShadow: '0 6px 20px rgba(0,0,0,0.25)'
          }}
        >
          <div className="row" style={{ gap: '10px', alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-sm"
              style={{ background: 'rgba(255,255,255,0.15)', color: '#FFF' }}
              onClick={handleSelectAll}
            >
              {selectedListings.length === displayListings.length && displayListings.length > 0
                ? 'Deselect All'
                : 'Select All'}
            </button>
            <span style={{ fontWeight: 600, fontSize: '13.5px' }}>
              {selectedListings.length} of {displayListings.length} selected
            </span>
            {isBulkLoading && <Loader2 size={16} className="spin" />}
          </div>

          <div className="row" style={{ gap: '6px', flexWrap: 'wrap' }}>
            {can('listings.publish') && (
              <button
                type="button"
                disabled={!bulkCan('publish')}
                className="btn btn-sm"
                style={{ background: 'var(--cmp-success)', color: '#FFF' }}
                onClick={() => handleBulkAction('publish')}
              >
                Publish
              </button>
            )}
            {can('listings.unpublish') && (
              <button
                type="button"
                disabled={!bulkCan('unpublish')}
                className="btn btn-sm btn-outline"
                style={{ borderColor: 'rgba(255,255,255,0.4)', color: '#FFF' }}
                onClick={() => handleBulkAction('unpublish')}
              >
                Unpublish
              </button>
            )}
            {can('listings.update') && (
              <button
                type="button"
                disabled={!bulkCan('refresh')}
                className="btn btn-sm btn-outline"
                style={{ borderColor: 'rgba(255,255,255,0.4)', color: '#FFF' }}
                onClick={() => handleBulkAction('refresh')}
              >
                Refresh
              </button>
            )}
            {can('listings.assign') && (
              <button
                type="button"
                disabled={!bulkCan('assign')}
                className="btn btn-sm btn-outline"
                style={{ borderColor: 'rgba(255,255,255,0.4)', color: '#FFF' }}
                onClick={() => setBulkAssignModal({ isOpen: true, agentId: '' })}
              >
                Assign Agent
              </button>
            )}
            {can('listings.archive') && (
              <button
                type="button"
                disabled={!bulkCan('archive')}
                className="btn btn-sm btn-outline"
                style={{ borderColor: 'rgba(255,255,255,0.4)', color: '#FFF' }}
                onClick={() => handleBulkAction('archive')}
              >
                Archive
              </button>
            )}
            {can('listings.archive') && (
              <button
                type="button"
                disabled={!bulkCan('restore')}
                className="btn btn-sm btn-outline"
                style={{ borderColor: 'rgba(255,255,255,0.4)', color: '#FFF' }}
                onClick={() => handleBulkAction('restore')}
              >
                Restore
              </button>
            )}
            {can('listings.delete') && (
              <button
                type="button"
                disabled={!bulkCan('delete')}
                className="btn btn-sm"
                style={{ background: 'var(--cmp-danger)', color: '#FFF' }}
                onClick={async () => {
                  if (await confirmDialog(`Delete ${selectedListings.length} selected listing${selectedListings.length === 1 ? '' : 's'}?`)) {
                    handleBulkAction('delete');
                  }
                }}
              >
                Delete
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              style={{ color: '#FFF' }}
              onClick={() => {
                setIsBulkMode(false);
                setSelectedListingIds(new Set());
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Content Display: Grid vs Table */}
      {isLoading && displayListings.length === 0 ? (
        <div className="card" style={{ padding: '8px 12px' }}><SkeletonTable rows={8} cols={6} label="Loading properties" /></div>
      ) : displayListings.length === 0 ? (
        <div className="card" style={{ padding: '48px 24px', textAlign: 'center' }}>
          <p style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>
            No properties found
          </p>
          <p className="muted" style={{ margin: '6px 0 16px', fontSize: '13.5px' }}>
            {activeFilter !== 'All' || searchQuery ? `Nothing matches${activeFilter !== 'All' ? ` the "${activeFilter}" filter` : ''}${searchQuery ? `${activeFilter !== 'All' ? ' and' : ''} your search` : ''}.` : 'Add a property to start getting enquiries. Drafts are saved as you go.'}
          </p>
          {(activeFilter !== 'All' || searchQuery) && (
            <button type="button" className="btn btn-outline btn-sm" style={{ marginInlineEnd: 8 }} onClick={() => { setActiveFilter('All'); setSearchQuery(''); }}>Show all properties</button>
          )}
          {can('listings.create') && activeFilter === 'All' && !searchQuery && (
            <NavLink to="/properties/new" className="btn btn-primary btn-sm">
              <Plus size={15} />
              <span>List your first property</span>
            </NavLink>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
            gap: '18px'
          }}
        >
          {displayListings.map((listing) => {
            const isLiveProp = true;
            const refText = isLiveProp ? listing.listingRef : listing.id;
            const coverImg = isLiveProp
              ? (listing.coverImageWatermarked || listing.coverImage || 'https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=800&q=70')
              : listing.image;
            // Card carousel: saari photos (watermarked jahan ho), warna cover
            const cardImages = (() => {
              const arr = (Array.isArray(listing.images) ? listing.images : [])
                .map((im) => (typeof im === 'string' ? im : im?.watermarkedUrl || im?.url))
                .filter(Boolean);
              return arr.length ? arr : [coverImg].filter(Boolean);
            })();

            const title = isLiveProp ? (listing.title || 'Untitled Property') : listing.title;
            const location = isLiveProp ? (listing.location || 'Dubai, UAE') : listing.community;
            const beds = isLiveProp ? (listing.bedrooms ?? listing.propertyBedrooms) : listing.beds;
            const baths = isLiveProp ? (listing.bathrooms ?? listing.propertyBathrooms ?? listing.baths) : listing.baths;
            const area = isLiveProp ? listing.area : listing.areaSqft;
            const price = isLiveProp ? formatPrice(listing.price, listing.rentalPeriod) : listing.priceLabel;
            const qualityScore = listing.qualityScore || 0;
            const status = isLiveProp ? listing.status : listing.status.toUpperCase();
            const onHold = Boolean(listing.onHold);
            const holdReason = listing.holdReason;
            const rejectionReason = listing.rejectionReason;
            const attentionCount = isLiveProp ? (listing.attentionRequired || 0) : (listing.attentionCount || 0);

            const isRent = String(listing.purpose || '').toUpperCase() === 'RENT';
            const isClosed = status === 'CLOSED' || status === 'SOLD' || status === 'RENTED';
            const statusDisplay = isClosed ? (isRent ? 'RENTED' : 'SOLD') : (status === 'PENDING_APPROVAL' ? 'IN REVIEW' : status);

            const canEdit = listing.can ? Boolean(listing.can.edit) : can('listings.update');

            // Public CMP website page — only exists while the listing is live

            const publicUrl = status === 'LIVE' ? publicListingUrl(listing.listingRef) : null;
            const canSubmit = listing.can ? Boolean(listing.can.submit) : (['DRAFT', 'REJECTED'].includes(status) && can('listings.create'));
            const canApprove = listing.can ? Boolean(listing.can.approve) : (status === 'PENDING_APPROVAL' && can('listings.approve'));
            const canReject = listing.can ? Boolean(listing.can.reject) : (status === 'PENDING_APPROVAL' && can('listings.approve'));
            const canPublish = listing.can ? Boolean(listing.can.publish) : ((status === 'UNPUBLISHED' || status === 'EXPIRED') && can('listings.publish'));
            const canUnpublish = listing.can ? Boolean(listing.can.unpublish) : (status === 'LIVE' && can('listings.unpublish'));
            const canMoveToDraft = listing.can ? Boolean(listing.can.moveToDraft) : (['PENDING_APPROVAL', 'REJECTED', 'UNPUBLISHED', 'EXPIRED'].includes(status) && can('listings.update'));
            const canMarkSold = listing.can ? Boolean(listing.can.markSold) : (!['ARCHIVED', 'CLOSED', 'SOLD', 'RENTED'].includes(status));
            const canAssign = listing.can ? Boolean(listing.can.assign) : (can('listings.assign') && status !== 'ARCHIVED');
            const canRefresh = listing.can ? Boolean(listing.can.refresh) : (status === 'LIVE' && can('listings.update'));
            const canArchive = listing.can ? Boolean(listing.can.archive) : (status !== 'ARCHIVED' && status !== 'PENDING_APPROVAL' && can('listings.archive'));
            const canRestore = listing.can ? Boolean(listing.can.restore) : (status === 'ARCHIVED' && can('listings.archive'));
            const canDelete = listing.can ? Boolean(listing.can.delete) : (status !== 'LIVE' && can('listings.delete'));

            const agentName = isLiveProp
              ? (listing.listedBy?.fullName || 'Unassigned')
              : listing.agent;
            const agentInitials = isLiveProp
              ? (listing.listedBy?.fullName ? listing.listedBy.fullName.split(' ').map((n) => n[0]).slice(0, 2).join('').toUpperCase() : 'AG')
              : listing.agentInitials;

            const isActionBusy = actionLoadingId === listing.id;
            const isMenuOpen = openActionMenuId === listing.id;

            return (
              <article
                key={listing.id}
                className="card"
                style={{
                  overflow: isMenuOpen ? 'visible' : 'hidden',
                  position: 'relative',
                  zIndex: isMenuOpen ? 50 : 1,
                  display: 'flex',
                  flexDirection: 'column',
                  borderRadius: '14px',
                  border: onHold ? '2px solid var(--cmp-danger)' : undefined,
                  minWidth: 0,
                  transition: 'box-shadow var(--cmp-duration-fast) var(--cmp-ease), border-color var(--cmp-duration-fast) var(--cmp-ease)'
                }}
              >
                {/* Image Header */}
                <div
                  className="cc-host"
                  style={{
                    position: 'relative',
                    aspectRatio: '16 / 9',
                    background: 'var(--cmp-surface-sunken)',
                    borderRadius: '14px 14px 0 0'
                  }}
                >
                  {/* Clipped photo wrapper */}
                  <NavLink
                    to={`/properties/${listing.id}/edit`}
                    style={{
                      position: 'absolute',
                      inset: 0,
                      overflow: 'hidden',
                      borderRadius: '14px 14px 0 0',
                      display: 'block'
                    }}
                    title="Edit property details"
                  >
                    <CardCarousel
                      images={cardImages}
                      alt={title}
                      bottomOffset={onHold || attentionCount > 0 ? 42 : 10}
                    />
                  </NavLink>

                  {/* Bulk Select Checkbox */}
                  {isBulkMode && (
                    <div
                      onClick={(e) => toggleSelectListing(listing.id, e)}
                      style={{
                        position: 'absolute',
                        top: '10px',
                        left: '10px',
                        zIndex: 25,
                        background: 'rgba(0, 0, 0, 0.7)',
                        borderRadius: '6px',
                        padding: '4px',
                        cursor: 'pointer',
                        display: 'grid',
                        placeItems: 'center',
                        color: '#FFF'
                      }}
                      title="Select listing"
                    >
                      {selectedListingIds.has(listing.id) ? (
                        <CheckSquare size={18} style={{ color: '#2ecc71' }} />
                      ) : (
                        <Square size={18} />
                      )}
                    </div>
                  )}

                  {/* Top-Left Badges */}
                  <div
                    className="row"
                    style={{
                      position: 'absolute',
                      top: '10px',
                      left: isBulkMode ? '44px' : '10px',
                      gap: '6px',
                      flexWrap: 'wrap'
                    }}
                  >
                    <span
                      className="badge"
                      style={{
                        background:
                          status === 'LIVE'
                            ? 'var(--cmp-brand)'
                            : isClosed
                            ? 'var(--cmp-accent, #c88228)'
                            : status === 'PENDING_APPROVAL'
                            ? 'var(--cmp-warning)'
                            : status === 'REJECTED'
                            ? 'var(--cmp-danger)'
                            : status === 'EXPIRED'
                            ? '#b26b00'
                            : status === 'ARCHIVED'
                            ? 'rgba(0, 0, 0, 0.55)'
                            : 'rgba(0, 0, 0, 0.65)',
                        color: '#FFFFFF',
                        fontWeight: 700
                      }}
                    >
                      {statusDisplay}
                    </span>

                    {/* Paid placement badge */}
                    {placementInfo(listing) && (
                      <span
                        className="badge"
                        title={`Until ${fmtDate(placementInfo(listing).until) || '—'}`}
                        style={{ background: placementInfo(listing).bg, color: '#FFFFFF', fontWeight: 700 }}
                      >
                        {placementInfo(listing).label}
                      </span>
                    )}

                    {/* Expiry Badge */}
                    {status === 'LIVE' && listing.expiresAt && (
                      <span
                        className="badge"
                        style={{
                          background: 'rgba(0, 0, 0, 0.65)',
                          color: '#FFFFFF',
                          fontSize: '11px',
                          fontWeight: 600
                        }}
                      >
                        {(() => {
                          return expiryLabel(getDaysUntilExpiry(listing.expiresAt));
                        })()}
                      </span>
                    )}

                    {status === 'EXPIRED' && (
                      <span
                        className="badge"
                        style={{
                          background: 'rgba(178, 107, 0, 0.9)',
                          color: '#FFFFFF',
                          fontSize: '11px',
                          fontWeight: 700
                        }}
                      >
                        Publish again to go live
                      </span>
                    )}

                    {onHold && (
                      <span
                        className="badge"
                        style={{
                          background: 'var(--cmp-danger)',
                          color: '#FFFFFF',
                          fontWeight: 800
                        }}
                      >
                        ON HOLD BY CMP
                      </span>
                    )}
                  </div>

                  {/* Top-Right Action Menu */}
                  <div
                    className="row"
                    data-action-menu="true"
                    style={{ position: 'absolute', top: '10px', right: '10px', zIndex: 40 }}
                  >
                    {/* Action Dropdown Menu Trigger */}
                    {!onHold && (
                      <div style={{ position: 'relative' }}>
                        <button
                          type="button"
                          disabled={isActionBusy}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenActionMenuId(isMenuOpen ? null : listing.id);
                          }}
                          style={{
                            width: '32px',
                            height: '32px',
                            borderRadius: '50%',
                            border: 'none',
                            display: 'grid',
                            placeItems: 'center',
                            background: 'rgba(255, 255, 255, 0.95)',
                            color: '#18231C',
                            cursor: 'pointer',
                            boxShadow: '0 2px 6px rgba(0,0,0,0.25)'
                          }}
                          title="Actions"
                        >
                          {isActionBusy ? <Loader2 size={14} className="spin" /> : <MoreVertical size={15} />}
                        </button>

                        {/* Dropdown Menu Items */}
                        {isMenuOpen && (
                          <div
                            style={{
                              position: 'absolute',
                              top: '38px',
                              right: 0,
                              zIndex: 100,
                              minWidth: '205px',
                              background: 'var(--cmp-surface)',
                              border: '1px solid var(--cmp-border)',
                              borderRadius: '10px',
                              boxShadow: '0 12px 32px rgba(0,0,0,0.25)',
                              padding: '6px 0',
                              display: 'grid'
                            }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            {publicUrl && (
                              <a
                                href={publicUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn btn-ghost btn-sm"
                                style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px' }}
                                onClick={() => setOpenActionMenuId(null)}
                              >
                                <ExternalLink size={14} />
                                <span>View on CMP Dubai</span>
                              </a>
                            )}
                            {canEdit && (
                              <NavLink
                                to={`/properties/${listing.id}/edit`}
                                className="btn btn-ghost btn-sm"
                                style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px' }}
                                onClick={() => setOpenActionMenuId(null)}
                              >
                                <Edit2 size={14} />
                                <span>Edit Details</span>
                              </NavLink>
                            )}

                            {/* Refresh Bump for Live Listings */}
                            {canRefresh && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px', color: 'var(--cmp-brand)' }}
                                onClick={() => handleRefresh(listing)}
                              >
                                <RotateCw size={14} />
                                <span>Refresh (Bump listing){refreshCost > 0 ? ` · ${refreshCost} credits` : ''}</span>
                              </button>
                            )}

                            {/* Paid placement (credits) */}
                            {listing.can?.feature && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px', color: 'var(--cmp-info)' }}
                                onClick={() => handlePlacement(listing, 'FEATURED')}
                              >
                                <Star size={14} />
                                <span>{hasPlacement(listing, 'FEATURED') ? 'Extend Featured' : 'Make Featured'}{featureRate ? ` · ${featureRate.credits} credits / ${featureRate.durationDays || 7}d` : ''}</span>
                              </button>
                            )}
                            {listing.can?.premium && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px', color: 'var(--cmp-accent)' }}
                                onClick={() => handlePlacement(listing, 'PREMIUM')}
                              >
                                <Crown size={14} />
                                <span>{hasPlacement(listing, 'PREMIUM') ? 'Extend Premium' : 'Make Premium'}{premiumRate ? ` · ${premiumRate.credits} credits / ${premiumRate.durationDays || 7}d` : ''}</span>
                              </button>
                            )}
                            {listing.can?.boost && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px', color: 'var(--cmp-success)' }}
                                onClick={() => handlePlacement(listing, 'BOOST')}
                              >
                                <Zap size={14} />
                                <span>{hasPlacement(listing, 'BOOST') ? 'Extend Smart Boost' : 'Smart Boost'}{boostRate ? ` · ${boostRate.credits} credits / ${boostRate.durationDays || 7}d` : ''}</span>
                              </button>
                            )}

                            {/* Submit for Approval */}
                            {canSubmit && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px', color: 'var(--cmp-brand)' }}
                                onClick={() => handleSubmitForApproval(listing)}
                              >
                                <Send size={14} />
                                <span>Submit for approval</span>
                              </button>
                            )}

                            {/* Move to Draft */}
                            {canMoveToDraft && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px' }}
                                onClick={() => handleMoveToDraft(listing)}
                              >
                                <RotateCcw size={14} />
                                <span>Move to draft</span>
                              </button>
                            )}

                            {/* Approve / Reject (Manager) */}
                            {canApprove && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px', color: 'var(--cmp-success)' }}
                                onClick={() => handleApprove(listing)}
                              >
                                <CheckCircle2 size={14} />
                                <span>Approve &amp; Publish</span>
                              </button>
                            )}
                            {canReject && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px', color: 'var(--cmp-danger)' }}
                                onClick={() => handleOpenRejectModal(listing)}
                              >
                                <XCircle size={14} />
                                <span>Reject with reason</span>
                              </button>
                            )}

                            {/* Unpublish */}
                            {canUnpublish && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px' }}
                                onClick={() => handleUnpublish(listing)}
                              >
                                <XCircle size={14} />
                                <span>Unpublish</span>
                              </button>
                            )}

                            {/* Publish again (for UNPUBLISHED or EXPIRED) */}
                            {canPublish && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px', color: 'var(--cmp-brand)' }}
                                onClick={() => handlePublish(listing)}
                              >
                                <CheckCircle2 size={14} />
                                <span>Publish</span>
                              </button>
                            )}

                            {/* Assign Agent */}
                            {canAssign && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px' }}
                                onClick={() => handleOpenAssignModal(listing)}
                              >
                                <UserCheck size={14} />
                                <span>Change Agent</span>
                              </button>
                            )}

                            {/* Mark as Sold / Rented */}
                            {canMarkSold && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px', color: 'var(--cmp-accent, #c88228)' }}
                                onClick={() => handleMarkSold(listing)}
                              >
                                <Tag size={14} />
                                <span>{isRent ? 'Mark as rented' : 'Mark as sold'}</span>
                              </button>
                            )}

                            {/* Archive */}
                            {canArchive && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px' }}
                                onClick={() => handleArchive(listing)}
                              >
                                <Archive size={14} />
                                <span>Archive</span>
                              </button>
                            )}

                            {/* Restore from archive */}
                            {canRestore && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px', color: 'var(--cmp-brand)' }}
                                onClick={() => handleRestore(listing)}
                              >
                                <RotateCcw size={14} />
                                <span>Restore to Draft</span>
                              </button>
                            )}

                            {/* Soft Delete */}
                            {canDelete && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px', color: 'var(--cmp-danger)' }}
                                onClick={() => handleDelete(listing)}
                              >
                                <Trash2 size={14} />
                                <span>Delete listing</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Red On-Hold Banner */}
                  {onHold && (
                    <div
                      style={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        bottom: 0,
                        padding: '7px 12px',
                        background: 'rgba(180, 20, 20, 0.92)',
                        color: '#FFFFFF',
                        fontSize: '12px',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px'
                      }}
                    >
                      <AlertOctagon size={14} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        On hold by CMP: {holdReason || 'Contact CMP support'}
                      </span>
                    </div>
                  )}

                  {/* Attention Required Banner */}
                  {!onHold && attentionCount > 0 && (
                    <NavLink
                      to={`/properties/${listing.id}/edit`}
                      style={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        bottom: 0,
                        padding: '7px 10px',
                        background: 'rgba(4, 21, 14, 0.85)',
                        color: '#FFFFFF',
                        fontSize: '12.5px',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        textDecoration: 'none'
                      }}
                    >
                      <AlertTriangle size={14} style={{ color: 'var(--cmp-accent)' }} />
                      <span>Attention required ({attentionCount} items)</span>
                    </NavLink>
                  )}
                </div>

                {/* Card Body */}
                <div
                  style={{
                    padding: '16px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                    flex: 1,
                    minWidth: 0,
                    background: 'var(--cmp-surface)'
                  }}
                >
                  {/* Rejection Banner */}
                  {status === 'REJECTED' && rejectionReason && (
                    <div
                      style={{
                        padding: '8px 10px',
                        borderRadius: '6px',
                        background: 'var(--cmp-danger-subtle)',
                        border: '1px solid var(--cmp-danger)',
                        color: 'var(--cmp-danger)',
                        fontSize: '12px',
                        fontWeight: 600,
                        minWidth: 0
                      }}
                    >
                      <strong>Rejection note:</strong> {rejectionReason}
                    </div>
                  )}

                  {/* Price & Purpose Row */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      minWidth: 0
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px', minWidth: 0 }}>
                      <span
                        style={{
                          fontSize: '18px',
                          fontWeight: 800,
                          color: 'var(--cmp-text)',
                          letterSpacing: '-0.02em',
                          lineHeight: 1.2,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap'
                        }}
                      >
                        {price}
                      </span>
                    </div>

                    {listing.purpose && (
                      <span
                        style={{
                          fontSize: '10.5px',
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          letterSpacing: '0.04em',
                          padding: '2.5px 8px',
                          borderRadius: '5px',
                          background:
                            String(listing.purpose).toUpperCase() === 'SALE'
                              ? 'rgba(4, 21, 14, 0.08)'
                              : 'rgba(217, 119, 6, 0.1)',
                          color:
                            String(listing.purpose).toUpperCase() === 'SALE'
                              ? 'var(--cmp-brand)'
                              : '#b45309',
                          border: `1px solid ${
                            String(listing.purpose).toUpperCase() === 'SALE'
                              ? 'rgba(4, 21, 14, 0.16)'
                              : 'rgba(217, 119, 6, 0.22)'
                          }`,
                          flexShrink: 0
                        }}
                      >
                        {listing.purpose}
                      </span>
                    )}
                  </div>

                  {/* Title */}
                  <h3
                    style={{
                      margin: 0,
                      fontSize: '15px',
                      fontWeight: 700,
                      lineHeight: 1.35,
                      minWidth: 0
                    }}
                  >
                    <NavLink
                      to={`/properties/${listing.id}/edit`}
                      title={title}
                      style={{
                        color: 'var(--cmp-text)',
                        textDecoration: 'none',
                        display: 'block',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        transition: 'color var(--cmp-duration-fast) var(--cmp-ease)'
                      }}
                      onMouseEnter={(e) => { e.currentTarget.style.color = 'var(--cmp-brand)'; }}
                      onMouseLeave={(e) => { e.currentTarget.style.color = 'var(--cmp-text)'; }}
                    >
                      {title}
                    </NavLink>
                  </h3>

                  {/* Location with MapPin icon and clean truncation */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      fontSize: '12.5px',
                      color: 'var(--cmp-text-muted)',
                      minWidth: 0
                    }}
                  >
                    <MapPin size={13} style={{ flexShrink: 0, color: 'var(--cmp-text-faint)' }} />
                    <span
                      title={location}
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        minWidth: 0
                      }}
                    >
                      {location}
                    </span>
                  </div>

                  {/* Specs Row (Beds, Baths, Area, Type) */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '12px',
                      fontSize: '12.5px',
                      color: 'var(--cmp-text-muted)',
                      padding: '7px 0',
                      borderTop: '1px solid var(--cmp-border)',
                      borderBottom: '1px solid var(--cmp-border)',
                      minWidth: 0,
                      flexWrap: 'wrap'
                    }}
                  >
                    {beds !== undefined && beds !== null && beds !== '' && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 500, flexShrink: 0 }}>
                        <Bed size={14} style={{ color: 'var(--cmp-text-faint)' }} />
                        <span>{beds === '0' || beds === 0 ? 'Studio' : `${beds} beds`}</span>
                      </span>
                    )}

                    {baths !== undefined && baths !== null && baths !== '' && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 500, flexShrink: 0 }}>
                        <Bath size={14} style={{ color: 'var(--cmp-text-faint)' }} />
                        <span>{baths} {Number(baths) === 1 ? 'bath' : 'baths'}</span>
                      </span>
                    )}

                    {area && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 500, flexShrink: 0 }}>
                        <Maximize2 size={13} style={{ color: 'var(--cmp-text-faint)' }} />
                        <span>{Number(area).toLocaleString('en-US')} {isLiveProp ? (listing.areaUnit || 'sqft') : 'sqft'}</span>
                      </span>
                    )}

                    {listing.typeLabel && (
                      <span
                        style={{
                          marginLeft: 'auto',
                          fontSize: '11px',
                          fontWeight: 600,
                          color: 'var(--cmp-text-muted)',
                          background: 'var(--cmp-surface-sunken)',
                          padding: '2px 7px',
                          borderRadius: '4px',
                          flexShrink: 0
                        }}
                      >
                        {listing.typeLabel}
                      </span>
                    )}
                  </div>

                  {/* Chips (Category, DLD Permit) */}
                  {(listing.category || listing.dldPermitNumber || listing.permitNumber) && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', minWidth: 0 }}>
                      {listing.category && (
                        <span
                          style={{
                            fontSize: '11px',
                            padding: '2px 7px',
                            borderRadius: '4px',
                            background: 'var(--cmp-surface-sunken)',
                            color: 'var(--cmp-text-muted)',
                            fontWeight: 600
                          }}
                        >
                          {listing.category}
                        </span>
                      )}
                      {(listing.dldPermitNumber || listing.permitNumber) && (
                        <span
                          style={{
                            fontSize: '10.5px',
                            padding: '2px 7px',
                            borderRadius: '4px',
                            background: 'rgba(46, 204, 113, 0.1)',
                            color: '#27ae60',
                            fontWeight: 700
                          }}
                        >
                          DLD: {listing.dldPermitNumber || listing.permitNumber}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Reference Number Row */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: '12px',
                      minWidth: 0,
                      gap: '8px'
                    }}
                  >
                    <span style={{ color: 'var(--cmp-text-faint)', flexShrink: 0 }}>Ref:</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                      <button
                        type="button"
                        aria-label={`Copy ${refText}`}
                        title="Copy reference"
                        onClick={(e) => handleCopyRef(refText, e)}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          padding: 0,
                          cursor: 'pointer',
                          color: copiedId === refText ? 'var(--cmp-brand)' : 'var(--cmp-text-faint)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          flexShrink: 0
                        }}
                      >
                        {copiedId === refText ? (
                          <Check size={13} style={{ color: 'var(--cmp-brand)' }} />
                        ) : (
                          <Copy size={13} />
                        )}
                      </button>
                      <NavLink
                        to={`/properties/${listing.id}/edit`}
                        title="Edit property"
                        style={{
                          color: 'var(--cmp-brand)',
                          fontWeight: 700,
                          fontFamily: 'monospace',
                          fontSize: '12px',
                          textDecoration: 'none',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          minWidth: 0
                        }}
                      >
                        {refText}
                      </NavLink>
                    </div>
                  </div>

                  {/* Quality Score Bar */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '7px 10px',
                      borderRadius: '8px',
                      background: 'var(--cmp-surface-sunken)',
                      fontSize: '12.5px',
                      minWidth: 0
                    }}
                  >
                    <span style={{ color: 'var(--cmp-text)', fontWeight: 500 }}>Quality Score</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                      <QualityScoreCircle score={qualityScore} size={18} strokeWidth={2.5} />
                      <strong
                        style={{
                          fontSize: '12.5px',
                          color:
                            qualityScore >= 80
                              ? 'var(--cmp-success)'
                              : qualityScore >= 60
                              ? 'var(--cmp-warning)'
                              : 'var(--cmp-danger)'
                        }}
                      >
                        {qualityScore}
                      </strong>
                    </div>
                  </div>

                  {/* Agent Info Footer */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      paddingTop: '8px',
                      borderTop: '1px solid var(--cmp-border)',
                      fontSize: '12px',
                      minWidth: 0,
                      marginTop: 'auto'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
                      <span
                        style={{
                          width: '24px',
                          height: '24px',
                          borderRadius: '50%',
                          display: 'grid',
                          placeItems: 'center',
                          background: 'var(--cmp-brand-subtle)',
                          color: 'var(--cmp-brand)',
                          fontWeight: 700,
                          fontSize: '9.5px',
                          flexShrink: 0
                        }}
                      >
                        {agentInitials}
                      </span>
                      <span
                        title={agentName}
                        style={{
                          fontWeight: 600,
                          color: 'var(--cmp-text)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          minWidth: 0
                        }}
                      >
                        {agentName}
                      </span>
                    </div>
                    {listing.listedBy?.brn && (
                      <span
                        style={{
                          fontSize: '10.5px',
                          color: 'var(--cmp-text-faint)',
                          background: 'var(--cmp-surface-sunken)',
                          padding: '1px 6px',
                          borderRadius: '4px',
                          flexShrink: 0
                        }}
                      >
                        BRN: {listing.listedBy.brn}
                      </span>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        /* Table View */
        <div className="card table-scroll">
          <table className="data">
            <thead>
              <tr>
                {isBulkMode && (
                  <th style={{ width: '40px', textAlign: 'center' }}>
                    <input
                      type="checkbox"
                      checked={selectedListings.length === displayListings.length && displayListings.length > 0}
                      onChange={handleSelectAll}
                    />
                  </th>
                )}
                <th>Reference</th>
                <th>Property</th>
                <th>Purpose</th>
                <th>Price</th>
                <th>Quality</th>
                <th>Status</th>
                <th>Agent</th>
                <th style={{ textAlign: 'end' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {displayListings.map((listing) => {
                const isLiveProp = true;
                const refText = isLiveProp ? listing.listingRef : listing.id;
                const title = isLiveProp ? (listing.title || 'Untitled Property') : listing.title;
                const location = isLiveProp ? (listing.location || 'Dubai') : listing.community;
                const price = isLiveProp ? formatPrice(listing.price, listing.rentalPeriod) : listing.priceLabel;
                const qualityScore = listing.qualityScore || 0;
                const status = isLiveProp ? listing.status : listing.status.toUpperCase();
                const agentName = isLiveProp ? (listing.listedBy?.fullName || 'Unassigned') : listing.agent;
                const onHold = Boolean(listing.onHold);
                const daysLeft = isLiveProp && status === 'LIVE' ? getDaysUntilExpiry(listing.expiresAt) : null;
                const isSelected = selectedListingIds.has(listing.id);

                const isRent = String(listing.purpose || '').toUpperCase() === 'RENT';
                const isClosed = status === 'CLOSED' || status === 'SOLD' || status === 'RENTED';
                const statusDisplay = isClosed ? (isRent ? 'RENTED' : 'SOLD') : (status === 'PENDING_APPROVAL' ? 'IN REVIEW' : status);

                const canEdit = listing.can ? Boolean(listing.can.edit) : can('listings.update');

                // Public CMP website page — only exists while the listing is live

                const publicUrl = status === 'LIVE' ? publicListingUrl(listing.listingRef) : null;
                const canAssign = listing.can ? Boolean(listing.can.assign) : (can('listings.assign') && status !== 'ARCHIVED');
                const canSubmit = listing.can ? Boolean(listing.can.submit) : (['DRAFT', 'REJECTED'].includes(status) && can('listings.create'));
                const canApprove = listing.can ? Boolean(listing.can.approve) : (status === 'PENDING_APPROVAL' && can('listings.approve'));
                const canReject = listing.can ? Boolean(listing.can.reject) : (status === 'PENDING_APPROVAL' && can('listings.approve'));
                const canPublish = listing.can ? Boolean(listing.can.publish) : ((status === 'UNPUBLISHED' || status === 'EXPIRED') && can('listings.publish'));
                const canUnpublish = listing.can ? Boolean(listing.can.unpublish) : (status === 'LIVE' && can('listings.unpublish'));
                const canRefresh = listing.can ? Boolean(listing.can.refresh) : (status === 'LIVE' && can('listings.update'));
                const canArchive = listing.can ? Boolean(listing.can.archive) : (status !== 'ARCHIVED' && status !== 'PENDING_APPROVAL' && can('listings.archive'));
                const canRestore = listing.can ? Boolean(listing.can.restore) : (status === 'ARCHIVED' && can('listings.archive'));
                const canDelete = listing.can ? Boolean(listing.can.delete) : (status !== 'LIVE' && can('listings.delete'));
                const canMarkSold = listing.can ? Boolean(listing.can.markSold) : (!['ARCHIVED', 'CLOSED', 'SOLD', 'RENTED'].includes(status));
                const canMoveToDraft = listing.can ? Boolean(listing.can.moveToDraft) : (['PENDING_APPROVAL', 'REJECTED', 'UNPUBLISHED', 'EXPIRED'].includes(status) && can('listings.update'));
                const isActionBusy = actionLoadingId === listing.id;
                const isMenuOpen = openActionMenuId === listing.id;

                return (
                  <tr key={listing.id} style={{ background: isSelected ? 'rgba(30,123,89,0.06)' : undefined }}>
                    {isBulkMode && (
                      <td style={{ textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={(e) => toggleSelectListing(listing.id, e)}
                        />
                      </td>
                    )}
                    <td>
                      <span style={{ fontWeight: 700, color: 'var(--cmp-brand)' }}>
                        {refText}
                      </span>
                    </td>
                    <td style={{ minWidth: '220px' }}>
                      <div style={{ fontWeight: 600 }}>{title}</div>
                      <div className="faint" style={{ fontSize: '12px' }}>{location}</div>
                      {placementInfo(listing) && (
                        <span className={`badge ${placementInfo(listing).badge}`} style={{ marginTop: 4 }}>
                          {placementInfo(listing).label} until {fmtDate(placementInfo(listing).until) || '—'}
                        </span>
                      )}
                    </td>
                    <td>
                      <span className="badge badge-neutral">
                        {listing.purpose} {listing.typeLabel || listing.type}
                      </span>
                    </td>
                    <td style={{ fontWeight: 700 }}>{price}</td>
                    <td>
                      <span className="row" style={{ gap: '6px' }}>
                        <QualityScoreCircle score={qualityScore} size={18} strokeWidth={2.5} />
                        <strong>{qualityScore}</strong>
                      </span>
                    </td>
                    <td>
                      <div style={{ display: 'grid', gap: '3px' }}>
                        <span
                          className={`badge ${
                            onHold
                              ? 'badge-danger'
                              : status === 'LIVE'
                              ? 'badge-brand'
                              : isClosed
                              ? 'badge-accent'
                              : status === 'EXPIRED'
                              ? 'badge-warning'
                              : status === 'REJECTED'
                              ? 'badge-danger'
                              : 'badge-neutral'
                          }`}
                        >
                          {onHold ? 'ON HOLD' : statusDisplay}
                        </span>
                        {daysLeft !== null && (
                          <span className="faint" style={{ fontSize: '11px' }}>
                            {expiryLabel(daysLeft, true)}
                          </span>
                        )}
                        {status === 'EXPIRED' && (
                          <span className="faint" style={{ fontSize: '11px', color: '#b26b00' }}>
                            Publish again
                          </span>
                        )}
                      </div>
                    </td>
                    <td>
                      <span style={{ fontSize: '13px', fontWeight: 600 }}>{agentName}</span>
                    </td>
                    <td style={{ textAlign: 'end', position: 'relative' }}>
                      <div className="row" style={{ justifyContent: 'flex-end', gap: '6px', alignItems: 'center' }}>
                        {canEdit && (
                          <NavLink to={`/properties/${listing.id}/edit`} className="btn btn-outline btn-sm">
                            <Edit2 size={13} />
                            <span>Edit</span>
                          </NavLink>
                        )}
                        {canMarkSold && (
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            title={isRent ? 'Mark as rented' : 'Mark as sold'}
                            onClick={() => handleMarkSold(listing)}
                            style={{ color: 'var(--cmp-accent, #c88228)', borderColor: 'var(--cmp-accent, #c88228)' }}
                          >
                            <Tag size={13} />
                            <span>{isRent ? 'Mark as rented' : 'Mark as sold'}</span>
                          </button>
                        )}
                        {/* Three-dots Menu Trigger in Table View */}
                        <div style={{ position: 'relative' }}>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={isActionBusy}
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenActionMenuId(isMenuOpen ? null : listing.id);
                            }}
                            style={{
                              width: '30px',
                              height: '30px',
                              padding: 0,
                              display: 'grid',
                              placeItems: 'center'
                            }}
                            title="More actions"
                          >
                            {isActionBusy ? <Loader2 size={13} className="spin" /> : <MoreVertical size={14} />}
                          </button>

                          {isMenuOpen && (
                            <div
                              style={{
                                position: 'absolute',
                                top: '34px',
                                right: 0,
                                zIndex: 100,
                                minWidth: '205px',
                                background: 'var(--cmp-surface)',
                                border: '1px solid var(--cmp-border)',
                                borderRadius: '10px',
                                boxShadow: '0 12px 32px rgba(0,0,0,0.25)',
                                padding: '6px 0',
                                display: 'grid',
                                textAlign: 'start'
                              }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              {publicUrl && (
                                <a
                                  href={publicUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="btn btn-ghost btn-sm"
                                  style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px' }}
                                  onClick={() => setOpenActionMenuId(null)}
                                >
                                  <ExternalLink size={14} />
                                  <span>View on CMP Dubai</span>
                                </a>
                              )}
                              {canEdit && (
                                <NavLink
                                  to={`/properties/${listing.id}/edit`}
                                  className="btn btn-ghost btn-sm"
                                  style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px' }}
                                  onClick={() => setOpenActionMenuId(null)}
                                >
                                  <Edit2 size={14} />
                                  <span>Edit Details</span>
                                </NavLink>
                              )}

                              {canRefresh && (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px', color: 'var(--cmp-brand)' }}
                                  onClick={() => handleRefresh(listing)}
                                >
                                  <RotateCw size={14} />
                                  <span>Refresh (Bump listing){refreshCost > 0 ? ` · ${refreshCost} credits` : ''}</span>
                                </button>
                              )}

                              {/* Paid placement (credits) */}
                              {listing.can?.feature && (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px', color: 'var(--cmp-info)' }}
                                  onClick={() => handlePlacement(listing, 'FEATURED')}
                                >
                                  <Star size={14} />
                                  <span>{hasPlacement(listing, 'FEATURED') ? 'Extend Featured' : 'Make Featured'}{featureRate ? ` · ${featureRate.credits} credits / ${featureRate.durationDays || 7}d` : ''}</span>
                                </button>
                              )}
                              {listing.can?.premium && (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px', color: 'var(--cmp-accent)' }}
                                  onClick={() => handlePlacement(listing, 'PREMIUM')}
                                >
                                  <Crown size={14} />
                                  <span>{hasPlacement(listing, 'PREMIUM') ? 'Extend Premium' : 'Make Premium'}{premiumRate ? ` · ${premiumRate.credits} credits / ${premiumRate.durationDays || 7}d` : ''}</span>
                                </button>
                              )}
                              {listing.can?.boost && (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px', color: 'var(--cmp-success)' }}
                                  onClick={() => handlePlacement(listing, 'BOOST')}
                                >
                                  <Zap size={14} />
                                  <span>{hasPlacement(listing, 'BOOST') ? 'Extend Smart Boost' : 'Smart Boost'}{boostRate ? ` · ${boostRate.credits} credits / ${boostRate.durationDays || 7}d` : ''}</span>
                                </button>
                              )}

                              {canSubmit && (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px', color: 'var(--cmp-brand)' }}
                                  onClick={() => handleSubmitForApproval(listing)}
                                >
                                  <Send size={14} />
                                  <span>Submit for approval</span>
                                </button>
                              )}

                              {canMoveToDraft && (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px' }}
                                  onClick={() => handleMoveToDraft(listing)}
                                >
                                  <RotateCcw size={14} />
                                  <span>Move to draft</span>
                                </button>
                              )}

                              {canApprove && (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px', color: 'var(--cmp-success)' }}
                                  onClick={() => handleApprove(listing)}
                                >
                                  <CheckCircle2 size={14} />
                                  <span>Approve &amp; Publish</span>
                                </button>
                              )}
                              {canReject && (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px', color: 'var(--cmp-danger)' }}
                                  onClick={() => handleOpenRejectModal(listing)}
                                >
                                  <XCircle size={14} />
                                  <span>Reject with reason</span>
                                </button>
                              )}

                              {canUnpublish && (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px' }}
                                  onClick={() => handleUnpublish(listing)}
                                >
                                  <XCircle size={14} />
                                  <span>Unpublish</span>
                                </button>
                              )}

                              {canPublish && (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px', color: 'var(--cmp-brand)' }}
                                  onClick={() => handlePublish(listing)}
                                >
                                  <CheckCircle2 size={14} />
                                  <span>Publish</span>
                                </button>
                              )}

                              {canAssign && (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px' }}
                                  onClick={() => handleOpenAssignModal(listing)}
                                >
                                  <UserCheck size={14} />
                                  <span>Change Agent</span>
                                </button>
                              )}

                              {canMarkSold && (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px', color: 'var(--cmp-accent, #c88228)' }}
                                  onClick={() => handleMarkSold(listing)}
                                >
                                  <Tag size={14} />
                                  <span>{isRent ? 'Mark as rented' : 'Mark as sold'}</span>
                                </button>
                              )}

                              {canArchive && (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px' }}
                                  onClick={() => handleArchive(listing)}
                                >
                                  <Archive size={14} />
                                  <span>Archive</span>
                                </button>
                              )}

                              {canRestore && (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px', color: 'var(--cmp-brand)' }}
                                  onClick={() => handleRestore(listing)}
                                >
                                  <RotateCcw size={14} />
                                  <span>Restore to Draft</span>
                                </button>
                              )}

                              {canDelete && (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  style={{ justifyContent: 'flex-start', borderRadius: 0, width: '100%', padding: '8px 14px', color: 'var(--cmp-danger)' }}
                                  onClick={() => handleDelete(listing)}
                                >
                                  <Trash2 size={14} />
                                  <span>Delete listing</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {liveListings.length > 0 && listTotal > liveListings.length && (
        <div className="row" style={{ justifyContent: 'center', gap: 12, marginTop: 16, flexWrap: 'wrap' }}>
          <span className="muted" style={{ fontSize: 13 }}>
            Showing {liveListings.length.toLocaleString('en-US')} of {listTotal.toLocaleString('en-US')} listings
          </span>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            disabled={isLoading}
            onClick={() => fetchLiveListings({ append: true })}
          >
            {isLoading ? 'Loading…' : 'Load more'}
          </button>
        </div>
      )}

      {/* Reject Modal */}
      {rejectModal.isOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10000,
            background: 'rgba(0,0,0,0.5)',
            display: 'grid',
            placeItems: 'center',
            padding: '16px'
          }}
        >
          <div className="card" style={{ maxWidth: '460px', width: '100%', padding: '24px' }}>
            <h3 style={{ margin: '0 0 10px', fontSize: '18px' }}>Reject listing</h3>
            <p className="muted" style={{ margin: '0 0 16px', fontSize: '13.5px' }}>
              Explain to the agent what needs to be fixed before this listing can be approved.
            </p>
            <textarea
              rows={4}
              placeholder="e.g. Please upload clear photos of both bedrooms and attach Form A."
              value={rejectModal.reason}
              onChange={(e) => setRejectModal({ ...rejectModal, reason: e.target.value })}
              style={{ width: '100%', marginBottom: '16px' }}
            />
            <div className="row" style={{ justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setRejectModal({ isOpen: false, listingId: null, reason: '' })}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{ background: 'var(--cmp-danger)', color: '#FFF' }}
                onClick={handleConfirmReject}
              >
                Reject Listing
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Assign Agent Modal */}
      {assignModal.isOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10000,
            background: 'rgba(0,0,0,0.5)',
            display: 'grid',
            placeItems: 'center',
            padding: '16px'
          }}
        >
          <div className="card" style={{ maxWidth: '440px', width: '100%', padding: '24px' }}>
            <h3 style={{ margin: '0 0 10px', fontSize: '18px' }}>Assign listing to agent</h3>
            <p className="muted" style={{ margin: '0 0 16px', fontSize: '13.5px' }}>
              Choose which active agent will be the responsible listing agent.
            </p>
            <div style={{ marginBottom: '18px' }}>
              <label>Select Agent</label>
              <select
                value={assignModal.agentId}
                onChange={(e) => setAssignModal({ ...assignModal, agentId: e.target.value })}
                style={{ width: '100%' }}
              >
                <option value="">-- Choose active agent --</option>
                {eligibleAssigneeMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fullName} {m.compliance?.brn ? `(BRN: ${m.compliance.brn})` : ''} - {m.role?.name || m.role}
                  </option>
                ))}
              </select>
            </div>
            <div className="row" style={{ justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setAssignModal({ isOpen: false, listingId: null, agentId: '' })}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleConfirmAssign}
              >
                Save Assignment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Assign Agent Modal */}
      {bulkAssignModal.isOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10000,
            background: 'rgba(0,0,0,0.5)',
            display: 'grid',
            placeItems: 'center',
            padding: '16px'
          }}
        >
          <div className="card" style={{ maxWidth: '440px', width: '100%', padding: '24px' }}>
            <h3 style={{ margin: '0 0 10px', fontSize: '18px' }}>Assign {selectedListings.length} listings to agent</h3>
            <p className="muted" style={{ margin: '0 0 16px', fontSize: '13.5px' }}>
              Select the active agent who will take over all {selectedListings.length} selected listings.
            </p>
            <div style={{ marginBottom: '18px' }}>
              <label>Select Agent</label>
              <select
                value={bulkAssignModal.agentId}
                onChange={(e) => setBulkAssignModal({ ...bulkAssignModal, agentId: e.target.value })}
                style={{ width: '100%' }}
              >
                <option value="">-- Choose active agent --</option>
                {eligibleAssigneeMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fullName} {m.compliance?.brn ? `(BRN: ${m.compliance.brn})` : ''} - {m.role?.name || m.role}
                  </option>
                ))}
              </select>
            </div>
            <div className="row" style={{ justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setBulkAssignModal({ isOpen: false, agentId: '' })}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!bulkAssignModal.agentId || isBulkLoading}
                onClick={() => {
                  const agentId = bulkAssignModal.agentId;
                  setBulkAssignModal({ isOpen: false, agentId: '' });
                  handleBulkAction('assign', agentId);
                }}
              >
                Confirm Assignment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mark as Sold / Rented Modal */}
      {markSoldModal.isOpen && markSoldModal.listing && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10000,
            background: 'rgba(0,0,0,0.5)',
            display: 'grid',
            placeItems: 'center',
            padding: '16px'
          }}
        >
          <div className="card" style={{ maxWidth: '440px', width: '100%', padding: '24px' }}>
            <h3 style={{ margin: '0 0 8px', fontSize: '18px' }}>
              Mark as {String(markSoldModal.listing.purpose || '').toUpperCase() === 'RENT' ? 'rented' : 'sold'}
            </h3>
            <p className="muted" style={{ margin: '0 0 16px', fontSize: '13.5px' }}>
              {markSoldModal.listing.listingRef ? `${markSoldModal.listing.listingRef} · ` : ''}
              {markSoldModal.listing.title || 'Selected property'}
            </p>
            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', marginBottom: '6px', fontSize: '13px', fontWeight: 600 }}>
                When was it {String(markSoldModal.listing.purpose || '').toUpperCase() === 'RENT' ? 'rented' : 'sold'}?
              </label>
              <input
                type="date"
                max={dubaiToday()}
                value={markSoldModal.closedAt}
                onChange={(e) => setMarkSoldModal({ ...markSoldModal, closedAt: e.target.value })}
                style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--cmp-border)' }}
              />
              <span className="faint" style={{ display: 'block', marginTop: '4px', fontSize: '12px' }}>
                Default is today. Future dates are not allowed.
              </span>
            </div>
            <p className="faint" style={{ margin: '0 0 20px', fontSize: '12.5px', lineHeight: 1.4 }}>
              The listing will become <strong>CLOSED</strong> and move off the market. It will appear under <strong>Transactions</strong> as <em>Not claimed</em>, where proof (Form F / Ejari) can be uploaded.
            </p>
            <div className="row" style={{ justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setMarkSoldModal({ isOpen: false, listing: null, closedAt: '' })}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleConfirmMarkSold}
              >
                Confirm &amp; close listing
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Concept All Filters Drawer */}
      <Drawer
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="All filters"
        subtitle="Narrow your listings by property attributes, pricing, or compliance."
        width={420}
        footer={
          <>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                setAdvancedFilters({
                  purpose: '',
                  propertyType: '',
                  tier: '',
                  verification: '',
                  priceMin: '',
                  priceMax: '',
                  beds: '',
                  areaMin: '',
                  areaMax: '',
                  agentId: '',
                  permit: ''
                });
                setFiltersOpen(false);
              }}
            >
              Reset
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setFiltersOpen(false)}
            >
              Save &amp; Apply
            </button>
          </>
        }
      >
        <div style={{ display: 'grid', gap: 14 }}>
          <div>
            <label htmlFor="filter-permit">Permit number</label>
            <input
              id="filter-permit"
              type="search"
              inputMode="numeric"
              placeholder="DLD / Trakheesi permit number"
              value={advancedFilters.permit}
              onChange={(e) => setAdvancedFilters((f) => ({ ...f, permit: e.target.value }))}
            />
          </div>

          <div>
            <label>Purpose</label>
            <select
              value={advancedFilters.purpose}
              onChange={(e) => setAdvancedFilters((f) => ({ ...f, purpose: e.target.value }))}
            >
              <option value="">All purposes</option>
              <option value="SALE">Sale</option>
              <option value="RENT">Rent</option>
            </select>
          </div>

          <div>
            <label>Property type</label>
            <select
              value={advancedFilters.propertyType}
              onChange={(e) => setAdvancedFilters((f) => ({ ...f, propertyType: e.target.value }))}
            >
              <option value="">All property types</option>
              <option value="apartment">Apartment</option>
              <option value="villa">Villa</option>
              <option value="townhouse">Townhouse</option>
              <option value="penthouse">Penthouse</option>
              <option value="duplex">Duplex</option>
              <option value="office">Office</option>
              <option value="retail">Retail</option>
              <option value="warehouse">Warehouse</option>
              <option value="land">Plot / Land</option>
            </select>
          </div>

          <div>
            <label>Exposure tier</label>
            <select
              value={advancedFilters.tier}
              onChange={(e) => setAdvancedFilters((f) => ({ ...f, tier: e.target.value }))}
            >
              <option value="">All tiers</option>
              <option value="standard">Standard</option>
              <option value="spotlight">Spotlight</option>
              <option value="premium">Premium</option>
              <option value="featured">Featured</option>
              <option value="boost">Smart Boost</option>
            </select>
          </div>

          <div>
            <label>Verification</label>
            <select
              value={advancedFilters.verification}
              onChange={(e) => setAdvancedFilters((f) => ({ ...f, verification: e.target.value }))}
            >
              <option value="">Any verification</option>
              <option value="verified">Verified only</option>
              <option value="pending">Pending verification</option>
              <option value="not-verified">Unverified</option>
            </select>
          </div>

          <div>
            <label>Bedrooms</label>
            <select
              value={advancedFilters.beds}
              onChange={(e) => setAdvancedFilters((f) => ({ ...f, beds: e.target.value }))}
            >
              <option value="">Any bedrooms</option>
              <option value="studio">Studio</option>
              <option value="1">1 Bedroom</option>
              <option value="2">2 Bedrooms</option>
              <option value="3">3 Bedrooms</option>
              <option value="4">4 Bedrooms</option>
              <option value="5">5 Bedrooms</option>
              <option value="6+">6+ Bedrooms</option>
            </select>
          </div>

          <div className="row" style={{ gap: 10 }}>
            <div style={{ flex: 1 }}>
              <label>Min Price (AED)</label>
              <input
                type="number"
                placeholder="0"
                value={advancedFilters.priceMin}
                onChange={(e) => setAdvancedFilters((f) => ({ ...f, priceMin: e.target.value }))}
              />
            </div>
            <div style={{ flex: 1 }}>
              <label>Max Price (AED)</label>
              <input
                type="number"
                placeholder="Any"
                value={advancedFilters.priceMax}
                onChange={(e) => setAdvancedFilters((f) => ({ ...f, priceMax: e.target.value }))}
              />
            </div>
          </div>

          <div className="row" style={{ gap: 10 }}>
            <div style={{ flex: 1 }}>
              <label>Min Area (sqft)</label>
              <input
                type="number"
                placeholder="0"
                value={advancedFilters.areaMin}
                onChange={(e) => setAdvancedFilters((f) => ({ ...f, areaMin: e.target.value }))}
              />
            </div>
            <div style={{ flex: 1 }}>
              <label>Max Area (sqft)</label>
              <input
                type="number"
                placeholder="Any"
                value={advancedFilters.areaMax}
                onChange={(e) => setAdvancedFilters((f) => ({ ...f, areaMax: e.target.value }))}
              />
            </div>
          </div>

          {activeTeamMembers.length > 0 && (
            <div>
              <label>Listed by Agent</label>
              <select
                value={advancedFilters.agentId}
                onChange={(e) => setAdvancedFilters((f) => ({ ...f, agentId: e.target.value }))}
              >
                <option value="">All agents</option>
                {activeTeamMembers.map((m) => (
                  <option key={m.id} value={m.id}>{m.fullName}</option>
                ))}
              </select>
            </div>
          )}
        </div>
      </Drawer>

      {/* Concept Fixes to Make Drawer */}
      <Drawer
        open={pendingOpen}
        onClose={() => setPendingOpen(false)}
        title={`${pendingCount} ${pendingCount === 1 ? 'fix' : 'fixes'} to make`}
        subtitle="Listings that need something before they can perform at their best."
        width={460}
      >
        {pendingList.length === 0 ? (
          <p className="muted" style={{ padding: '20px 0', textAlign: 'center' }}>
            Nothing needs attention right now. All properties are fully compliant.
          </p>
        ) : (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 12 }}>
            {pendingList.map(({ l, actions }) => (
              <li key={l.id} className="card" style={{ padding: 14 }}>
                <p style={{ margin: 0, fontWeight: 700, fontSize: 14 }}>{l.title || 'Untitled Property'}</p>
                <p className="faint" style={{ margin: '2px 0 10px', fontSize: 12 }}>
                  {l.listingRef || l.id} · {l.listedBy?.fullName || l.agent || 'Agent'}
                </p>
                <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
                  {actions.map((a) => (
                    <li key={a.key} className="row" style={{ justifyContent: 'space-between', gap: 8, fontSize: 13 }}>
                      <span className="row" style={{ gap: 6 }}>
                        <AlertTriangle size={15} style={{ color: 'var(--cmp-accent)', flexShrink: 0 }} />
                        <span>{a.label}</span>
                      </span>
                      <NavLink
                        to={`/properties/${l.id}/edit`}
                        className="btn btn-outline btn-sm"
                        onClick={() => setPendingOpen(false)}
                      >
                        Fix
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </Drawer>

      {/* Concept Choose Columns Drawer */}
      <Drawer
        open={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        title="Customize columns"
        subtitle="Choose and order the columns shown in your table view."
        width={380}
        footer={
          <>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                setVisibleColumns(['property', 'agent', 'purpose', 'propertyType', 'bedrooms', 'area', 'status', 'exposure', 'price', 'quality', 'lastUpdated']);
              }}
            >
              Reset
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setCustomizeOpen(false)}
            >
              Save &amp; Apply
            </button>
          </>
        }
      >
        <p className="faint" style={{ margin: '0 0 10px', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
          Available columns
        </p>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
          {[
            { id: 'property', label: 'Property details (Title & Community)' },
            { id: 'agent', label: 'Responsible Agent & BRN' },
            { id: 'purpose', label: 'Offering / Purpose (Sale/Rent)' },
            { id: 'propertyType', label: 'Property Type' },
            { id: 'bedrooms', label: 'Bedrooms' },
            { id: 'area', label: 'Built-up Area' },
            { id: 'status', label: 'Status' },
            { id: 'exposure', label: 'Exposure Tier' },
            { id: 'price', label: 'Price (AED)' },
            { id: 'quality', label: 'Quality Score' },
            { id: 'lastUpdated', label: 'Last Updated' }
          ].map((col) => {
            const isVisible = visibleColumns.includes(col.id);
            return (
              <li
                key={col.id}
                className="card row"
                style={{
                  gap: 10,
                  padding: '10px 12px',
                  background: isVisible ? 'var(--cmp-surface)' : 'var(--cmp-surface-sunken)',
                  cursor: 'pointer'
                }}
                onClick={() => {
                  if (isVisible) {
                    if (visibleColumns.length > 2) {
                      setVisibleColumns(visibleColumns.filter((c) => c !== col.id));
                    }
                  } else {
                    setVisibleColumns([...visibleColumns, col.id]);
                  }
                }}
              >
                <input
                  type="checkbox"
                  checked={isVisible}
                  onChange={() => {}}
                  style={{ width: 18, height: 18, accentColor: 'var(--cmp-brand)' }}
                />
                <span style={{ flex: 1, fontSize: 13.5, fontWeight: isVisible ? 600 : 400 }}>
                  {col.label}
                </span>
              </li>
            );
          })}
        </ul>
      </Drawer>
    </div>
  );
}
