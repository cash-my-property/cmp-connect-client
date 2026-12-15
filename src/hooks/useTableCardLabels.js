import { useEffect } from 'react';

// Phone: data tables are shown as one card per row (styles/mobile.css). Each cell needs its column name for the
// "Label   value" line, so copy the <th> text onto every <td> as data-label. The first labelled cell of a row is the
// card title (data-primary). Runs app-wide whenever rows change; only on phone widths.
const TABLES = 'table.data:not(.mob-keep-table), table.wal-table:not(.mob-keep-table), table.mob-cards';

function labelTable(table) {
  const heads = [...table.querySelectorAll(':scope > thead > tr:last-child > th')];
  if (!heads.length) return;
  const cols = [];
  heads.forEach((th) => {
    const span = Number(th.getAttribute('colspan')) || 1;
    const text = (th.innerText || th.textContent || '').replace(/\s+/g, ' ').trim();
    for (let i = 0; i < span; i += 1) cols.push(text);
  });
  table.querySelectorAll(':scope > tbody > tr').forEach((tr) => {
    let col = 0;
    let primaryDone = false;
    [...tr.children].forEach((td) => {
      const span = Number(td.getAttribute('colspan')) || 1;
      const label = span > 1 ? '' : cols[col] || '';
      if (td.getAttribute('data-label') !== label) td.setAttribute('data-label', label);
      const primary = Boolean(label) && !primaryDone;
      if (primary) primaryDone = true;
      if (primary !== td.hasAttribute('data-primary')) {
        if (primary) td.setAttribute('data-primary', '');
        else td.removeAttribute('data-primary');
      }
      col += span;
    });
  });
}

export default function useTableCardLabels() {
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(max-width: 640px)');
    let frame = 0;
    const run = () => {
      frame = 0;
      if (mq.matches) document.querySelectorAll(TABLES).forEach(labelTable);
    };
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(run); };
    // childList only: our own attribute writes don't re-trigger the observer
    const obs = new MutationObserver(schedule);
    obs.observe(document.body, { childList: true, subtree: true });
    mq.addEventListener?.('change', schedule);
    schedule();
    return () => {
      obs.disconnect();
      mq.removeEventListener?.('change', schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);
}
