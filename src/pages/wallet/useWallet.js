import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { cmpConnectApi, QUOTA_EVENT } from '../../services/cmpConnectApi';
import { RT_RESYNC, useRealtime } from '../../services/realtime';

// GET /billing/wallet — balance, is period ka jama/kharch, ledger (pages).
// Publish ke baad (QUOTA_EVENT) khud dobara parhta hai.
export default function useWallet({ page = 1, limit = 50 } = {}) {
  const { account } = useApp();
  const [state, setState] = useState({ loading: Boolean(account?.id), error: '', data: null });
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (!account?.id) { setState({ loading: false, error: '', data: null }); return; }
    const n = ++seq.current;
    setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const res = await cmpConnectApi.getWallet({ page, limit }, { _silent: true });
      if (n === seq.current) setState({ loading: false, error: '', data: res?.data || null });
    } catch (err) {
      if (n === seq.current) setState({ loading: false, error: err?.message || 'Could not load credits.', data: null });
    }
  }, [account?.id, page, limit]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const on = () => load();
    window.addEventListener(QUOTA_EVENT, on);
    return () => window.removeEventListener(QUOTA_EVENT, on);
  }, [load]);

  // Real-time: credits kate / jama / expire hue (ya socket reconnect) → khata dobara
  useRealtime(['wallet:changed', RT_RESYNC], () => load());

  return { ...state, reload: load };
}
