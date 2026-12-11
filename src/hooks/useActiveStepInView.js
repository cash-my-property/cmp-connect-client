import { useEffect } from 'react';

// Phone: the wizard step list is one swipeable row (styles/mobile.css) — keep the current step in view.
export default function useActiveStepInView(step) {
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia?.('(max-width: 640px)').matches) return;
    const row = document.querySelector('.wizard-steps');
    const item = row?.children?.[Number(step) - 1];
    if (!row || !item) return;
    row.scrollTo({ left: Math.max(0, item.offsetLeft - row.offsetLeft - 16), behavior: 'smooth' });
  }, [step]);
}
