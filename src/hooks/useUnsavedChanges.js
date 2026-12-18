import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { confirmDialog } from '../components/common/Feedback';

/**
 * Form mein bina save kiye badlav → page chhodne se pehle poochho.
 *   const { dirty, markClean } = useUnsavedChanges(formData, { ready: !!listing, saveEndpoint: /\/listings\// });
 *
 * - ready: data load ho gaya (us waqt ki value "saved" maani jati hai)
 * - saveEndpoint: is API par kamyab POST/PATCH/PUT ke baad khud saved (cmp:saved event — cmpConnectApi)
 * - Tab band / reload: browser ka apna "Leave site?" (beforeunload)
 * - App ke andar link (sidebar, tabs, header): hamara confirm dialog
 *   (BrowserRouter mein useBlocker nahi — is liye links ke click capture karte hain; browser ka Back button iske bahar hai)
 */
export default function useUnsavedChanges(value, { ready = true, saveEndpoint = null, enabled = true } = {}) {
  const navigate = useNavigate();
  const baseline = useRef(null);
  const latest = useRef(value);
  const snap = (v) => { try { return JSON.stringify(v); } catch { return ''; } };
  latest.current = value;

  const [, force] = useState(0);
  // Load ke baad pehli value = saved
  useEffect(() => {
    if (ready && baseline.current == null) { baseline.current = snap(value); force((n) => n + 1); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const markClean = useCallback(() => {
    // State update ke baad wali value lo — aur thodi der baad dobara (page server ke jawab se form bharta hai)
    const take = () => { baseline.current = snap(latest.current); force((n) => n + 1); };
    setTimeout(take, 0);
    setTimeout(take, 500);
  }, []);

  // Sirf kuch fields save huye (jaise photo upload ka PATCH) → baseline mein sirf wahi badlo,
  // baqi likhe hue (save na huye) fields "unsaved" hi rahen
  const markFieldsSaved = useCallback((fields) => {
    if (baseline.current == null || !fields) return;
    try {
      const base = JSON.parse(baseline.current);
      // fields = object, ya (savedBaseline) => object (jaise ek document key)
      const patch = typeof fields === 'function' ? fields(base) : fields;
      baseline.current = snap({ ...base, ...patch });
      force((n) => n + 1);
    } catch { /* baseline JSON nahi — chhod do */ }
  }, []);

  // Is kaam ke dauran aane wale cmp:saved ko poora "saved" na maano (upload / remove jaise partial PATCH)
  const suppressRef = useRef(0);
  const withoutMarkingSaved = useCallback(async (fn) => {
    suppressRef.current += 1;
    try {
      return await fn();
    } finally {
      suppressRef.current -= 1;
    }
  }, []);

  const dirty = Boolean(enabled && ready && baseline.current != null && snap(value) !== baseline.current);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  // Save hua → baseline taaza
  useEffect(() => {
    if (!saveEndpoint) return undefined;
    const on = (e) => {
      if (suppressRef.current > 0) return;
      const ep = e.detail?.endpoint || '';
      if (saveEndpoint instanceof RegExp ? saveEndpoint.test(ep) : ep.includes(saveEndpoint)) markClean();
    };
    window.addEventListener('cmp:saved', on);
    return () => window.removeEventListener('cmp:saved', on);
  }, [saveEndpoint, markClean]);

  // Tab band / reload
  useEffect(() => {
    const on = (e) => {
      if (!dirtyRef.current) return undefined;
      e.preventDefault();
      e.returnValue = '';
      return '';
    };
    window.addEventListener('beforeunload', on);
    return () => window.removeEventListener('beforeunload', on);
  }, []);

  // App ke andar links
  useEffect(() => {
    const on = async (e) => {
      if (!dirtyRef.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target.closest?.('a[href]');
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      const to = `${url.pathname}${url.search}${url.hash}`;
      if (url.pathname === window.location.pathname) return;
      e.preventDefault();
      e.stopPropagation();
      const leave = await confirmDialog({
        title: 'Leave without saving?',
        message: 'You have changes on this page that are not saved yet. If you leave now, they will be lost.',
        confirmLabel: 'Leave',
        cancelLabel: 'Stay',
        tone: 'danger'
      });
      if (leave) {
        baseline.current = snap(latest.current);
        dirtyRef.current = false;
        navigate(to);
      }
    };
    document.addEventListener('click', on, true);
    return () => document.removeEventListener('click', on, true);
  }, [navigate]);

  return { dirty, markClean, markFieldsSaved, withoutMarkingSaved };
}
