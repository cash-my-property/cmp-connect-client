import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';

/**
 * useState jaisa, magar list ke filter / sort / view yaad rakhta hai (is browser mein, har user ka alag).
 *   const [sortBy, setSortBy] = usePersistentState('portfolio.sort', 'newest');
 * localStorage sirf suvidha: na chale (private window / band) to aam useState ki tarah chalta hai.
 * Search text yahan mat rakho — wo har dafa khali shuru hona chahiye.
 */
const keyFor = (userId, key) => `cmp_pref:${userId || 'anon'}:${key}`;
const read = (k, fallback) => {
  try {
    const raw = localStorage.getItem(k);
    if (raw == null) return fallback;
    const v = JSON.parse(raw);
    // Purani / ghalat qism ki value → default
    return typeof v === typeof fallback || fallback == null ? v : fallback;
  } catch { return fallback; }
};

export default function usePersistentState(key, initial) {
  const { account } = useApp();
  const k = keyFor(account?.id, key);
  const [value, setValue] = useState(() => read(k, initial));

  // User badla (logout / doosra login) → us ki apni pasand
  useEffect(() => { setValue(read(k, initial)); }, [k]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = useCallback((next) => {
    setValue((prev) => {
      const v = typeof next === 'function' ? next(prev) : next;
      try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* chhoro */ }
      return v;
    });
  }, [k]);

  return [value, set];
}
