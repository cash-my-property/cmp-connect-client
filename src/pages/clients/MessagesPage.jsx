import React, { useCallback, useEffect, useRef, useState } from 'react';
import usePersistentState from '../../hooks/usePersistentState';
import { Skel, SkeletonList } from '../../components/common/Skeleton';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Loader2, Mail, MessageSquare, Phone, RefreshCw, RotateCcw, Search, Send } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { cmpConnectApi } from '../../services/cmpConnectApi';
import { RT_RESYNC, useRealtime } from '../../services/realtime';
import './messages.css';

// Messages — buyer (website/app) ne listing par message bheja → thread; agent yahan reply karta hai.
//   GET /messages (inbox) · GET /messages/:id (thread, khulte hi read) · POST /messages/:id/reply
//   PATCH /messages/:id/assign (leads.manage) · POST /messages/:id/close|reopen
// Owner/manager ko poori company ka inbox, baqi ko sirf apni threads (backend scope).

const FILTERS = [
  { key: 'OPEN', label: 'Open' },
  { key: 'UNREAD', label: 'Unread' },
  { key: 'CLOSED', label: 'Closed' }
];
const LIST_POLL_MS = 30000;
const THREAD_POLL_MS = 15000;

// Quick replies — sirf input mein bharte hain, bhejna agent khud karta hai
const QUICK_REPLIES = [
  'Yes, it is still available.',
  'When would you like to view it?',
  'Can I send you similar properties?',
  'I will send the floor plan shortly.'
];

