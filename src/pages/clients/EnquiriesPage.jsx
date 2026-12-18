import React, { useState, useCallback, useEffect, useRef } from 'react';
import usePersistentState from '../../hooks/usePersistentState';
import { toast } from '../../components/common/Feedback';
import { SkeletonTable } from '../../components/common/Skeleton';
import { NavLink, useSearchParams, useLocation } from 'react-router-dom';
import { useApp } from '../../context/AppContext';
import cmpConnectApi from '../../services/cmpConnectApi';
import {
  CountBadge,
  SearchInput
} from '../../components/ui';
import { useDebounce } from '../../hooks';
import { RT_RESYNC, useRealtime } from '../../services/realtime';
import {
  SlidersHorizontal,
  Download,
  Mail,
  MessageCircle,
  Phone,
  MessageSquare,
  Check,
  Clock,
  Copy,
  MoreVertical, RefreshCw } from 'lucide-react';

const PAGE_LIMIT = 50;
const STAGE_LABELS = { NEW: 'New', CONTACTED: 'Contacted', QUALIFIED: 'Qualified', UNQUALIFIED: 'Unqualified' };

// "x minutes/hours/days ago" banane ke liye
const formatRelative = (iso) => {
  const t = new Date(iso).getTime();
  if (!iso || Number.isNaN(t)) return '';
  const mins = Math.max(0, Math.floor((Date.now() - t) / 60000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'} ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? '' : 's'} ago`;
  const days = Math.floor(hrs / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
};

const formatDateTime = (iso) => {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
};

// Live lead row ko table wale shape mein map karo
const mapLeadToRow = (lead) => ({
  id: lead.id,
  name: lead.contact?.name || 'Unknown caller',
  phone: lead.contact?.phone || '',
  email: lead.contact?.email || '',
  channel: lead.channel ? lead.channel.toLowerCase() : null,
  dateTime: formatDateTime(lead.createdAt),
  relativeTime: formatRelative(lead.createdAt),
  leadType: 'Listing lead',
  image: null, // backend row mein image/price/purpose nahi hai
  propertyRef: lead.listing?.ref || '',
  propertyTitle: lead.listing?.title || lead.message || '—',
  statusState: lead.stage === 'NEW' ? 'Not replied' : 'Replied',
  statusSub: STAGE_LABELS[lead.stage] || '',
  agent: lead.agent?.name || 'Unassigned'
});

export default function EnquiriesPage() {
  const { authToken, can } = useApp();
  const canExport = can('leads.export');
  // Ctrl K (client search) yahan ?q= ke saath bhejta hai
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState(() => searchParams.get('q') || '');
  // Ctrl K se dobara chuna (page pehle se khula) → naya ?q= search mein
  // location.key: wahi client dobara chuna (URL same) to bhi naya navigation → search reset
  const urlQ = searchParams.get('q');
  const navKey = useLocation().key;
  React.useEffect(() => { if (urlQ != null) setSearch(urlQ); }, [urlQ, navKey]);
  // Kaun poochh raha hai: '' sab · DIRECT buyer/owner khud · AGENT doosri agency ka agent
  const [source, setSource] = usePersistentState('enquiries.source', '');
  const [copiedId, setCopiedId] = useState(null);

  // ── Bulk: kai enquiries chun kar agent assign / stage badlo (leads.manage) ──
  // PATCH /leads/bulk — ek call (1–500 ids), jawab mein har id ka ok
  const canManage = can('leads.manage');
  const [selected, setSelected] = useState(() => new Set());
  const [members, setMembers] = useState([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  useEffect(() => {
    if (!canManage) return undefined;
    let alive = true;
    cmpConnectApi.listMembers({ status: 'ACTIVE', limit: 100 }, authToken)
      .then((res) => { if (alive) setMembers(Array.isArray(res?.data) ? res.data : []); })
      .catch(() => {});
    return () => { alive = false; };
  }, [canManage, authToken]);
  const toggleOne = (id) => setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });


  const debouncedSearch = useDebounce(search, 200);

  // Live mode: backend se enquiries (sirf CTA) + pagination
  const [page, setPage] = useState(1);
  const [liveRows, setLiveRows] = useState([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, pages: 1 });
  const [enquiriesTabCount, setEnquiriesTabCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [exportError, setExportError] = useState('');
  const [exporting, setExporting] = useState(false);
  const requestIdRef = useRef(0);

  const loadLeads = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setLoading(true);
    setLoadError('');
    try {
      const res = await cmpConnectApi.listLeads(
        { tab: 'ENQUIRIES', search: debouncedSearch.trim(), source: source || undefined, page, limit: PAGE_LIMIT },
        authToken
      );
      if (reqId !== requestIdRef.current) return; // purana response ignore
      setLiveRows((res?.data || []).map(mapLeadToRow));
      setPagination({
        total: res?.pagination?.total ?? 0,
        page: res?.pagination?.page ?? page,
        pages: Math.max(1, res?.pagination?.pages ?? 1)
      });
      setEnquiriesTabCount(res?.counts?.tabs?.enquiries ?? 0);
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      setLoadError(err?.message || 'Failed to load enquiries.');
    } finally {
      if (reqId === requestIdRef.current) setLoading(false);
    }
  }, [authToken, debouncedSearch, source, page]);

  useEffect(() => {
    loadLeads();
  }, [loadLeads]);
  // Real-time: nayi enquiry aayi → list + counts dobara
  useRealtime(['lead:new', RT_RESYNC], () => loadLeads());

  // Search badle to page 1 pe wapas
  const handleSearchChange = useCallback((val) => {
    setSearch(val);
    setPage(1);
  }, []);

  // Search backend pe ho chuka
  const filtered = liveRows;
  // Page / filter badla → chuni hui rows saaf (dikhti hi nahi)
  useEffect(() => { setSelected(new Set()); }, [page, debouncedSearch, source]);
  const allOnPage = filtered.length > 0 && filtered.every((r) => selected.has(r.id));
  const toggleAll = () => setSelected(allOnPage ? new Set() : new Set(filtered.map((r) => r.id)));

  const runBulk = async (label, change) => {
    const ids = [...selected].slice(0, 500);
    if (!ids.length) return;
    setBulkBusy(true);
    try {
      const res = await cmpConnectApi.bulkUpdateLeads({ ids, ...change }, authToken);
      const d = res?.data || res || {};
      const ok = Array.isArray(d.results) ? d.results.filter((r) => r.ok).length : Number(d.updated) || 0;
      const skipped = Array.isArray(d.results) ? d.results.length - ok : Number(d.skipped) || 0;
      setSelected(new Set());
      if (ok) toast.success(`${label} ${ok} enquir${ok === 1 ? 'y' : 'ies'}.`);
      if (skipped) toast.error(`${skipped} could not be updated. They may have been removed or are outside your access.`);
    } catch (err) {
      toast.error(err?.message || 'Could not update the selected enquiries.');
    } finally {
      setBulkBusy(false);
      loadLeads();
    }
  };
  const bulkAssign = (value) => {
    if (!value) return;
    if (value === '__none') { runBulk('Unassigned', { agentId: null }); return; }
    const m = members.find((x) => String(x.id || x._id) === String(value));
    runBulk(`Assigned to ${m?.fullName || m?.name || 'the agent'}:`, { agentId: value });
  };
  const bulkStage = (stage) => {
    if (!stage) return;
    runBulk(`Moved to ${STAGE_LABELS[stage] || stage}:`, { stage });
  };

  const handleCopyRef = useCallback((id, e) => {
    e.preventDefault();
    e.stopPropagation();
    navigator.clipboard?.writeText(id);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  }, []);

  const handleExportCsv = useCallback(async () => {
    // Backend CSV download
    {
      setExporting(true);
      setExportError('');
      try {
        const blob = await cmpConnectApi.exportLeadsCsv({ tab: 'ENQUIRIES', search: debouncedSearch.trim(), source: source || undefined }, authToken);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `leads-${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch (err) {
        setExportError(err?.message || 'Export failed.');
      } finally {
        setExporting(false);
      }
    }
  }, [authToken, debouncedSearch, source]);

  const renderChannelIcon = (channel) => {
    switch (channel) {
      case 'email':
        return (
          <Mail
            size={18}
            style={{ flexShrink: 0, color: 'var(--cmp-brand)' }}
            aria-label="email"
          />
        );
      case 'whatsapp':
        return (
          <MessageCircle
            size={18}
            style={{ flexShrink: 0, color: 'var(--cmp-success)' }}
            aria-label="whatsapp"
          />
        );
      case 'call':
        return (
          <Phone
            size={18}
            style={{ flexShrink: 0, color: 'var(--cmp-brand)' }}
            aria-label="call"
          />
        );
      case 'chat':
        return (
          <MessageSquare
            size={18}
            style={{ flexShrink: 0, color: 'var(--cmp-brand)' }}
            aria-label="chat"
          />
        );
      default:
        return (
          <Mail
            size={18}
            style={{ flexShrink: 0, color: 'var(--cmp-brand)' }}
            aria-label="email"
          />
        );
    }
  };

  return (
    <div>
      {/* Page Header matching leads.html */}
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
              letterSpacing: '-0.02em'
            }}
          >
            Enquiries <CountBadge count={pagination.total} />
          </h1>
        </div>
        <div className="row" style={{ gap: '8px', flexWrap: 'wrap' }}>
          {canExport && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={handleExportCsv}
              disabled={exporting}
            >
              <Download size={16} />
              <span>{exporting ? 'Exporting…' : 'Export leads'}</span>
            </button>
          )}
        </div>
      </div>
      {exportError && (
        <p role="alert" style={{ color: 'var(--cmp-danger, #c0392b)', fontSize: '13px', margin: '0 0 12px' }}>
          {exportError}
        </p>
      )}

      {/* Search and Filters matching leads.html */}
      <div
        className="row"
        style={{
          gap: '8px',
          marginBottom: '14px',
          flexWrap: 'wrap'
        }}
      >
        <SearchInput
          id="leads-search"
          placeholder="Search by lead name, phone number or email"
          value={search}
          onChange={handleSearchChange}
          onClear={() => handleSearchChange('')}
          maxWidth="340px"
        />

        <button type="button" className="btn btn-sm btn-outline" style={{ height: '40px' }}>
          <SlidersHorizontal size={16} />
          <span>All filters</span>
        </button>
      </div>

      {/* Segmented Source Tabs matching leads.html */}
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
        <div role="tablist" aria-label="Enquiry source" className="segmented" style={{ marginBottom: '18px' }}>
          {[
            { key: '', label: `Everything ${enquiriesTabCount}` },
            { key: 'DIRECT', label: 'Direct' },
            { key: 'AGENT', label: 'Via agents' }
          ].map((t) => (
            <button
              key={t.key || 'all'}
              type="button"
              role="tab"
              aria-selected={source === t.key}
              onClick={() => { setSource(t.key); setPage(1); }}
              title={t.key === 'DIRECT' ? 'Buyers and owners who contacted you themselves' : t.key === 'AGENT' ? 'Agents from other agencies asking for their clients' : undefined}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Loading / error */}
      {loading && liveRows.length === 0 && !loadError && (
        <div className="card" style={{ padding: '8px 12px', marginBottom: 12 }}><SkeletonTable rows={7} cols={6} label="Loading enquiries" /></div>
      )}
      {loadError ? (
        <div className="card" style={{ padding: '24px', textAlign: 'center' }}>
          <p className="muted" style={{ margin: '0 0 12px', fontSize: '14px' }}>{loadError}</p>
          <button type="button" className="btn btn-outline btn-sm" onClick={loadLeads}>
            Retry
          </button>
        </div>
      ) : (
      <>

      {/* Bulk bar — kuch chuna ho tab */}
      {canManage && selected.size > 0 && (
        <div className="card bulk-bar" role="region" aria-label="Bulk actions">
          <strong>{selected.size} selected</strong>
          <select aria-label="Assign selected to" value="" disabled={bulkBusy} onChange={(e) => bulkAssign(e.target.value)}>
            <option value="">Assign to…</option>
            {members.map((m) => <option key={m.id || m._id} value={m.id || m._id}>{m.fullName || m.name || m.email}</option>)}
            <option value="__none">No one (unassign)</option>
          </select>
          <select aria-label="Move selected to stage" value="" disabled={bulkBusy} onChange={(e) => bulkStage(e.target.value)}>
            <option value="">Move to stage…</option>
            {Object.entries(STAGE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          {bulkBusy && <span className="cmp-loading-inline"><RefreshCw size={14} className="spin" /> Updating…</span>}
          <button type="button" className="btn btn-ghost btn-sm" style={{ marginInlineStart: 'auto' }} disabled={bulkBusy} onClick={() => setSelected(new Set())}>Clear</button>
        </div>
      )}

      {/* Data Table matching leads.html 1:1 */}
      <div className="card table-scroll">
        <table className="data">
          <thead>
            <tr>
              {canManage && (
                <th style={{ width: 36 }}>
                  <input type="checkbox" aria-label="Select all enquiries on this page" checked={allOnPage} onChange={toggleAll} disabled={!filtered.length} />
                </th>
              )}
              <th>Lead details</th>
              <th>Lead type</th>
              <th>Reference</th>
              <th>Status</th>
              <th>Assigned agent</th>
              <th>
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={canManage ? 7 : 6} style={{ textAlign: 'center', padding: '48px 20px' }}>
                  <p style={{ margin: 0, fontWeight: 600, fontSize: '14px' }} className="muted">
                    No client enquiries found
                  </p>
                  <p className="faint" style={{ margin: '4px auto 14px', fontSize: '12.5px', maxWidth: 440 }}>
                    {debouncedSearch.trim() || source
                      ? 'Nothing matches this search or filter.'
                      : 'Enquiries arrive when buyers WhatsApp, call, email or message you from a live listing. More live listings with good photos bring more enquiries.'}
                  </p>
                  {debouncedSearch.trim() || source ? (
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => { setSearch(''); setSource(''); }}>Clear search and filters</button>
                  ) : (
                    <NavLink to="/properties" className="btn btn-primary btn-sm">Go to your properties</NavLink>
                  )}
                </td>
              </tr>
            ) : (
              filtered.map((item) => (
                <tr key={item.id} aria-selected={selected.has(item.id) || undefined}>
                {canManage && (
                  <td>
                    <input type="checkbox" aria-label={`Select enquiry from ${item.name}`} checked={selected.has(item.id)} onChange={() => toggleOne(item.id)} />
                  </td>
                )}
                {/* 1. Lead details */}
                <td style={{ minWidth: '190px' }}>
                  {renderChannelIcon(item.channel)}
                  <p style={{ margin: '4px 0 0', fontWeight: 700 }}>{item.name}</p>
                  <p style={{ margin: 0, fontSize: '13px' }}>{item.phone || item.email}</p>
                  <p className="muted" style={{ margin: 0, fontSize: '12px' }}>
                    {item.dateTime}
                  </p>
                  <p className="faint" style={{ margin: 0, fontSize: '12px', fontWeight: 600 }}>
                    {item.relativeTime}
                  </p>
                </td>

                {/* 2. Lead type */}
                <td>
                  <span className="badge badge-neutral">{item.leadType}</span>
                </td>

                {/* 3. Reference */}
                <td style={{ minWidth: '280px' }}>
                  {item.image ? (
                    <div className="row" style={{ gap: '10px', alignItems: 'flex-start' }}>
                      <img
                        src={item.image}
                        alt=""
                        style={{
                          width: '48px',
                          height: '48px',
                          objectFit: 'cover',
                          borderRadius: '6px'
                        }}
                      />
                      <div style={{ minWidth: 0 }}>
                        <span className="badge badge-neutral">{item.purpose}</span>
                        <p
                          style={{
                            margin: '4px 0 0',
                            fontSize: '13px',
                            maxWidth: '260px',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap'
                          }}
                        >
                          {item.propertyTitle}
                        </p>
                        <p style={{ margin: 0, fontSize: '13px', fontWeight: 600 }}>
                          {item.price}
                        </p>
                        <span className="row" style={{ gap: '6px', display: 'inline-flex' }}>
                          <button
                            type="button"
                            aria-label={`Copy ${item.propertyRef}`}
                            title="Copy"
                            onClick={(e) => handleCopyRef(item.propertyRef, e)}
                            style={{
                              border: 'none',
                              background: 'transparent',
                              padding: 0,
                              cursor: 'pointer',
                              color: 'var(--cmp-text-faint)',
                              display: 'inline-flex'
                            }}
                          >
                            {copiedId === item.propertyRef ? (
                              <Check size={14} style={{ color: 'var(--cmp-brand)' }} />
                            ) : (
                              <Copy size={14} />
                            )}
                          </button>
                          <a
                            href="#"
                            onClick={(e) => e.preventDefault()}
                            title={item.propertyRef}
                            style={{
                              color: 'var(--cmp-brand)',
                              fontWeight: 600,
                              fontSize: '13px',
                              textDecoration: 'underline',
                              textUnderlineOffset: '3px'
                            }}
                          >
                            {item.propertyRef}
                          </a>
                        </span>
                      </div>
                    </div>
                  ) : (
                    <>
                      <span className="muted" style={{ fontSize: '13px' }}>
                        {item.propertyTitle}
                      </span>
                      {/* Live: image nahi hai, sirf ref + copy */}
                      {item.propertyRef && (
                        <span className="row" style={{ gap: '6px', display: 'flex', marginTop: '2px' }}>
                          <button
                            type="button"
                            aria-label={`Copy ${item.propertyRef}`}
                            title="Copy"
                            onClick={(e) => handleCopyRef(item.propertyRef, e)}
                            style={{
                              border: 'none',
                              background: 'transparent',
                              padding: 0,
                              cursor: 'pointer',
                              color: 'var(--cmp-text-faint)',
                              display: 'inline-flex'
                            }}
                          >
                            {copiedId === item.propertyRef ? (
                              <Check size={14} style={{ color: 'var(--cmp-brand)' }} />
                            ) : (
                              <Copy size={14} />
                            )}
                          </button>
                          <span style={{ color: 'var(--cmp-brand)', fontWeight: 600, fontSize: '13px' }}>
                            {item.propertyRef}
                          </span>
                        </span>
                      )}
                    </>
                  )}
                </td>

                {/* 4. Status */}
                <td style={{ whiteSpace: 'nowrap' }}>
                  {item.callDuration && (
                    <div style={{ marginBottom: '6px' }}>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '2px 10px',
                          borderRadius: '999px',
                          fontSize: '12px',
                          fontWeight: 600,
                          whiteSpace: 'nowrap',
                          color: 'var(--cmp-text-muted)',
                          border:
                            '1px solid color-mix(in srgb, var(--cmp-text-muted) 55%, transparent)',
                          background:
                            'color-mix(in srgb, var(--cmp-text-muted) 10%, transparent)'
                        }}
                      >
                        <Phone size={13} />
                        {item.callDuration}
                      </span>
                    </div>
                  )}

                  <span
                    className="row"
                    style={{
                      gap: '4px',
                      color:
                        item.statusState === 'Replied'
                          ? 'var(--cmp-success)'
                          : 'var(--cmp-warning)',
                      fontWeight: 600,
                      fontSize: '13px'
                    }}
                  >
                    {item.statusState === 'Replied' ? (
                      <Check size={15} style={{ flexShrink: 0 }} />
                    ) : (
                      <Clock size={15} style={{ flexShrink: 0 }} />
                    )}
                    <span>{item.statusState}</span>
                  </span>
                  <span className="faint" style={{ display: 'block', fontSize: '12px' }}>
                    {item.statusSub}
                  </span>
                </td>

                {/* 5. Assigned agent */}
                <td style={{ whiteSpace: 'nowrap' }}>{item.agent}</td>

                {/* 6. Actions */}
                <td>
                  <div className="row" style={{ gap: '6px', justifyContent: 'flex-end' }}>
                    {/* Live: reply button sirf tab jab contact field ho */}
                    {item.channel === 'call' ? (
                      item.phone ? (
                      <a className="btn btn-outline btn-sm" href={`tel:${item.phone.replace(/\s+/g, '')}`}>
                        Call back
                      </a>
                      ) : null
                    ) : item.channel === 'whatsapp' ? (
                      item.phone ? (
                      <a
                        className="btn btn-outline btn-sm"
                        href={`https://wa.me/${item.phone.replace(/[^0-9]/g, '')}?text=Hi%20${encodeURIComponent(item.name)}%2C%20thanks%20for%20your%20enquiry.`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Message
                      </a>
                      ) : null
                    ) : item.email ? (
                      <a
                        className="btn btn-outline btn-sm"
                        href={`mailto:${item.email}?subject=${encodeURIComponent(item.propertyRef || 'Enquiry')}`}
                      >
                        Message
                      </a>
                    ) : null}
                    <button
                      type="button"
                      aria-label={`More actions for ${item.name}`}
                      className="btn btn-outline btn-sm"
                      style={{ width: '36px', padding: 0 }}
                    >
                      <MoreVertical size={18} />
                    </button>
                  </div>
                </td>
              </tr>
            )))}
          </tbody>
        </table>
      </div>

      {/* Simple prev/next pagination */}
      {pagination.pages > 1 && (
        <div className="row" style={{ gap: '10px', justifyContent: 'flex-end', marginTop: '12px', alignItems: 'center' }}>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </button>
          <span className="muted" style={{ fontSize: '13px' }}>
            Page {page} of {pagination.pages}
          </span>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            disabled={page >= pagination.pages || loading}
            onClick={() => setPage((p) => Math.min(pagination.pages, p + 1))}
          >
            Next
          </button>
        </div>
      )}
      </>
      )}
    </div>
  );
}
