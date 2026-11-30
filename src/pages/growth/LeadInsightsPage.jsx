import React, { useState, useEffect, useCallback } from 'react';
import { NavLink } from 'react-router-dom';
import {
  Phone,
  MessageSquare,
  Mail,
  MessageCircle,
  TrendingUp,
  Calendar,
  ArrowUpRight,
  Info,
  RefreshCw,
  AlertCircle
} from 'lucide-react';
import { cmpConnectApi } from '../../services/cmpConnectApi';

export default function LeadInsightsPage() {
  const [period, setPeriod] = useState('7d'); // '7d' | '30d' | '90d'
  const [channelFilter, setChannelFilter] = useState('all'); // 'all' | 'whatsapp' | 'calls' | 'email'
  const [callChartTab, setCallChartTab] = useState('calls'); // 'calls' | 'rate'
  const [apiData, setApiData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const fetchEnquiriesData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await cmpConnectApi.getInsightsEnquiries({
        range: period.replace('d', '')
      });
      if (res && res.data) {
        setApiData(res.data);
      }
    } catch (err) {
      console.error('Error fetching enquiry insights:', err);
      setError(err.message || 'Failed to fetch enquiry insights.');
    } finally {
      setLoading(false);
    }
  }, [period]);

  useEffect(() => {
    fetchEnquiriesData();
  }, [fetchEnquiriesData]);

  const isAvailable = Boolean(apiData && apiData.available === true);

  return (
    <div style={{ display: 'grid', gap: '20px' }}>
      {/* Title & Filter */}
      <div
        className="row"
        style={{
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: '16px',
          flexWrap: 'wrap'
        }}
      >
        <div>
          <h1 style={{ fontSize: '26px', margin: 0, fontWeight: 700, letterSpacing: '-0.02em' }}>
            Enquiry insights
          </h1>
          <p className="muted" style={{ margin: '6px 0 0', fontSize: '14px' }}>
            Where your enquiries originate across WhatsApp, phone calls, portal forms and instant chat.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{ width: '160px' }}>
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              style={{ width: '100%', height: '38px', fontSize: '13px' }}
            >
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
              <option value="90d">Last 90 days</option>
            </select>
          </div>
          <button
              type="button"
              onClick={fetchEnquiriesData}
              className="btn btn-outline btn-sm"
              disabled={loading}
              title="Refresh enquiry data"
            >
              <RefreshCw size={14} className={loading ? 'spin' : ''} />
            </button>
        </div>
      </div>

      {/* Offline Notice Banner for Live Data */}
      <div
          className="card"
          style={{
            padding: '14px 18px',
            background: 'var(--cmp-surface-sunken)',
            borderColor: 'var(--cmp-border)',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            fontSize: '13px'
          }}
        >
          <Info size={18} style={{ color: 'var(--cmp-brand)', flexShrink: 0 }} />
          <span style={{ color: 'var(--cmp-text-muted)' }}>
            <strong>Consumer Enquiry Tracking:</strong> Enquiries will automatically begin tracking once your CMP Connect listings are active and synced on the consumer Cash My Property web portal and mobile app.
          </span>
        </div>

      {error && (
        <div
          className="card"
          style={{
            padding: '14px 18px',
            background: 'var(--cmp-danger-subtle, rgba(220, 38, 38, 0.08))',
            borderColor: 'var(--cmp-danger)',
            color: 'var(--cmp-danger)',
            fontSize: '13px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px'
          }}
        >
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {/* Row 1: Source Donut + Over Time Line Chart */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(280px, 1fr) minmax(0, 2.2fr)',
          gap: '16px'
        }}
      >
        {/* Source Donut Card */}
        <section className="card" style={{ padding: '20px', display: 'grid', gap: '16px', alignContent: 'start' }}>
          <h2 style={{ fontSize: '16px', margin: 0, fontWeight: 700 }}>Direct leads source</h2>

          <div style={{ position: 'relative', width: '170px', height: '170px', margin: '0 auto' }}>
            <svg width="170" height="170" style={{ transform: 'rotate(-90deg)' }} aria-hidden="true">
              <circle cx="85" cy="85" r="74" fill="none" stroke="var(--cmp-surface-sunken)" strokeWidth="22" />
              
            </svg>
            <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', alignContent: 'center', textAlign: 'center' }}>
              <span style={{ fontSize: '26px', fontWeight: 800, color: 'var(--cmp-text)' }}>
                {'N/A'}
              </span>
              <span className="faint" style={{ fontSize: '12px' }}>Total Leads</span>
            </div>
          </div>

          <ul className="row" style={{ listStyle: 'none', margin: 0, padding: 0, gap: '14px', flexWrap: 'wrap', fontSize: '12.5px' }}>
            <li className="row" style={{ gap: '6px' }}>
              <span style={{ width: '10px', height: '10px', borderRadius: '2px', background: 'var(--cmp-brand)' }} />
              <span className="muted">WhatsApp</span>
              <strong>{'N/A'}</strong>
            </li>
            <li className="row" style={{ gap: '6px' }}>
              <span style={{ width: '10px', height: '10px', borderRadius: '2px', background: 'var(--cmp-accent)' }} />
              <span className="muted">Calls</span>
              <strong>{'N/A'}</strong>
            </li>
            <li className="row" style={{ gap: '6px' }}>
              <span style={{ width: '10px', height: '10px', borderRadius: '2px', background: 'var(--cmp-info)' }} />
              <span className="muted">Email</span>
              <strong>{'N/A'}</strong>
            </li>
            <li className="row" style={{ gap: '6px' }}>
              <span style={{ width: '10px', height: '10px', borderRadius: '2px', background: 'var(--cmp-warning)' }} />
              <span className="muted">Chat</span>
              <strong>{'N/A'}</strong>
            </li>
          </ul>

          <NavLink to="/clients" style={{ color: 'var(--cmp-brand)', fontWeight: 600, fontSize: '13.5px' }}>
            View all client enquiries →
          </NavLink>
        </section>

        {/* Over Time Line Chart Card */}
        <section className="card" style={{ padding: '20px' }}>
          <div className="row" style={{ justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', marginBottom: '14px' }}>
            <h2 style={{ fontSize: '16px', margin: 0, fontWeight: 700 }}>Direct leads over time</h2>

            <div className="row" style={{ border: '1px solid var(--cmp-border)', borderRadius: '8px', overflow: 'hidden' }}>
              {[
                { key: 'all', label: 'All leads' },
                { key: 'whatsapp', label: 'WhatsApp' },
                { key: 'calls', label: 'Calls' },
                { key: 'email', label: 'Email' }
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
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

          <div
              style={{
                height: '240px',
                display: 'grid',
                placeItems: 'center',
                textAlign: 'center',
                background: 'var(--cmp-surface-sunken)',
                borderRadius: 'var(--cmp-radius-md)',
                border: '1px dashed var(--cmp-border)',
                padding: '24px'
              }}
            >
              <div style={{ maxWidth: '360px' }}>
                <p style={{ margin: 0, fontWeight: 700, fontSize: '14.5px', color: 'var(--cmp-text)' }}>
                  Enquiry tracking offline (N/A)
                </p>
                <p className="muted" style={{ margin: '6px 0 0', fontSize: '12.5px', lineHeight: 1.4 }}>
                  Day-by-day conversion across WhatsApp, direct phone calls, email forms and live chat will be charted here once web tracking is connected.
                </p>
              </div>
            </div>
        </section>
      </div>

      {/* Row 2: Call Insights */}
      <h2 style={{ fontSize: '18px', margin: '12px 0 0', display: 'flex', gap: '10px', alignItems: 'center', fontWeight: 700 }}>
        <span aria-hidden="true" style={{ width: '4px', height: '18px', borderRadius: '2px', background: 'var(--cmp-accent)' }} />
        Call insights
      </h2>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(280px, 1fr) minmax(0, 2.2fr)',
          gap: '16px'
        }}
      >
        <section className="card" style={{ padding: '20px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', alignContent: 'start' }}>
          <div>
            <p className="muted" style={{ margin: 0, fontSize: '13px' }}>Total calls</p>
            <p style={{ margin: '6px 0 0', fontSize: '28px', fontWeight: 800 }}>{'N/A'}</p>
            <p style={{ margin: '4px 0 0', fontSize: '12px', fontWeight: 600, color: 'var(--cmp-text-faint)' }}>
              {'Tracking starts on sync'}
            </p>
          </div>
          <div>
            <p className="muted" style={{ margin: 0, fontSize: '13px' }}>Answering rate</p>
            <p style={{ margin: '6px 0 0', fontSize: '28px', fontWeight: 800 }}>{'N/A'}</p>
            <p className="faint" style={{ margin: '4px 0 0', fontSize: '12px' }}>
              {'Requires phone telemetry'}
            </p>
          </div>
        </section>

        <section className="card" style={{ padding: '20px' }}>
          <div className="row" role="tablist" style={{ gap: '16px', marginBottom: '14px' }}>
            <button
              type="button"
              role="tab"
              aria-selected={callChartTab === 'calls'}
              style={{
                border: 'none',
                background: 'transparent',
                padding: '4px 2px',
                cursor: 'pointer',
                font: 'inherit',
                fontSize: '14px',
                fontWeight: callChartTab === 'calls' ? 700 : 500,
                color: callChartTab === 'calls' ? 'var(--cmp-text)' : 'var(--cmp-text-muted)',
                borderBottom: callChartTab === 'calls' ? '2px solid var(--cmp-accent)' : '2px solid transparent'
              }}
              onClick={() => setCallChartTab('calls')}
            >
              Total calls
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={callChartTab === 'rate'}
              style={{
                border: 'none',
                background: 'transparent',
                padding: '4px 2px',
                cursor: 'pointer',
                font: 'inherit',
                fontSize: '14px',
                fontWeight: callChartTab === 'rate' ? 700 : 500,
                color: callChartTab === 'rate' ? 'var(--cmp-text)' : 'var(--cmp-text-muted)',
                borderBottom: callChartTab === 'rate' ? '2px solid var(--cmp-accent)' : '2px solid transparent'
              }}
              onClick={() => setCallChartTab('rate')}
            >
              Answering rate
            </button>
          </div>

          <div
              style={{
                height: '220px',
                display: 'grid',
                placeItems: 'center',
                textAlign: 'center',
                background: 'var(--cmp-surface-sunken)',
                borderRadius: 'var(--cmp-radius-md)',
                border: '1px dashed var(--cmp-border)',
                padding: '16px'
              }}
            >
              <div style={{ maxWidth: '340px' }}>
                <p style={{ margin: 0, fontWeight: 700, fontSize: '14px' }}>No call activity recorded (N/A)</p>
                <p className="muted" style={{ margin: '4px 0 0', fontSize: '12px' }}>
                  Call volume and answering rates will appear here once phone forwarding & call metrics are integrated.
                </p>
              </div>
            </div>
        </section>
      </div>
    </div>
  );
}
