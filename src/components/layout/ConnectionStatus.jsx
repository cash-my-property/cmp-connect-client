import React, { useEffect, useRef, useState } from 'react';
import { CloudOff, RefreshCw, Wifi } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { getRealtimeStatus, RT_STATUS, onRealtime } from '../../services/realtime';

// Upar beech mein chhoti patti:
//   internet band → "You are offline…" (jab tak wapas na aaye)
//   live updates ka socket toota (pehle juda tha) → 4 second baad "Reconnecting…" (chhoti rukawat par kuch nahi)
//   wapas → 2.5s "Back online" / "Live updates are back"
// Socket kabhi juda hi nahi (server par band) → kuch nahi dikhta; polling chalti rehti hai.
const GRACE_MS = 4000;

export default function ConnectionStatus() {
  const { account } = useApp();
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  const [rt, setRt] = useState(getRealtimeStatus());
  const [showReconnecting, setShowReconnecting] = useState(false);
  const [back, setBack] = useState('');
  const wasDown = useRef(false);

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    const off = onRealtime(RT_STATUS, (s) => setRt(s || getRealtimeStatus()));
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); off(); };
  }, []);

  const reconnecting = rt.everConnected && rt.status === 'reconnecting';
  useEffect(() => {
    if (!reconnecting) { setShowReconnecting(false); return undefined; }
    const t = setTimeout(() => setShowReconnecting(true), GRACE_MS);
    return () => clearTimeout(t);
  }, [reconnecting]);

  const down = !online || showReconnecting;
  useEffect(() => {
    if (down) { wasDown.current = true; setBack(''); return undefined; }
    if (!wasDown.current) return undefined;
    wasDown.current = false;
    setBack(online ? 'Back online. Everything is up to date again.' : '');
    const t = setTimeout(() => setBack(''), 2500);
    return () => clearTimeout(t);
  }, [down, online]);

  if (!account) return null;
  if (!online) {
    return (
      <div className="conn-strip offline" role="status" aria-live="polite">
        <CloudOff size={15} /> You are offline. Changes will not save until the connection is back.
      </div>
    );
  }
  if (showReconnecting) {
    return (
      <div className="conn-strip" role="status" aria-live="polite">
        <RefreshCw size={15} className="spin" /> Reconnecting to live updates… Pages still work, they just refresh a little slower.
      </div>
    );
  }
  if (back) {
    return (
      <div className="conn-strip ok" role="status" aria-live="polite">
        <Wifi size={15} /> {back}
      </div>
    );
  }
  return null;
}