// "14:05" aaj, "Mon" is hafte, warna "3 Dec"
function shortTime(d) {
  if (!d) return '';
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return '';
  const now = new Date();
  if (x.toDateString() === now.toDateString()) return x.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (now - x < 6 * 864e5) return x.toLocaleDateString('en-GB', { weekday: 'short' });
  return x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
const fullTime = (d) => (d ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const buyerName = (c) => c?.buyer?.name || 'Buyer';
const notifyChanged = () => window.dispatchEvent(new Event('cmp:messages-changed'));

export default function MessagesPage() {
  const { id: routeId } = useParams();
  const navigate = useNavigate();
  const { can, authToken } = useApp();
  const canAssign = can('leads.manage');

  // ── Inbox ──
  const [filter, setFilter] = usePersistentState('messages.filter', 'OPEN');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [list, setList] = useState({ loading: true, error: '', rows: [], counts: null });
  const listSeq = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setQuery(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  const loadList = useCallback(async ({ quiet = false } = {}) => {
    const seq = ++listSeq.current;
    if (!quiet) setList((s) => ({ ...s, loading: true, error: '' }));
    try {
      const params = { search: query, limit: 50, ...(filter === 'UNREAD' ? { unread: 1 } : { status: filter }) };
      const res = await cmpConnectApi.listConversations(params, { _silent: true });
      if (seq !== listSeq.current) return;
      setList({ loading: false, error: '', rows: Array.isArray(res?.data) ? res.data : [], counts: res?.counts || null });
    } catch (err) {
      if (seq !== listSeq.current) return;
      setList((s) => ({ ...s, loading: false, error: quiet ? s.error : err?.message || 'Could not load messages.' }));
    }
  }, [filter, query]);

  useEffect(() => { loadList(); }, [loadList]);
  useEffect(() => {
    const tick = () => { if (document.visibilityState === 'visible') loadList({ quiet: true }); };
    const t = setInterval(tick, LIST_POLL_MS);
    return () => clearInterval(t);
  }, [loadList]);

  // ── Thread ──
  const [thread, setThread] = useState({ loading: false, error: '', data: null, messages: [], pagination: null });
  const [olderBusy, setOlderBusy] = useState(false);
  const bodyRef = useRef(null);
  const stickBottom = useRef(true);

  // Sirf abhi khule thread ka jawab lagao — A ka der se aaya jawab B ke route par na dikhe
  // (reply routeId par jata hai, to galat buyer dikh kar galat ko jawab chala jata)
  const openThreadRef = useRef(null);
  const threadReqRef = useRef(0);
  const loadThread = useCallback(async (id, { quiet = false } = {}) => {
    if (!id) return;
    openThreadRef.current = String(id);
    const reqId = ++threadReqRef.current;
    const stale = () => reqId !== threadReqRef.current || openThreadRef.current !== String(id);
    if (!quiet) setThread({ loading: true, error: '', data: null, messages: [], pagination: null });
    try {
      const res = await cmpConnectApi.getConversation(id, { limit: 50 }, { _silent: true });
      if (stale()) return;
      const d = res?.data || null;
      setThread((s) => {
        // Poll par purane (load earlier) messages na khoen
        const fresh = Array.isArray(d?.messages) ? d.messages : [];
        const older = quiet ? s.messages.filter((m) => !fresh.some((f) => f.id === m.id) && (!fresh[0] || new Date(m.at) < new Date(fresh[0].at))) : [];
        return { loading: false, error: '', data: d, messages: [...older, ...fresh], pagination: quiet && s.pagination?.page > 1 ? s.pagination : d?.pagination || null };
      });
      // Khul gaya → is thread ke unread khatam
      setList((s) => ({ ...s, rows: s.rows.map((r) => (r.id === id ? { ...r, unread: 0 } : r)) }));
      notifyChanged();
    } catch (err) {
      if (stale()) return;
      const failed = { loading: false, error: err?.status === 404 ? 'This conversation was not found, or it is assigned to someone else.' : err?.message || 'Could not open the conversation.', data: null, messages: [], pagination: null };
      // Chupka load ne pehla (poora) load purana kar diya ho aur thread abhi khula hi na ho → error dikhao, spinner par na atke
      if (!quiet) setThread(failed);
      else setThread((s) => (s.loading || !s.data ? failed : s));
    }
  }, []);

  useEffect(() => {
    stickBottom.current = true;
    if (routeId) loadThread(routeId);
    else setThread({ loading: false, error: '', data: null, messages: [], pagination: null });
  }, [routeId, loadThread]);
  useEffect(() => {
    if (!routeId) return undefined;
    const tick = () => { if (document.visibilityState === 'visible') loadThread(routeId, { quiet: true }); };
    const t = setInterval(tick, THREAD_POLL_MS);
    return () => clearInterval(t);
  }, [routeId, loadThread]);

  // ── Real-time (socket) — polling upar fallback hai ──
  useRealtime('message:new', (p) => {
    if (!p?.conversationId) return;
    if (String(p.conversationId) === String(routeId)) {
      // Khula thread: foran dikhao; buyer ka ho to GET se read bhi ho jaye
      if (p.message?.id) setThread((s) => (s.messages.some((m) => m.id === p.message.id) ? s : { ...s, messages: [...s.messages, p.message] }));
      if (p.by === 'BUYER' || p.message?.by === 'BUYER') loadThread(routeId, { quiet: true });
    }
    loadList({ quiet: true });
  });
  // Buyer ne parh liya → hamare messages par "Seen"
  useRealtime('message:read', (p) => {
    if (!p?.conversationId || String(p.conversationId) !== String(routeId) || p.by !== 'BUYER') return;
    setThread((s) => ({ ...s, messages: s.messages.map((m) => (m.by === 'AGENT' ? { ...m, read: true } : m)) }));
  });
  // Close / reopen / assign kisi aur ne kiya
  useRealtime('conversation:updated', (p) => {
    if (!p?.id) return;
    const patch = (r) => ({ ...r, ...(p.status && { status: p.status }), ...('agent' in p && { agent: p.agent }), ...(p.unread != null && { unread: p.unread }) });
    setList((s) => ({ ...s, rows: s.rows.map((r) => (String(r.id) === String(p.id) ? patch(r) : r)) }));
    if (String(p.id) === String(routeId)) setThread((s) => (s.data ? { ...s, data: patch(s.data) } : s));
    loadList({ quiet: true });
  });
  useRealtime(RT_RESYNC, () => { loadList({ quiet: true }); if (routeId) loadThread(routeId, { quiet: true }); });

  // Naye message par neeche scroll (agar user upar purane nahi parh raha)
  useEffect(() => {
    const el = bodyRef.current;
    if (el && stickBottom.current) el.scrollTop = el.scrollHeight;
  }, [thread.messages.length, routeId]);
  const onBodyScroll = () => {
    const el = bodyRef.current;
    if (el) stickBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
  };

  const loadOlder = async () => {
    const p = thread.pagination;
    if (!p || !routeId) return;
    setOlderBusy(true);
    try {
      const res = await cmpConnectApi.getConversation(routeId, { limit: p.limit || 50, page: (p.page || 1) + 1 }, { _silent: true });
      if (openThreadRef.current !== String(routeId)) return; // beech mein doosra thread khul gaya
      const older = Array.isArray(res?.data?.messages) ? res.data.messages : [];
      stickBottom.current = false;
      setThread((s) => ({ ...s, messages: [...older.filter((m) => !s.messages.some((x) => x.id === m.id)), ...s.messages], pagination: res?.data?.pagination || s.pagination }));
    } catch { /* agli dafa */ }
    finally { setOlderBusy(false); }
  };

  // ── Reply / assign / close ──
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [actionBusy, setActionBusy] = useState('');
  const [actionError, setActionError] = useState('');
  useEffect(() => { setText(''); setActionError(''); }, [routeId]);

  const send = async (e) => {
    e?.preventDefault();
    const clean = text.trim();
    if (!clean || !routeId || sending) return;
    setSending(true); setActionError('');
    try {
      const res = await cmpConnectApi.replyConversation(routeId, clean, { _silent: true });
      const m = res?.data?.message;
      stickBottom.current = true;
      // Socket 'message:new' pehle aa chuka ho to dobara mat jodo
      if (m) setThread((s) => (m.id && s.messages.some((x) => x.id === m.id) ? s : { ...s, messages: [...s.messages, m] }));
      setText('');
      setList((s) => ({ ...s, rows: s.rows.map((r) => (r.id === routeId ? { ...r, lastMessage: { text: clean, by: 'AGENT', at: m?.at || new Date().toISOString() } } : r)) }));
    } catch (err) {
      setActionError(err?.message || 'Could not send the message.');
    } finally {
      setSending(false);
    }
  };

  const setStatus = async (action) => {
    if (!routeId) return;
    setActionBusy(action); setActionError('');
    try {
      await cmpConnectApi.setConversationStatus(routeId, action, { _silent: true });
      const status = action === 'close' ? 'CLOSED' : 'OPEN';
      setThread((s) => ({ ...s, data: s.data ? { ...s.data, status } : s.data }));
      loadList({ quiet: true });
    } catch (err) {
      setActionError(err?.message || 'Could not update the conversation.');
    } finally {
      setActionBusy('');
    }
  };

  // Assign: team members (leads.manage wale hi dekhte hain)
  const [members, setMembers] = useState([]);
  useEffect(() => {
    if (!canAssign) return undefined;
    let alive = true;
    cmpConnectApi.listMembers({ status: 'ACTIVE', limit: 100 }, authToken)
      .then((res) => { if (alive) setMembers(Array.isArray(res?.data) ? res.data : []); })
      .catch(() => {});
    return () => { alive = false; };
  }, [canAssign, authToken]);

  const assign = async (agentId) => {
    if (!routeId || !agentId) return;
    setActionBusy('assign'); setActionError('');
    try {
      const res = await cmpConnectApi.assignConversation(routeId, agentId, { _silent: true });
      const agent = res?.data?.agent || null;
      setThread((s) => ({ ...s, data: s.data ? { ...s.data, agent } : s.data }));
      setList((s) => ({ ...s, rows: s.rows.map((r) => (r.id === routeId ? { ...r, agent } : r)) }));
    } catch (err) {
      setActionError(err?.message || 'Could not assign the conversation.');
    } finally {
      setActionBusy('');
    }
  };

  const open = (id) => navigate(`/clients/messages/${id}`);
  const c = thread.data;
  const closed = c?.status === 'CLOSED';
  const phone = c?.buyer?.mobile ? String(c.buyer.mobile) : '';
  const digits = phone.replace(/[^0-9]/g, '');
  const counts = list.counts;
  const countOf = (k) => (counts ? (k === 'UNREAD' ? counts.unreadThreads : counts[k]) : null);
  const memberId = (m) => String(m.id || m._id);
  const memberName = (m) => m.fullName || m.name || m.email || 'Team member';

  return (
    <div>
      <div style={{ marginBottom: '20px' }}>
        <h1 style={{ fontSize: '26px' }}>Messages</h1>
        <p className="muted" style={{ margin: '6px 0 0', fontSize: '14px' }}>
          Chats with buyers and tenants about your listings, newest first. Buyers get your reply in the CMP app and on the website.
        </p>
      </div>

      <div className={`card msg-grid${routeId ? ' has-thread' : ''}`}>
        {/* Inbox */}
        <div className="msg-list">
          <div className="msg-list-head">
            <div className="msg-search">
              <Search size={14} className="faint" />
              <input
                placeholder="Search buyer, reference or message"
                aria-label="Search conversations"
                style={{ paddingLeft: '32px' }}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="msg-filters" role="tablist" aria-label="Conversation filter">
              {FILTERS.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  role="tab"
                  aria-selected={filter === f.key}
                  className={`chip${filter === f.key ? ' active' : ''}`}
                  onClick={() => setFilter(f.key)}
                >
                  {f.label}{countOf(f.key) != null ? ` (${countOf(f.key)})` : ''}
                </button>
              ))}
            </div>
          </div>

          {list.loading && !list.rows.length ? (
            <SkeletonList rows={6} label="Loading conversations" style={{ padding: '14px' }} />
          ) : list.error ? (
            <div style={{ padding: '28px 16px', textAlign: 'center' }}>
              <p className="muted" style={{ margin: 0, fontSize: '13.5px' }}>{list.error}</p>
              <button type="button" className="btn btn-outline btn-sm" style={{ marginTop: 10 }} onClick={() => loadList()}>
                <RefreshCw size={14} /> Try again
              </button>
            </div>
          ) : list.rows.length === 0 ? (
            <div style={{ padding: '36px 16px', textAlign: 'center' }}>
              <p className="muted" style={{ margin: 0, fontSize: '13.5px', fontWeight: 600 }}>No conversations</p>
              <p className="faint" style={{ margin: '4px 0 0', fontSize: '12px' }}>
                {query ? 'Nothing matches your search.' : filter === 'UNREAD' ? 'You are all caught up.' : filter === 'CLOSED' ? 'No closed chats.' : 'When a buyer messages you about a listing, the chat appears here.'}
              </p>
              {query ? (
                <button type="button" className="btn btn-outline btn-sm" style={{ marginTop: 10 }} onClick={() => setSearch('')}>Clear search</button>
              ) : filter === 'OPEN' && (
                <Link to="/properties" className="btn btn-outline btn-sm" style={{ marginTop: 10 }}>See your live listings</Link>
              )}
            </div>
          ) : (
            <ul className="msg-items">
              {list.rows.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    className={`msg-item${r.unread > 0 ? ' unread' : ''}`}
                    aria-current={r.id === routeId}
                    onClick={() => open(r.id)}
                  >
                    <span className="msg-item-top">
                      <span className="msg-item-name">{buyerName(r)}</span>
                      <span className="msg-time">{shortTime(r.lastMessage?.at || r.updatedAt)}</span>
                    </span>
                    <span className="msg-item-ref">
                      {[r.listing?.ref, r.listing?.title].filter(Boolean).join(' · ')}
                      {canAssign && r.agent?.name ? ` · ${r.agent.name}` : ''}
                    </span>
                    <span className="msg-item-bottom">
                      <span className="msg-item-last">
                        {r.lastMessage?.by === 'AGENT' ? 'You: ' : ''}{r.lastMessage?.text || ''}
                      </span>
                      {r.unread > 0 && (
                        <span className="badge badge-accent" style={{ minWidth: '20px', justifyContent: 'center' }}>{r.unread}</span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Thread */}
        <div className="msg-thread">
          {!routeId ? (
            <div className="msg-empty">
              <div>
                <div className="msg-empty-icon"><MessageSquare size={26} /></div>
                <h3 style={{ margin: 0, fontSize: '17px' }}>No conversation selected</h3>
                <p className="muted" style={{ margin: '8px 0 0', fontSize: '13.5px', maxWidth: '340px' }}>
                  Pick a chat on the left. Buyer messages about your live listings appear here.
                </p>
              </div>
            </div>
          ) : thread.loading ? (
            <div style={{ padding: 18, display: 'grid', gap: 18 }}>
              <SkeletonList rows={1} action label="Loading conversation" />
              <div style={{ display: 'grid', gap: 12 }} aria-hidden="true">
                <Skel height={44} width="55%" style={{ borderRadius: 14 }} />
                <Skel height={44} width="45%" style={{ borderRadius: 14, justifySelf: 'end' }} />
                <Skel height={60} width="60%" style={{ borderRadius: 14 }} />
                <Skel height={44} width="40%" style={{ borderRadius: 14, justifySelf: 'end' }} />
              </div>
            </div>
          ) : thread.error ? (
            <div className="msg-empty">
              <div>
                <p className="muted" style={{ margin: 0 }}>{thread.error}</p>
                <Link to="/clients/messages" className="btn btn-outline btn-sm" style={{ marginTop: 12 }}>Back to messages</Link>
              </div>
            </div>
          ) : c && (
            <>
              <div className="msg-thread-head">
                <div className="msg-who">
                  <button type="button" className="btn btn-ghost btn-sm msg-back" onClick={() => navigate('/clients/messages')} style={{ marginBottom: 6 }}>
                    <ArrowLeft size={14} /> All messages
                  </button>
                  <p style={{ margin: 0, fontWeight: 700, fontSize: '15px' }}>
                    {buyerName(c)}
                    {closed && <span className="badge badge-neutral" style={{ marginInlineStart: '8px' }}>Closed</span>}
                  </p>
                  <p className="muted" style={{ margin: '3px 0 0', fontSize: '13px' }}>
                    {c.listing?.id ? (
                      <Link to={`/properties/${c.listing.id}/edit`}>{[c.listing.ref, c.listing.title].filter(Boolean).join(' · ')}</Link>
                    ) : [c.listing?.ref, c.listing?.title].filter(Boolean).join(' · ')}
                    {c.listing?.status && c.listing.status !== 'LIVE' ? ` (${String(c.listing.status).toLowerCase()})` : ''}
                  </p>
                  {(c.buyer?.email || phone) && (
                    <p className="faint" style={{ margin: '3px 0 0', fontSize: '12px' }}>{[phone, c.buyer?.email].filter(Boolean).join(' · ')}</p>
                  )}
                </div>
                <div className="msg-actions">
                  {phone && (
                    <a href={`tel:${phone}`} className="btn btn-outline btn-sm"><Phone size={14} /><span>Call</span></a>
                  )}
                  {digits && (
                    <a
                      href={`https://wa.me/${digits}?text=${encodeURIComponent(`Hi ${buyerName(c)}, about ${c.listing?.ref || 'your enquiry'}`)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-outline btn-sm"
                    >
                      <MessageSquare size={14} /><span>WhatsApp</span>
                    </a>
                  )}
                  {c.buyer?.email && (
                    <a href={`mailto:${c.buyer.email}`} className="btn btn-outline btn-sm"><Mail size={14} /><span>Email</span></a>
                  )}
                  {canAssign && members.length > 0 && (
                    <select
                      aria-label="Assigned to"
                      value={c.agent?.id ? String(c.agent.id) : ''}
                      onChange={(e) => assign(e.target.value)}
                      disabled={actionBusy === 'assign'}
                    >
                      {!c.agent?.id && <option value="">Not assigned</option>}
                      {c.agent?.id && !members.some((m) => memberId(m) === String(c.agent.id)) && (
                        <option value={String(c.agent.id)}>{c.agent.name || 'Team member'}</option>
                      )}
                      {members.map((m) => <option key={memberId(m)} value={memberId(m)}>{memberName(m)}</option>)}
                    </select>
                  )}
                  {closed ? (
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => setStatus('reopen')} disabled={!!actionBusy}>
                      {actionBusy === 'reopen' ? <Loader2 size={14} className="msg-spin" /> : <RotateCcw size={14} />} Reopen
                    </button>
                  ) : (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setStatus('close')} disabled={!!actionBusy}>
                      {actionBusy === 'close' ? <Loader2 size={14} className="msg-spin" /> : <CheckCircle2 size={14} />} Close
                    </button>
                  )}
                </div>
              </div>

              <div className="msg-body" ref={bodyRef} onScroll={onBodyScroll}>
                {thread.pagination && thread.messages.length < (thread.pagination.total || 0) && (
                  <button type="button" className="btn btn-ghost btn-sm" style={{ justifySelf: 'center' }} onClick={loadOlder} disabled={olderBusy}>
                    {olderBusy && <Loader2 size={14} className="msg-spin" />} Load earlier messages
                  </button>
                )}
                {thread.messages.length === 0 && <p className="faint" style={{ margin: 0, textAlign: 'center', fontSize: 13 }}>No messages yet.</p>}
                {thread.messages.map((m) => {
                  const mine = m.by === 'AGENT';
                  return (
                    <div key={m.id} className={`msg-bubble ${mine ? 'agent' : 'buyer'}`}>
                      <p>{m.text}</p>
                      <p className="msg-meta">{fullTime(m.at)}{mine && m.read ? ' · Seen' : ''}</p>
                    </div>
                  );
                })}
              </div>

              <div className="msg-compose">
                {actionError && <p style={{ margin: '0 0 8px', fontSize: 13, color: 'var(--cmp-danger)' }} role="alert">{actionError}</p>}
                {closed ? (
                  <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                    This chat is closed. Reopen it to reply. If the buyer writes again, it reopens by itself.
                  </p>
                ) : (
                  <>
                    <div className="row" style={{ gap: '6px', flexWrap: 'wrap', marginBottom: '10px' }}>
                      {QUICK_REPLIES.map((q) => (
                        <button key={q} type="button" className="chip" onClick={() => setText(q)}>{q}</button>
                      ))}
                    </div>
                    <form onSubmit={send}>
                      <textarea
                        rows={1}
                        placeholder={`Reply to ${buyerName(c)}…`}
                        aria-label="Message"
                        value={text}
                        maxLength={2000}
                        onChange={(e) => setText(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) send(e); }}
                      />
                      <button type="submit" className="btn btn-primary" disabled={!text.trim() || sending}>
                        {sending ? <Loader2 size={15} className="msg-spin" /> : <Send size={15} />}
                        <span>Send</span>
                      </button>
                    </form>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
