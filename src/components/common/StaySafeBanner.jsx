import React, { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { ShieldAlert, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';

// "Stay safe" — ek dafa band kiya to us user ke liye har page par band (is browser mein).
// localStorage sirf suvidha hai: na chale (private window) to banner dikhta rahe, kuch toote nahi.
const keyFor = (id) => `cmp_staysafe_dismissed:${id || 'anon'}`;
const read = (k) => { try { return localStorage.getItem(k) === '1'; } catch { return false; } };
const write = (k) => { try { localStorage.setItem(k, '1'); } catch { /* chhoro */ } };

export default function StaySafeBanner({ style }) {
  const { account } = useApp();
  const k = keyFor(account?.id);
  const [hidden, setHidden] = useState(() => read(k));
  if (hidden || read(k)) return null;
  const dismiss = () => { write(k); setHidden(true); };
  return (
    <div
      role="note"
      className="row"
      style={{
        gap: 12,
        padding: '12px 16px',
        marginBottom: 20,
        borderRadius: 'var(--cmp-radius-lg)',
        background: 'var(--cmp-accent-subtle)',
        border: '1px solid var(--cmp-accent-border)',
        fontSize: '13.5px',
        alignItems: 'center',
        ...style
      }}
    >
      <ShieldAlert size={19} style={{ color: 'var(--cmp-accent)', flexShrink: 0 }} />
      <span style={{ flex: 1, minWidth: 0 }}>
        <strong>Stay safe:</strong> Cash My Property will never ask for your password or a one-time code by phone, email or WhatsApp.{' '}
        <NavLink to="/account/security" style={{ fontWeight: 600, textDecoration: 'underline' }}>
          Review your security
        </NavLink>
      </span>
      <button type="button" className="btn btn-ghost btn-sm" aria-label="Dismiss" onClick={dismiss} style={{ padding: 4, height: 32, width: 32, flexShrink: 0 }}>
        <X size={16} />
      </button>
    </div>
  );
}
