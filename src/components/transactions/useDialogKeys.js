import { useCallback, useEffect, useRef } from 'react';
import { confirmDialog } from '../common/Feedback';

// Modal ka halka sa keyboard / close bartao (koi naya package nahi):
// - Escape band karta hai
// - adhoora form ho (isDirty) to band karne se pehle poochhta hai
// - khulte hi pehla field focus
// requestClose() backdrop / X / Cancel sab par lagao.
export default function useDialogKeys({ isOpen, onClose, isDirty = false, busy = false, panelRef }) {
  const askingRef = useRef(false);
  const dirtyRef = useRef(isDirty);
  dirtyRef.current = isDirty;
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const requestClose = useCallback(async () => {
    if (askingRef.current || busyRef.current) return;
    if (dirtyRef.current) {
      askingRef.current = true;
      try {
        const ok = await confirmDialog({
          title: 'Discard changes?',
          message: 'What you entered in this form will be lost.',
          confirmLabel: 'Discard',
          tone: 'danger'
        });
        if (!ok) return;
      } finally {
        askingRef.current = false;
      }
    }
    onCloseRef.current?.();
  }, []);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || askingRef.current) return;
      e.preventDefault();
      requestClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, requestClose]);

  // Khulte hi pehla field (ya pehla button) focus
  useEffect(() => {
    if (!isOpen) return undefined;
    const t = setTimeout(() => {
      const panel = panelRef?.current;
      if (!panel || panel.contains(document.activeElement)) return;
      const el = panel.querySelector('input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])')
        || panel.querySelector('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])');
      el?.focus?.();
    }, 0);
    return () => clearTimeout(t);
  }, [isOpen, panelRef]);

  return requestClose;
}
