import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { SkeletonChart } from '../../components/common/Skeleton';
import { NavLink } from 'react-router-dom';
import { Info, RefreshCw, AlertCircle } from 'lucide-react';
import { cmpConnectApi } from '../../services/cmpConnectApi';

// Enquiry insights — GET /insights/enquiries?range=7|30|90
// Portal / app ke CTA clicks (WhatsApp / call / email) channel aur din ke hisab se. Chat abhi track nahi (0).
// Call "answered" hum nahi jaan sakte (seedha phone) → answering rate N/A.
const CHANNELS = [
  { key: 'whatsapp', label: 'WhatsApp', color: 'var(--cmp-brand)' },
  { key: 'call', label: 'Calls', color: 'var(--cmp-accent)' },
  { key: 'email', label: 'Email', color: 'var(--cmp-info)' },
  { key: 'chat', label: 'Chat', color: 'var(--cmp-warning)' }
];
const FILTERS = [
  { key: 'all', label: 'All leads' },
  { key: 'whatsapp', label: 'WhatsApp' },
  { key: 'call', label: 'Calls' },
  { key: 'email', label: 'Email' }
];

const n = (v) => (v == null ? null : Number(v) || 0);
const fmt = (v) => (v == null ? '—' : Number(v).toLocaleString('en-US'));

function ChangeText({ value, prevLabel }) {
  if (value == null) return <span className="faint" style={{ fontSize: '12px' }}>New this period</span>;
  const up = value > 0;
  const color = value === 0 ? 'var(--cmp-text-faint)' : up ? 'var(--cmp-success)' : 'var(--cmp-danger)';
  return (
    <span style={{ fontSize: '12px', fontWeight: 600, color }}>
      {value > 0 ? '+' : ''}{value}% vs {prevLabel}
    </span>
  );
}

// Donut: har channel ka hissa
function Donut({ channels, total }) {
  const R = 74;
  const C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <div style={{ position: 'relative', width: '170px', height: '170px', margin: '0 auto' }}>
      <svg width="170" height="170" style={{ transform: 'rotate(-90deg)' }} aria-hidden="true">
        <circle cx="85" cy="85" r={R} fill="none" stroke="var(--cmp-surface-sunken)" strokeWidth="22" />
        {total > 0 &&
          channels.map((c) => {
            const len = (c.count / total) * C;
            const el = len > 0 ? (
              <circle
                key={c.key}
                cx="85"
                cy="85"
                r={R}
                fill="none"
                stroke={c.color}
                strokeWidth="22"
                strokeDasharray={`${Math.max(0, len - 1.5)} ${C}`}
                strokeDashoffset={-offset}
              />
            ) : null;
            offset += len;
            return el;
          })}
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', alignContent: 'center', textAlign: 'center' }}>
        <span style={{ fontSize: '26px', fontWeight: 800, color: 'var(--cmp-text)' }}>{fmt(total)}</span>
        <span className="faint" style={{ fontSize: '12px' }}>Total leads</span>
      </div>
    </div>
  );
}

