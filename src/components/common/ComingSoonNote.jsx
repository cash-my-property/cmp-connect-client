import React from 'react';
import { NavLink } from 'react-router-dom';
import { Sparkles } from 'lucide-react';

// Jo feature abhi tayyar nahi (backend baqi) uske page par saaf batao — warna khali page "toota" lagta hai.
// Page ka UI wahi rehta hai; ye sirf upar ek note hai.
export default function ComingSoonNote({ title, children, style }) {
  return (
    <div
      role="note"
      className="card"
      style={{
        display: 'flex',
        gap: 12,
        alignItems: 'flex-start',
        padding: '14px 16px',
        marginBottom: 18,
        borderStyle: 'dashed',
        borderColor: 'var(--cmp-brand)',
        background: 'var(--cmp-brand-subtle)',
        ...style
      }}
    >
      <Sparkles size={18} style={{ color: 'var(--cmp-brand)', flexShrink: 0, marginTop: 2 }} />
      <div style={{ fontSize: 13.5, minWidth: 0 }}>
        <strong style={{ display: 'block' }}>
          {title} <span className="badge badge-accent" style={{ marginInlineStart: 6, verticalAlign: 'middle' }}>Coming soon</span>
        </strong>
        <span className="muted" style={{ display: 'block', marginTop: 3 }}>
          {children} Want it sooner or have a question? <NavLink to="/help" style={{ fontWeight: 600 }}>Tell CMP</NavLink>.
        </span>
      </div>
    </div>
  );
}
