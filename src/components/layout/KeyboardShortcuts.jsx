import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Keyboard, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';

// Keyboard shortcuts (login ke baad):
//   Ctrl/⌘ K  search (AppContext)   ·   /  search
//   ?  ye list                       ·   g phir h / p / c / m / w / t / r  → page
//   Esc  khula menu / drawer / dialog band
// Typing (input, textarea, select, contenteditable) ke dauran kuch nahi chalta.
const GO = {
  h: { to: '/', label: 'Home' },
  p: { to: '/properties', label: 'Properties' },
  c: { to: '/clients/enquiries', label: 'Enquiries' },
  m: { to: '/clients/messages', label: 'Messages' },
  w: { to: '/wallet', label: 'Wallet' },
  t: { to: '/team/members', label: 'Team' },
  r: { to: '/rto/entries', label: 'Real Time Offer' }
};
// Developer workspace ke apne pages (agency pages wahan redirect ho jate)
const GO_DEV = {
  h: { to: '/developer', label: 'Home' },
  p: { to: '/developer/projects', label: 'Projects' },
  c: { to: '/developer/enquiries', label: 'Buyer enquiries' },
  w: { to: '/wallet', label: 'Wallet' },
  t: { to: '/developer/team', label: 'Team' }
};

const typing = (el) => {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
};

export default function KeyboardShortcuts() {
  const { account, setIsSearchOpen, isDeveloper, can } = useApp();
  // Real Time Offer sirf agency + listings.view
  const GO_MAP = useMemo(
    () => (isDeveloper ? GO_DEV : Object.fromEntries(Object.entries(GO).filter(([key]) => key !== 'r' || (account?.accountType === 'AGENCY' && can?.('listings.view'))))),
    [isDeveloper, account, can]
  );
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const pendingG = useRef(0);
  const closeRef = useRef(null);

  useEffect(() => {
    if (!account) return undefined;
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || document.querySelector('.cmp-confirm:not(.kbd-dialog)')) return;
      if (e.key === '?') { e.preventDefault(); setOpen((v) => !v); return; }
      if (e.key === 'Escape' && open) { setOpen(false); return; }
      if (e.key === '/') { e.preventDefault(); setIsSearchOpen?.(true); return; }
      const k = e.key.toLowerCase();
      if (k === 'g') { pendingG.current = Date.now(); return; }
      if (pendingG.current && Date.now() - pendingG.current < 1200 && GO_MAP[k]) {
        e.preventDefault();
        pendingG.current = 0;
        setOpen(false);
        navigate(GO_MAP[k].to);
        return;
      }
      pendingG.current = 0;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [account, open, navigate, setIsSearchOpen, GO_MAP]);

  useEffect(() => { if (open) closeRef.current?.focus(); }, [open]);

  if (!open) return null;
  const Row = ({ keys, children }) => (
    <li className="kbd-row">
      <span>{children}</span>
      <span className="kbd-keys">{keys.map((k, i) => <React.Fragment key={i}>{i > 0 && <span className="faint"> then </span>}<kbd>{k}</kbd></React.Fragment>)}</span>
    </li>
  );
  return (
    <div className="cmp-confirm-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
      <div className="cmp-confirm primary kbd-dialog" role="dialog" aria-modal="true" aria-labelledby="kbd-title">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h2 id="kbd-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Keyboard size={18} /> Keyboard shortcuts</h2>
          <button ref={closeRef} type="button" className="cmp-toast-x" aria-label="Close" onClick={() => setOpen(false)}><X size={16} /></button>
        </div>
        <ul className="kbd-list">
          <Row keys={['Ctrl', 'K']}>Search properties, clients and pages</Row>
          <Row keys={['/']}>Search</Row>
          {Object.entries(GO_MAP).map(([k, v]) => <Row key={k} keys={['g', k]}>Go to {v.label}</Row>)}
          <Row keys={['Esc']}>Close a menu, drawer or dialog</Row>
          <Row keys={['?']}>Show or hide this list</Row>
        </ul>
      </div>
    </div>
  );
}
