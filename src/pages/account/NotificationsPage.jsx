import React, { useState, useEffect, useCallback, useRef } from 'react';
import { toast } from '../../components/common/Feedback';
import { SkeletonList } from '../../components/common/Skeleton';
import { useNavigate } from 'react-router-dom';
import { RefreshCw, CheckCheck } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { RT_RESYNC, useRealtime } from '../../services/realtime';
import cmpConnectApi from '../../services/cmpConnectApi';

const LIVE_PAGE_LIMIT = 50;

// CRM ke route prefixes — server ka data.url website path bhi ho sakta hai (/real-time-offers/..), wo yahan nahi khulega
const CRM_PREFIXES = ['/rto', '/properties', '/clients', '/messages', '/billing', '/pricing', '/developer', '/transactions', '/growth', '/wallet', '/team', '/members', '/account', '/help', '/activity'];
const isCrmPath = (url) =>
  typeof url === 'string' && CRM_PREFIXES.some((p) => url === p || url.startsWith(`${p}/`) || url.startsWith(`${p}?`));

// type prefix → category label + fallback route
const TYPE_MAP = [
  { prefix: 'LEAD', category: 'Leads', link: '/clients/enquiries' },
  { prefix: 'MESSAGE', category: 'Messages', link: '/clients/messages' },
  { prefix: 'RTO', category: 'Real Time Offer', link: '/rto/offers' },
  { prefix: 'LISTING', category: 'Listings', link: '/properties' },
  { prefix: 'TRANSACTION', category: 'Transactions', link: '/transactions' },
  { prefix: 'TEAM', category: 'Team', link: '/team/members' },
  { prefix: 'MEMBER', category: 'Team', link: '/team/members' },
  { prefix: 'CREDIT', category: 'Billing', link: '/wallet' },
  { prefix: 'BILLING', category: 'Billing', link: '/billing' },
  { prefix: 'CONTRACT', category: 'Billing', link: '/wallet/contract' },
  { prefix: 'PROJECT', category: 'Listings', link: '/developer/projects' },
  { prefix: 'SPOTLIGHT', category: 'Listings', link: '/growth/spotlight' }
];

const formatNotifDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}, ${d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}`;
};

// Backend row → page ka item shape
const mapLiveNotification = (n) => {
  const type = String(n?.type || '').toUpperCase();
  const hit = TYPE_MAP.find((t) => type.startsWith(t.prefix));
  const url = n?.data?.url;
  return {
    id: n.id,
    category: hit?.category || 'General',
    dateTime: formatNotifDate(n.at),
    title: n.title || 'Notification',
    description: n.body || '',
    link: isCrmPath(url) ? url : hit?.link || null,
    unread: !n.read
  };
};

// Live prefs: 7 categories × 2 channels (bell row hamesha aati hai; ye sirf push / email band karte hain)
const PREF_CATEGORIES = [
  { key: 'leads', label: 'Leads & enquiries', hint: 'New enquiries and lead updates.' },
  { key: 'rto', label: 'Real Time Offer', hint: 'Real-Time Offer starts, new offers and results.' },
  { key: 'listings', label: 'Listings', hint: 'Verification, permits and listing status.' },
  { key: 'transactions', label: 'Transactions', hint: 'Deals and payments on your listings.' },
  { key: 'team', label: 'Team', hint: 'Invites, verification and member changes.' },
  { key: 'messages', label: 'Messages', hint: 'New chat messages from buyers about your listings.' },
  { key: 'billing', label: 'Billing & credits', hint: 'Payments, plan and top-up requests, credits added, low or expiring.' }
];
const PREF_CHANNELS = ['push', 'email'];

// missing key = true (backend {} bhi bhej sakta hai)
const normalisePrefs = (raw) => {
  const out = {};
  PREF_CHANNELS.forEach((ch) => {
    out[ch] = {};
    PREF_CATEGORIES.forEach(({ key }) => {
      out[ch][key] = raw?.[ch]?.[key] !== false;
    });
  });
  return out;
};

export default function NotificationsPage() {
  const { authToken } = useApp();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('inbox'); // 'inbox' | 'preferences'
  const [notice, setNotice] = useState(null);

  // Live inbox state
  const [liveItems, setLiveItems] = useState([]);
  const [liveUnread, setLiveUnread] = useState(0);
  const [livePage, setLivePage] = useState(1);
  const [livePages, setLivePages] = useState(1);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState(null);

  // Live prefs state
  const [livePrefs, setLivePrefs] = useState(() => normalisePrefs({}));
  const [prefsLoading, setPrefsLoading] = useState(false);
  const [prefsSaving, setPrefsSaving] = useState(false);
  const [prefsError, setPrefsError] = useState(null);

  const notifications = liveItems;

  // page=1 → replace, warna append (Load more). { merge: true } (real-time) → naye upar jorro, baaki loaded pages rakho.
  // replaceGen: replace ke baad koi purana append/merge jawab na lage; reqSeq: loading sirf aakhri request band kare.
  const replaceGenRef = useRef(0);
  const reqSeqRef = useRef(0);
  const loadLive = useCallback(async (page = 1, { merge = false } = {}) => {
    if (!authToken) return;
    const replace = page === 1 && !merge;
    if (replace) replaceGenRef.current += 1;
    const gen = replaceGenRef.current;
    const seq = ++reqSeqRef.current;
    setLiveLoading(true);
    setLiveError(null);
    const dedupe = (list) => { const seen = new Set(); return list.filter((n) => (seen.has(n.id) ? false : seen.add(n.id))); };
    try {
      const res = await cmpConnectApi.listNotifications({ page, limit: LIVE_PAGE_LIMIT }, authToken);
      if (gen !== replaceGenRef.current) return; // beech mein poori list dobara aa gayi
      const rows = (Array.isArray(res?.data) ? res.data : []).map(mapLiveNotification);
      setLiveUnread(Number(res?.unread) || 0);
      if (replace) {
        setLiveItems(dedupe(rows));
        setLivePage(1);
        setLivePages(Number(res?.pagination?.pages) || 1);
      } else if (merge) {
        // Naye items upar; pehle se loaded pages wahi rahen (livePage nahi badalta)
        setLiveItems((prev) => dedupe([...rows, ...prev]));
        setLivePages((p) => Math.max(p, Number(res?.pagination?.pages) || 1));
      } else {
        setLiveItems((prev) => dedupe([...prev, ...rows]));
        setLivePage((p) => Math.max(p, Number(res?.pagination?.page) || page));
        setLivePages(Number(res?.pagination?.pages) || 1);
      }
    } catch (err) {
      if (gen !== replaceGenRef.current) return;
      setLiveError(err?.message || 'Could not load notifications.');
    } finally {
      if (seq === reqSeqRef.current) setLiveLoading(false);
    }
  }, [authToken]);

  useEffect(() => {
    loadLive(1);
  }, [loadLive]);
  // Real-time: nayi notification / reconnect → pehla page dobara
  useRealtime('notification:new', () => loadLive(1, { merge: true }));
  useRealtime(RT_RESYNC, () => loadLive(1));

  // Prefs tab khule tab load karo (live only)
  useEffect(() => {
    if (!authToken || activeTab !== 'preferences') return undefined;
    let cancelled = false;
    setPrefsLoading(true);
    setPrefsError(null);
    cmpConnectApi.getNotificationPreferences(authToken)
      .then((res) => {
        if (!cancelled) setLivePrefs(normalisePrefs(res?.data));
      })
      .catch((err) => {
        if (!cancelled) setPrefsError(err?.message || 'Could not load preferences.');
      })
      .finally(() => {
        if (!cancelled) setPrefsLoading(false);
      });
    return () => { cancelled = true; };
  }, [authToken, activeTab]);

  // Ek jaisa feedback: app ka toast (components/common/Feedback)
  const showNotice = (msg) => {
    if (!msg) return;
    (/could not|couldn|failed|error|unable|not allowed|invalid/i.test(String(msg)) ? toast.error : toast.success)(String(msg));
  };

  const handleMarkAllRead = async () => {
    const snapshot = liveItems;
    const prevUnread = liveUnread;
    setLiveItems((prev) => prev.map((n) => ({ ...n, unread: false })));
    setLiveUnread(0);
    try {
      await cmpConnectApi.markAllNotificationsRead(authToken);
      window.dispatchEvent(new Event('cmp:notifications-changed'));
      showNotice('All notifications marked as read.');
    } catch (err) {
      setLiveItems(snapshot);
      setLiveUnread(prevUnread);
      showNotice(err?.message || 'Could not mark notifications as read.');
    }
  };

  const handleRefresh = async () => {
    await loadLive(1);
  };

  // Live click: optimistic read, phir link ho to navigate
  const handleLiveClick = (item) => {
    if (item.unread) {
      setLiveItems((prev) => prev.map((n) => (n.id === item.id ? { ...n, unread: false } : n)));
      setLiveUnread((c) => Math.max(0, c - 1));
      cmpConnectApi.markNotificationRead(item.id, authToken)
        .then(() => window.dispatchEvent(new Event('cmp:notifications-changed')))
        .catch(() => {
          setLiveItems((prev) => prev.map((n) => (n.id === item.id ? { ...n, unread: true } : n)));
          setLiveUnread((c) => c + 1);
        });
    }
    if (item.link) navigate(item.link);
  };

  const toggleLivePref = (channel, key, value) => {
    setLivePrefs((prev) => ({ ...prev, [channel]: { ...prev[channel], [key]: value } }));
  };

  const handleSaveLivePrefs = async () => {
    setPrefsSaving(true);
    setPrefsError(null);
    try {
      const res = await cmpConnectApi.setNotificationPreferences(
        { push: livePrefs.push, email: livePrefs.email },
        authToken
      );
      if (res?.data) setLivePrefs(normalisePrefs(res.data));
      showNotice(res?.message || 'Preferences saved.');
    } catch (err) {
      setPrefsError(err?.message || 'Could not save preferences.');
    } finally {
      setPrefsSaving(false);
    }
  };

  const unreadCount = liveUnread;

  // Ek row ka andar wala content
  const renderItemBody = (item) => (
    <>
      <p className="muted" style={{ margin: 0, fontSize: '12px' }}>
        {item.dateTime} · {item.category}
        {item.unread && (
          <span
            aria-label="Unread"
            style={{
              display: 'inline-block',
              width: '7px',
              height: '7px',
              borderRadius: '50%',
              background: 'var(--cmp-accent)',
              marginInlineStart: '6px',
              verticalAlign: 'middle'
            }}
          />
        )}
      </p>
      <p style={{ margin: '4px 0 0', fontWeight: 700, fontSize: '14.5px' }}>
        {item.title}
      </p>
      {item.description && (
        <p style={{ margin: '2px 0 0', fontSize: '13.5px', color: 'var(--cmp-text-muted)' }}>
          {item.description}
        </p>
      )}
    </>
  );

  return (
    <div>
      {/* Title */}
      <div style={{ marginBottom: '18px' }}>
        <h1 style={{ fontSize: '26px' }}>Notifications</h1>
        <p className="muted" style={{ margin: '6px 0 0', fontSize: '14px', maxWidth: '820px' }}>
          Your inbox, and where each kind of alert reaches you.
        </p>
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

      {/* Segmented Tabs */}
      <div className="segmented" style={{ marginBottom: '18px' }}>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'inbox'}
          onClick={() => setActiveTab('inbox')}
        >
          Inbox ({unreadCount})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'preferences'}
          onClick={() => setActiveTab('preferences')}
        >
          Preferences
        </button>
      </div>

      {activeTab === 'inbox' ? (
        <section className="card" style={{ padding: '20px' }}>
          <div className="row" style={{ gap: '8px', marginBottom: '14px' }}>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={handleMarkAllRead}
              disabled={unreadCount === 0}
            >
              <CheckCheck size={15} />
              <span>Mark all as read</span>
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              aria-label="Refresh"
              onClick={handleRefresh}
              disabled={liveLoading}
              style={{ width: '36px', padding: 0 }}
            >
              <RefreshCw size={15} />
            </button>
          </div>

          {liveError && (
            <p style={{ margin: '0 0 12px', fontSize: '13px', color: 'var(--cmp-danger)' }}>{liveError}</p>
          )}

          {!liveLoading && !liveError && liveItems.length === 0 && (
            <div className="muted" style={{ textAlign: 'center', padding: '36px 12px', fontSize: '14px' }}>
              No notifications yet. You're all caught up.
            </div>
          )}

          {liveLoading && liveItems.length === 0 && (
            <div className="muted" style={{ textAlign: 'center', padding: '36px 12px', fontSize: '14px' }}>
              Loading notifications…
            </div>
          )}

          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {notifications.map((item) => (
              <li key={item.id} style={{ borderBottom: '1px solid var(--cmp-border)' }}>
                  <button
                    type="button"
                    onClick={() => handleLiveClick(item)}
                    style={{
                      display: 'block',
                      width: '100%',
                      padding: '14px 4px',
                      textAlign: 'start',
                      background: 'transparent',
                      border: 'none',
                      color: 'inherit',
                      font: 'inherit',
                      cursor: item.link || item.unread ? 'pointer' : 'default'
                    }}
                  >
                    {renderItemBody(item)}
                  </button>
              </li>
            ))}
          </ul>

          {livePages > livePage && (
            <div style={{ marginTop: '14px', textAlign: 'center' }}>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => loadLive(livePage + 1)}
                disabled={liveLoading}
              >
                {liveLoading ? 'Loading…' : 'Load more'}
              </button>
            </div>
          )}
        </section>
      ) : (
        <section className="card" style={{ padding: '22px', maxWidth: '640px' }}>
          <h2 style={{ fontSize: '18px', margin: '0 0 6px' }}>Delivery Preferences</h2>
          <p className="faint" style={{ margin: '0 0 16px', fontSize: '12.5px' }}>
            Choose which alerts reach you as push notifications and by email. They always show in the bell here, whatever you pick.
          </p>

          {prefsLoading ? (
            <SkeletonList rows={7} avatar={false} action dense label="Loading preferences" style={{ padding: '8px 0' }} />
          ) : (
            <div style={{ display: 'grid', gap: '16px' }}>
              <div className="row" style={{ justifyContent: 'flex-end', gap: '18px', margin: 0 }}>
                <span className="faint" style={{ fontSize: '12px', fontWeight: 700, width: '44px', textAlign: 'center' }}>Push</span>
                <span className="faint" style={{ fontSize: '12px', fontWeight: 700, width: '44px', textAlign: 'center' }}>Email</span>
              </div>
              {PREF_CATEGORIES.map((cat) => (
                <div key={cat.key} className="row" style={{ justifyContent: 'space-between', margin: 0 }}>
                  <div>
                    <span style={{ fontWeight: 600, fontSize: '14px' }}>{cat.label}</span>
                    <span className="faint" style={{ display: 'block', fontSize: '12px' }}>
                      {cat.hint}
                    </span>
                  </div>
                  <div className="row" style={{ gap: '18px' }}>
                    {PREF_CHANNELS.map((ch) => (
                      <span key={ch} style={{ width: '44px', textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          aria-label={`${cat.label} ${ch}`}
                          checked={livePrefs[ch][cat.key]}
                          onChange={(e) => toggleLivePref(ch, cat.key, e.target.checked)}
                          style={{ width: '18px', height: '18px', cursor: 'pointer' }}
                        />
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {prefsError && (
            <p style={{ margin: '14px 0 0', fontSize: '13px', color: 'var(--cmp-danger)' }}>{prefsError}</p>
          )}

          <div style={{ marginTop: '22px' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleSaveLivePrefs}
              disabled={prefsSaving || prefsLoading}
            >
              {prefsSaving ? 'Saving…' : 'Save preferences'}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
