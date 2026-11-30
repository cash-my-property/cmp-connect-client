import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import { RangeSlider } from '../../components/ui';
import { useApp } from '../../context/AppContext';
import { rateOf } from '../../utils/billing';

// Credit Calculator — marketing upgrades ke liye kitne credits chahiye.
// Rates GET /billing/rates se (admin badal sakta hai); na milen to purane default.
const DEFAULT_RATES = { featured: 60, premium: 150, refresh: 5 };

export default function CreditCalculatorModal({ balance = null, onClose }) {
  const { creditRates } = useApp();
  const RATES = {
    featured: rateOf(creditRates, 'featured')?.credits ?? DEFAULT_RATES.featured,
    premium: rateOf(creditRates, 'premium')?.credits ?? DEFAULT_RATES.premium,
    refresh: rateOf(creditRates, 'refresh')?.credits ?? DEFAULT_RATES.refresh
  };
  const days = {
    featured: rateOf(creditRates, 'featured')?.durationDays ?? 7,
    premium: rateOf(creditRates, 'premium')?.durationDays ?? 7
  };
  const [featured, setFeatured] = useState(2);
  const [premium, setPremium] = useState(1);
  const [refresh, setRefresh] = useState(4);

  const total = useMemo(
    () => featured * RATES.featured + premium * RATES.premium + refresh * RATES.refresh,
    [featured, premium, refresh, RATES.featured, RATES.premium, RATES.refresh]
  );

  return (
    <div
      style={{ position: 'fixed', inset: 0, background: 'var(--cmp-overlay)', zIndex: 100, display: 'grid', placeItems: 'center', padding: '20px' }}
      onClick={onClose}
    >
      <div
        className="card"
        role="dialog"
        aria-modal="true"
        aria-label="Credit Calculator"
        style={{ width: 'min(460px, 100%)', padding: '24px', position: 'relative' }}
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className="icon-button" style={{ position: 'absolute', top: '14px', right: '14px' }} onClick={onClose} aria-label="Close">
          <X size={18} />
        </button>

        <h2 style={{ fontSize: '18px', marginBottom: '6px' }}>Credit Calculator</h2>
        <p className="muted" style={{ fontSize: '13.5px', margin: '0 0 18px' }}>
          Estimate how many credits you need for marketing upgrades.
        </p>

        <div style={{ display: 'grid', gap: '14px', marginBottom: '20px' }}>
          <div>
            <label style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
              <span>Featured placements ({RATES.featured} credits / {days.featured}d)</span>
              <strong>{featured}</strong>
            </label>
            <RangeSlider min={0} max={10} value={featured} onChange={(e) => setFeatured(Number(e.target.value))} />
          </div>
          <div>
            <label style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
              <span>Premium placements ({RATES.premium} credits / {days.premium}d)</span>
              <strong>{premium}</strong>
            </label>
            <RangeSlider min={0} max={5} value={premium} onChange={(e) => setPremium(Number(e.target.value))} />
          </div>
          <div>
            <label style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
              <span>Manual listing refreshes ({RATES.refresh} credits each)</span>
              <strong>{refresh}</strong>
            </label>
            <RangeSlider min={0} max={20} value={refresh} onChange={(e) => setRefresh(Number(e.target.value))} />
          </div>
        </div>

        <div
          style={{
            background: 'var(--cmp-surface-sunken)',
            border: '1px solid var(--cmp-border)',
            borderRadius: 'var(--cmp-radius-md)',
            padding: '16px',
            marginBottom: '18px',
            textAlign: 'center'
          }}
        >
          <span className="muted" style={{ fontSize: '12.5px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            Total Credits Required
          </span>
          <p style={{ margin: '4px 0 0', fontSize: '28px', fontWeight: 800, color: 'var(--cmp-brand)' }}>
            {total.toLocaleString('en-US')} <span style={{ fontSize: '15px', fontWeight: 600 }}>credits</span>
          </p>
          {balance != null && (
            <p className="faint" style={{ margin: '4px 0 0', fontSize: '12px' }}>
              Current balance: {Number(balance).toLocaleString('en-US')} credits ({Number(balance) >= total ? 'Sufficient balance' : 'Top-up needed'})
            </p>
          )}
        </div>

        <div className="row" style={{ gap: '10px', justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-outline btn-sm" onClick={onClose}>Close</button>
          <Link to="/wallet" className="btn btn-primary btn-sm" onClick={onClose}>Request Credits Pack</Link>
        </div>
      </div>
    </div>
  );
}
