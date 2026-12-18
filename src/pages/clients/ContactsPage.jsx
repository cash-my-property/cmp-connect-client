import React, { useState, useEffect, useCallback, useRef } from 'react';
import usePersistentState from '../../hooks/usePersistentState';
import { toast } from '../../components/common/Feedback';
import { SkeletonTable } from '../../components/common/Skeleton';
import { useApp } from '../../context/AppContext';
import { useDebounce } from '../../hooks';
import cmpConnectApi from '../../services/cmpConnectApi';
import { Plus, Search, User, Phone, Mail, Building, X, Check } from 'lucide-react';

// Form source <-> backend manualSource
const SOURCE_TO_MANUAL = {
  'Walk-in': 'WALK_IN',
  Referral: 'REFERRAL',
  'Office call': 'OFFICE_CALL',
  // Backend mein WEBSITE source nahi (LEAD_MANUAL_SOURCES) — "Other" hi kehte hain taake wapas wahi dikhe
  Other: 'OTHER'
};
const MANUAL_TO_LABEL = { WALK_IN: 'Walk-in', REFERRAL: 'Referral', OFFICE_CALL: 'Office call', OTHER: 'Other' };

// Live lead row ko contact wale shape mein map karo
const mapLeadToContact = (lead) => ({
  id: lead.id,
  name: lead.contact?.name || 'Unknown caller',
  phone: lead.contact?.phone || '—',
  rawPhone: lead.contact?.phone || '',
  email: lead.contact?.email || '—',
  source: MANUAL_TO_LABEL[lead.manualSource] || 'Other',
  notes: lead.message || 'No notes added.',
  agent: lead.agent?.name || 'Unassigned',
  addedDate: lead.createdAt
    ? new Date(lead.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : ''
});

export default function ContactsPage() {
  const { authToken, account, can } = useApp();
  const canManage = can('leads.manage');
  const [liveContacts, setLiveContacts] = useState([]);
  const contacts = liveContacts;
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebounce(searchQuery, 300);
  const [selectedAgent, setSelectedAgent] = usePersistentState('contacts.agent', 'All');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [notice, setNotice] = useState(null);

  // Live mode state
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [members, setMembers] = useState([]);
  const [membersFailed, setMembersFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState('');
  const requestIdRef = useRef(0);
  const pageRef = useRef(1);
  const [contactTotal, setContactTotal] = useState(0);

  // Live mode: backend se manual leads (walk-in / referral / office call). append = "Load more"
  const loadContacts = useCallback(async (opts = {}) => {
    const append = Boolean(opts?.append);
    const reqId = ++requestIdRef.current;
    const page = append ? pageRef.current + 1 : 1;
    setLoading(true);
    setLoadError('');
    try {
      const res = await cmpConnectApi.listLeads(
        {
          kind: 'MANUAL',
          search: debouncedSearch.trim(),
          agentId: selectedAgent === 'All' ? '' : selectedAgent,
          page,
          limit: 100
        },
        authToken
      );
      if (reqId !== requestIdRef.current) return; // purana response ignore
      const rows = (res?.data || []).map(mapLeadToContact);
      if (append) {
        setLiveContacts((prev) => {
          const seen = new Set(prev.map((c) => c.id));
          return [...prev, ...rows.filter((c) => !seen.has(c.id))];
        });
      } else {
        setLiveContacts(rows);
      }
      pageRef.current = page;
      setContactTotal(Number(res?.pagination?.total ?? rows.length) || 0);
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      setLoadError(err?.message || 'Failed to load contacts.');
    } finally {
      if (reqId === requestIdRef.current) setLoading(false);
    }
  }, [authToken, debouncedSearch, selectedAgent]);

  useEffect(() => {
    loadContacts();
  }, [loadContacts]);

  // Live mode: agent dropdowns ke liye members (team.view nahi to filter hide)
  useEffect(() => {
    let cancelled = false;
    cmpConnectApi
      .listMembers({ status: 'ACTIVE', limit: 100 }, authToken)
      .then((res) => {
        if (cancelled) return;
        setMembers(res?.data || []);
        setMembersFailed(false);
      })
      .catch(() => {
        if (!cancelled) setMembersFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [authToken]);

  const [newLeadForm, setNewLeadForm] = useState({
    name: '',
    phone: '',
    email: '',
    source: 'Walk-in',
    agentId: '',
    notes: ''
  });

  const openModal = () => {
    // Live: agentId empty = current user (backend default), "Me (default)" option
    setModalError('');
    setIsModalOpen(true);
  };

  // Ek jaisa feedback: app ka toast (components/common/Feedback)
  const showNotice = (msg) => {
    if (!msg) return;
    (/could not|couldn|failed|error|unable|not allowed|invalid/i.test(String(msg)) ? toast.error : toast.success)(String(msg));
  };

  const resetForm = () =>
    setNewLeadForm({
      name: '',
      phone: '',
      email: '',
      source: 'Walk-in',
      agentId: '',
      notes: ''
    });

  const handleCreateLead = async (e) => {
    e.preventDefault();
    if (!newLeadForm.name.trim()) return;

    // Backend createLead
    {
      if (newLeadForm.name.trim().length < 2) {
        setModalError('Lead name must be at least 2 characters.');
        return;
      }
      if (!newLeadForm.phone.trim()) {
        setModalError('Phone number is required.');
        return;
      }
      setSaving(true);
      setModalError('');
      try {
        const res = await cmpConnectApi.createLead(
          {
            name: newLeadForm.name.trim(),
            phone: newLeadForm.phone.trim(),
            email: newLeadForm.email.trim() || undefined,
            message: newLeadForm.notes.trim() || undefined,
            manualSource: SOURCE_TO_MANUAL[newLeadForm.source] || 'OTHER',
            agentId: newLeadForm.agentId || undefined
          },
          authToken
        );
        const created = mapLeadToContact(res?.data || {});
        setLiveContacts((cs) => [created, ...cs]);
        setContactTotal((t) => t + 1);
        setIsModalOpen(false);
        resetForm();
        showNotice(`Contact ${created.name} added successfully.`);
      } catch (err) {
        setModalError(err?.message || 'Could not save the lead.');
      } finally {
        setSaving(false);
      }
    }
  };

  // Search/agent filter backend pe
  const filteredContacts = contacts;

  return (
    <div>
      {/* Title */}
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
          <h1 style={{ fontSize: '26px' }}>Contacts</h1>
          <p className="muted" style={{ margin: '6px 0 0', fontSize: '14px', maxWidth: '820px' }}>
            Walk-ins, referrals and calls to the office that didn’t come through a listing.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            className="btn btn-accent btn-sm"
            onClick={openModal}
          >
            <Plus size={16} />
            <span>New lead</span>
          </button>
        )}
      </div>

      {notice && (
        <div
          className="card"
          style={{
            padding: '12px 16px',
            marginBottom: '16px',
            background: 'var(--cmp-brand-subtle)',
            borderColor: 'var(--cmp-brand-border)',
            color: 'var(--cmp-brand)',
            fontSize: '13.5px',
            fontWeight: 600
          }}
        >
          {notice}
        </div>
      )}

      {/* Search and Filters */}
      <div className="row" style={{ gap: '10px', marginBottom: '16px', flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 320px', maxWidth: '340px' }}>
          <Search
            size={16}
            className="faint"
            style={{
              position: 'absolute',
              left: '12px',
              top: '50%',
              transform: 'translateY(-50%)',
              pointerEvents: 'none'
            }}
          />
          <input
            id="regular-search"
            placeholder="Search by lead name, phone number or email"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ paddingLeft: '36px', height: '40px', width: '100%', fontSize: '13px' }}
          />
        </div>

        {/* Agent filter: live mein member ids, permission nahi to hide */}
        {!membersFailed && (
          <div style={{ width: '200px' }}>
            <select
              value={selectedAgent}
              onChange={(e) => setSelectedAgent(e.target.value)}
              style={{ height: '40px', width: '100%', fontSize: '13px' }}
            >
              <option value="All">Any agent</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.fullName}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Content */}
      {loadError ? (
        <div className="card" style={{ padding: '24px', textAlign: 'center' }}>
          <p className="muted" style={{ margin: '0 0 12px', fontSize: '14px' }}>{loadError}</p>
          <button type="button" className="btn btn-outline btn-sm" onClick={loadContacts}>
            Retry
          </button>
        </div>
      ) : loading && liveContacts.length === 0 ? (
        <div className="card" style={{ padding: '8px 12px' }}><SkeletonTable rows={7} cols={5} label="Loading contacts" /></div>
      ) : filteredContacts.length === 0 ? (
        <div className="card" style={{ display: 'grid', placeItems: 'center', textAlign: 'center', padding: '56px 16px', gap: '14px' }}>
          <svg width="150" height="150" viewBox="0 0 170 170" aria-hidden="true">
            <circle cx="85" cy="85" r="82" fill="var(--cmp-surface-sunken)" />
            <g fill="var(--cmp-surface)" stroke="var(--cmp-text-faint)" strokeWidth="2.5">
              <rect x="52" y="44" width="36" height="82" />
              <rect x="88" y="62" width="30" height="64" />
              <rect x="34" y="84" width="18" height="42" />
              <path d="M60 56h6m8 0h6M96 64h6m6 0h4" />
              <path d="M60 68h6m8 0h6M96 76h6m6 0h4" />
              <path d="M60 80h6m8 0h6M96 88h6m6 0h4" />
            </g>
          </svg>
          <h2 style={{ fontSize: '20px', margin: 0 }}>Your leads live here</h2>
          <p className="muted" style={{ margin: 0, maxWidth: '520px', fontSize: '14px' }}>
            Add walk-ins, referrals and office calls so every enquiry is tracked in one place.
          </p>
          {canManage && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={openModal}
            >
              Add your first lead
            </button>
          )}
        </div>
      ) : (
        <div className="card table-scroll">
          <table className="data">
            <thead>
              <tr>
                <th>Contact</th>
                <th>Source</th>
                <th>Agent</th>
                <th>Requirement / Notes</th>
                <th>Added</th>
                <th style={{ textAlign: 'end' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredContacts.map((contact) => (
                <tr key={contact.id}>
                  <td style={{ minWidth: '220px' }}>
                    <span style={{ fontWeight: 600 }}>{contact.name}</span>
                    <span className="faint" style={{ display: 'block', fontSize: '12px' }}>
                      {contact.phone} · {contact.email}
                    </span>
                  </td>
                  <td>
                    <span className="badge badge-neutral">{contact.source}</span>
                  </td>
                  <td>{contact.agent}</td>
                  <td style={{ maxWidth: '300px', fontSize: '13px' }} className="muted">
                    {contact.notes}
                  </td>
                  <td className="muted" style={{ whiteSpace: 'nowrap' }}>
                    {contact.addedDate}
                  </td>
                  <td>
                    {/* Live: phone ho tabhi call/whatsapp */}
                    {contact.rawPhone && (
                    <div className="row" style={{ gap: '6px', justifyContent: 'flex-end' }}>
                      <a href={`tel:${contact.phone}`} className="btn btn-outline btn-sm">
                        Call
                      </a>
                      <a
                        href={`https://wa.me/${contact.phone.replace(/[^0-9]/g, '')}`}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-ghost btn-sm"
                      >
                        WhatsApp
                      </a>
                    </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {contactTotal > liveContacts.length && (
            <div className="row" style={{ justifyContent: 'center', gap: 12, padding: '14px', flexWrap: 'wrap' }}>
              <span className="muted" style={{ fontSize: 13 }}>
                Showing {liveContacts.length.toLocaleString('en-US')} of {contactTotal.toLocaleString('en-US')} contacts
              </span>
              <button type="button" className="btn btn-outline btn-sm" disabled={loading} onClick={() => loadContacts({ append: true })}>
                {loading ? 'Loading…' : 'Load more'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* New Lead Modal */}
      {isModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.5)',
            zIndex: 1000,
            display: 'grid',
            placeItems: 'center',
            padding: '16px'
          }}
          onClick={() => setIsModalOpen(false)}
        >
          <div
            className="card"
            style={{
              maxWidth: '520px',
              width: '100%',
              padding: '24px',
              background: 'var(--cmp-surface)'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: '16px' }}>
              <h2 style={{ fontSize: '18px', margin: 0 }}>Add New Lead</h2>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setIsModalOpen(false)}
                style={{ padding: '4px' }}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateLead} style={{ display: 'grid', gap: '14px' }}>
              <div>
                <label>Lead name *</label>
                <input
                  required
                  placeholder="e.g. Tariq Mansoor"
                  value={newLeadForm.name}
                  onChange={(e) => setNewLeadForm({ ...newLeadForm, name: e.target.value })}
                  style={{ width: '100%', height: '38px', fontSize: '13.5px' }}
                />
              </div>

              <div className="field-row">
                <div>
                  <label>Phone number *</label>
                  <input
                    placeholder="+971 50 000 0000"
                    value={newLeadForm.phone}
                    onChange={(e) => setNewLeadForm({ ...newLeadForm, phone: e.target.value })}
                    style={{ width: '100%', height: '38px', fontSize: '13.5px' }}
                  />
                </div>
                <div>
                  <label>Email address</label>
                  <input
                    type="email"
                    placeholder="name@example.ae"
                    value={newLeadForm.email}
                    onChange={(e) => setNewLeadForm({ ...newLeadForm, email: e.target.value })}
                    style={{ width: '100%', height: '38px', fontSize: '13.5px' }}
                  />
                </div>
              </div>

              <div className="field-row">
                <div>
                  <label>Lead source</label>
                  <select
                    value={newLeadForm.source}
                    onChange={(e) => setNewLeadForm({ ...newLeadForm, source: e.target.value })}
                    style={{ width: '100%', height: '38px', fontSize: '13.5px' }}
                  >
                    <option value="Walk-in">Walk-in</option>
                    <option value="Referral">Referral</option>
                    <option value="Office call">Office call</option>
                    <option value="Other">Other (website, social…)</option>
                  </select>
                </div>
                <div>
                  <label>Assigned agent</label>
                  {/* Member ids; empty = backend current user assign karega */}
                  {(
                    <select
                      value={newLeadForm.agentId}
                      onChange={(e) => setNewLeadForm({ ...newLeadForm, agentId: e.target.value })}
                      style={{ width: '100%', height: '38px', fontSize: '13.5px' }}
                    >
                      <option value="">Me (default)</option>
                      {members
                        .filter((m) => m.id !== account?.id)
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.fullName}
                          </option>
                        ))}
                    </select>
                  )}
                </div>
              </div>

              <div>
                <label>Notes / Requirements</label>
                <textarea
                  rows={3}
                  placeholder="Budget, communities of interest, bedrooms, timing..."
                  value={newLeadForm.notes}
                  onChange={(e) => setNewLeadForm({ ...newLeadForm, notes: e.target.value })}
                  style={{ width: '100%', fontSize: '13.5px' }}
                />
              </div>

              {modalError && (
                <p role="alert" style={{ color: 'var(--cmp-danger, #c0392b)', fontSize: '13px', margin: 0 }}>
                  {modalError}
                </p>
              )}

              <div className="row" style={{ gap: '8px', justifyContent: 'flex-end', marginTop: '10px' }}>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setIsModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Saving…' : 'Save contact'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