// Din-ba-din bars (stacked jab "All"), hover par title
function DailyBars({ days, keys, height = 220 }) {
  const totals = days.map((d) => keys.reduce((a, k) => a + (Number(d[k.key]) || 0), 0));
  const max = Math.max(1, ...totals);
  const every = days.length > 31 ? 14 : days.length > 10 ? 5 : 1;
  return (
    <div>
      <div
        role="img"
        aria-label={`Leads per day: ${totals.reduce((a, b) => a + b, 0)} in total`}
        style={{ height, display: 'flex', alignItems: 'flex-end', gap: days.length > 31 ? '1px' : '4px', borderBottom: '1px solid var(--cmp-border)', padding: '0 2px' }}
      >
        {days.map((d, i) => (
          <div
            key={d.date}
            title={`${d.label}: ${keys.map((k) => `${k.label} ${Number(d[k.key]) || 0}`).join(' · ')}`}
            style={{ flex: 1, minWidth: 0, height: '100%', display: 'flex', flexDirection: 'column-reverse' }}
          >
            {keys.map((k) => {
              const v = Number(d[k.key]) || 0;
              return v > 0 ? (
                <div key={k.key} style={{ height: `${(v / max) * 100}%`, background: k.color, borderRadius: '2px 2px 0 0', minHeight: '2px' }} />
              ) : null;
            })}
            {totals[i] === 0 && <div style={{ height: '2px', background: 'var(--cmp-border)' }} />}
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: days.length > 31 ? '1px' : '4px', padding: '6px 2px 0' }}>
        {days.map((d, i) => (
          <span key={d.date} className="faint" style={{ flex: 1, minWidth: 0, fontSize: '11px', textAlign: 'center', whiteSpace: 'nowrap', overflow: 'visible' }}>
            {i % every === 0 ? d.label : ''}
          </span>
        ))}
      </div>
      <p className="faint" style={{ margin: '6px 0 0', fontSize: '12px' }}>Most in one day: {fmt(Math.max(0, ...totals))}</p>
    </div>
  );
}

export default function LeadInsightsPage() {
  const [period, setPeriod] = useState('7d');
  const [channelFilter, setChannelFilter] = useState('all');
  const [apiData, setApiData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Jaldi period badla to purana (der se aaya) jawab naye label ke neeche na dikhe
  const reqRef = useRef(0);
  const fetchEnquiriesData = useCallback(async () => {
    const reqId = ++reqRef.current;
    try {
      setLoading(true);
      setError(null);
      const res = await cmpConnectApi.getInsightsEnquiries({ range: period.replace('d', '') });
      if (reqId !== reqRef.current) return;
      setApiData(res?.data || null);
    } catch (err) {
      if (reqId !== reqRef.current) return;
      setApiData(null); // pichhle period ke number naye label ke saath na rahein
      setError(err.message || 'Failed to fetch enquiry insights.');
    } finally {
      if (reqId === reqRef.current) setLoading(false);
    }
  }, [period]);

  useEffect(() => {
    fetchEnquiriesData();
  }, [fetchEnquiriesData]);

  const isAvailable = Boolean(apiData && apiData.available === true);
  const prevLabel = { '7d': 'previous 7 days', '30d': 'previous 30 days', '90d': 'previous 90 days' }[period];

  const channels = useMemo(
    () => CHANNELS.map((c) => {
      const row = (apiData?.channels || []).find((x) => x.key === c.key) || {};
      return { ...c, count: n(row.count) ?? 0, share: n(row.share) };
    }),
    [apiData]
  );
  const total = isAvailable ? n(apiData.total) ?? channels.reduce((a, c) => a + c.count, 0) : null;
  const days = apiData?.daily || [];
  const chartKeys = channelFilter === 'all' ? CHANNELS : CHANNELS.filter((c) => c.key === channelFilter);
  const calls = apiData?.calls || {};

  return (
    <div style={{ display: 'grid', gap: '20px' }}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px', flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontSize: '26px', margin: 0, fontWeight: 700, letterSpacing: '-0.02em' }}>Enquiry insights</h1>
          <p className="muted" style={{ margin: '6px 0 0', fontSize: '14px' }}>
            How buyers contact you from your listings on the Cash My Property website and app.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{ width: '160px' }}>
            <select value={period} onChange={(e) => setPeriod(e.target.value)} style={{ width: '100%', height: '38px', fontSize: '13px' }} aria-label="Period">
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
              <option value="90d">Last 90 days</option>
            </select>
          </div>
          <button type="button" onClick={fetchEnquiriesData} className="btn btn-outline btn-sm" disabled={loading} title="Refresh enquiry data" aria-label="Refresh">
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
          </button>
        </div>
      </div>

      {apiData && !isAvailable && (
        <div className="card" style={{ padding: '14px 18px', background: 'var(--cmp-surface-sunken)', display: 'flex', alignItems: 'center', gap: '12px', fontSize: '13px' }}>
          <Info size={18} style={{ color: 'var(--cmp-brand)', flexShrink: 0 }} />
          <span style={{ color: 'var(--cmp-text-muted)' }}>
            Enquiries start counting once your listings are live on the Cash My Property website and app.
          </span>
        </div>
      )}

      {error && (
        <div className="card" style={{ padding: '14px 18px', borderColor: 'var(--cmp-danger)', color: 'var(--cmp-danger)', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '10px' }}>
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'stretch' }}>
        <section className="card" style={{ padding: '20px', display: 'grid', gap: '16px', alignContent: 'start', flex: '1 1 280px', minWidth: 0 }}>
          <div>
            <h2 style={{ fontSize: '16px', margin: 0, fontWeight: 700 }}>Direct leads source</h2>
            {isAvailable && <div style={{ marginTop: 4 }}><ChangeText value={apiData.change} prevLabel={prevLabel} /></div>}
          </div>

          <Donut channels={channels} total={total || 0} />

          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '8px', fontSize: '13px' }}>
            {channels.map((c) => (
              <li key={c.key} className="row" style={{ gap: '8px' }}>
                <span style={{ width: '10px', height: '10px', borderRadius: '2px', background: c.color }} />
                <span className="muted" style={{ flex: 1 }}>{c.label}</span>
                <strong>{isAvailable ? fmt(c.count) : '—'}</strong>
                <span className="faint" style={{ width: '48px', textAlign: 'end' }}>{isAvailable && c.share != null ? `${c.share}%` : ''}</span>
              </li>
            ))}
          </ul>

          <NavLink to="/clients/enquiries" style={{ color: 'var(--cmp-brand)', fontWeight: 600, fontSize: '13.5px' }}>
            View all client enquiries →
          </NavLink>
        </section>

        <section className="card" style={{ padding: '20px', flex: '2.2 1 360px', minWidth: 0 }}>
          <div className="row" style={{ justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', marginBottom: '14px' }}>
            <h2 style={{ fontSize: '16px', margin: 0, fontWeight: 700 }}>Direct leads over time</h2>
            <div className="row" style={{ border: '1px solid var(--cmp-border)', borderRadius: '8px', overflow: 'hidden' }} role="tablist" aria-label="Channel">
              {FILTERS.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={channelFilter === tab.key}
                  className="chip"
                  style={{
                    borderRadius: 0,
                    border: 'none',
                    background: channelFilter === tab.key ? 'var(--cmp-brand-subtle)' : 'transparent',
                    color: channelFilter === tab.key ? 'var(--cmp-brand)' : 'var(--cmp-text-muted)',
                    fontWeight: channelFilter === tab.key ? 700 : 500
                  }}
                  onClick={() => setChannelFilter(tab.key)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {isAvailable && days.length ? (
            <DailyBars days={days} keys={chartKeys} />
          ) : (
            loading ? <SkeletonChart label="Loading enquiries chart" /> : <EmptyChart text="Daily enquiries by WhatsApp, calls and email appear here." />
          )}
        </section>
      </div>

      <h2 style={{ fontSize: '18px', margin: '12px 0 0', display: 'flex', gap: '10px', alignItems: 'center', fontWeight: 700 }}>
        <span aria-hidden="true" style={{ width: '4px', height: '18px', borderRadius: '2px', background: 'var(--cmp-accent)' }} />
        Call insights
      </h2>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'stretch' }}>
        <section className="card" style={{ padding: '20px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', alignContent: 'start', flex: '1 1 280px', minWidth: 0 }}>
          <div>
            <p className="muted" style={{ margin: 0, fontSize: '13px' }}>Total calls</p>
            <p style={{ margin: '6px 0 0', fontSize: '28px', fontWeight: 800 }}>{isAvailable ? fmt(calls.total) : '—'}</p>
            <p style={{ margin: '4px 0 0' }}>{isAvailable ? <ChangeText value={calls.change} prevLabel={prevLabel} /> : null}</p>
          </div>
          <div>
            <p className="muted" style={{ margin: 0, fontSize: '13px' }}>Answering rate</p>
            <p style={{ margin: '6px 0 0', fontSize: '28px', fontWeight: 800 }}>{calls.answeringRate != null ? `${calls.answeringRate}%` : 'N/A'}</p>
            <p className="faint" style={{ margin: '4px 0 0', fontSize: '12px' }}>
              Calls go straight to your phone, so we can't see if they were answered.
            </p>
          </div>
        </section>

        <section className="card" style={{ padding: '20px', flex: '2.2 1 360px', minWidth: 0 }}>
          <h3 style={{ fontSize: '14px', margin: '0 0 14px', fontWeight: 700 }}>Calls per day</h3>
          {isAvailable && days.length ? (
            <DailyBars days={days} keys={CHANNELS.filter((c) => c.key === 'call')} height={180} />
          ) : (
            loading ? <SkeletonChart label="Loading calls chart" /> : <EmptyChart text="Call taps on your listings appear here." />
          )}
        </section>
      </div>
    </div>
  );
}

function EmptyChart({ text }) {
  return (
    <div style={{ height: '200px', display: 'grid', placeItems: 'center', textAlign: 'center', background: 'var(--cmp-surface-sunken)', borderRadius: 'var(--cmp-radius-md)', border: '1px dashed var(--cmp-border)', padding: '16px' }}>
      <p className="muted" style={{ margin: 0, fontSize: '13px', maxWidth: '340px' }}>{text}</p>
    </div>
  );
}
