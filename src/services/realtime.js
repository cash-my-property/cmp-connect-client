// CMP Connect real-time — Socket.io namespace /cmp-connect (backend connectRealtimeService)
// Web: login cookie (cmpc_at) khud jati hai (withCredentials). Rooms server khud join karata hai.
// Ek hi connection poori app ke liye: AppContext login par start(), logout par stop().
// Screens useRealtime('event', handler) se sunti hain; socket na chale to unki polling chalti rehti hai.
import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { getBaseUrl, cmpConnectApi } from './cmpConnectApi';

export const RT_EVENTS = [
  'notification:new', 'message:new', 'message:read', 'conversation:updated',
  'billing:request', 'billing:subscription', 'wallet:changed', 'lead:new', 'rto:offer', 'rto:status',
  'spotlight:update'
];
// Reconnect par sab screens apna data dobara parh len (beech mein events chhoot gaye honge)
export const RT_RESYNC = 'cmp:realtime-resync';

let socket = null;
const listeners = new Map(); // event → Set(handler)

// Connection ka haal (ConnectionStatus strip ke liye): idle · connecting · connected · reconnecting · stopped
export const RT_STATUS = 'cmp:realtime-status';
let status = 'idle';
let everConnected = false;
// Session (cmpc_at, 15 min) khatam ho jaye to ek dafa refresh karke dobara judo; refresh bhi fail ho tab hi band
let refreshTried = false;
let refreshing = false;
const setStatus = (next) => { if (status === next) return; status = next; fire(RT_STATUS, { status, everConnected }); };
export const getRealtimeStatus = () => ({ status, everConnected });

const fire = (event, payload) => {
  const set = listeners.get(event);
  if (!set) return;
  set.forEach((fn) => { try { fn(payload); } catch { /* ek screen ki ghalti baqi ko na roke */ } });
};

// API "https://testapi.cmpdubai.com/api" → socket host "https://testapi.cmpdubai.com"
// VITE_SOCKET_URL ho to wahi (socket alag host par ho / local test)
function socketHost() {
  const env = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_SOCKET_URL : '';
  if (env) return String(env).trim().replace(/\/+$/, '');
  try { return new URL(getBaseUrl(), window.location.origin).origin; } catch { return window.location.origin; }
}

export function startRealtime() {
  if (socket || typeof window === 'undefined') return socket;
  socket = io(`${socketHost()}/cmp-connect`, {
    withCredentials: true,
    transports: ['websocket', 'polling'],
    reconnectionDelay: 2000,
    reconnectionDelayMax: 30000
  });
  setStatus('connecting');
  socket.on('connect', () => { everConnected = true; refreshTried = false; setStatus('connected'); });
  // Server ne khud band kiya (session khatam) → socket.io dobara nahi judta; baqi sab mein khud koshish karta hai
  socket.on('disconnect', (reason) => { setStatus(reason === 'io client disconnect' || reason === 'io server disconnect' ? 'stopped' : 'reconnecting'); });
  RT_EVENTS.forEach((ev) => socket.on(ev, (payload) => fire(ev, payload)));
  socket.on('ready', (info) => fire('ready', info));
  socket.on('connect_error', (err) => {
    // Session khatam → baar baar koshish bekaar; REST ka 401 user ko login par le jayega
    if (/log in|session/i.test(err?.message || '')) {
      const s = socket;
      s?.disconnect();
      if (refreshTried || refreshing || !s) { setStatus('stopped'); return; }
      refreshTried = true;
      refreshing = true;
      setStatus('reconnecting');
      cmpConnectApi.refresh()
        .then(() => {
          // Beech mein logout (stopRealtime) ho gaya ho to kuch nahi
          if (socket !== s) return;
          s.connect();
          // Chhoote hue events — screens apna data dobara parh len
          fire(RT_RESYNC, null);
        })
        .catch(() => { if (socket === s) setStatus('stopped'); })
        .finally(() => { refreshing = false; });
      return;
    }
    if (everConnected) setStatus('reconnecting');
  });
  socket.io.on('reconnect', () => fire(RT_RESYNC, null));
  return socket;
}

export function stopRealtime() {
  if (!socket) return;
  socket.removeAllListeners();
  socket.io.removeAllListeners();
  socket.disconnect();
  socket = null;
  everConnected = false;
  refreshTried = false;
  setStatus('idle');
}

export const isRealtimeConnected = () => Boolean(socket?.connected);

export function onRealtime(event, fn) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(fn);
  return () => listeners.get(event)?.delete(fn);
}

/**
 * useRealtime('message:new', (payload) => …) — handler har render par taaza (ref), subscription ek dafa.
 * events: ek naam ya array. RT_RESYNC bhi de sakte ho (reconnect par).
 */
export function useRealtime(events, handler) {
  const ref = useRef(handler);
  useEffect(() => { ref.current = handler; }, [handler]);
  const key = Array.isArray(events) ? events.join('|') : events;
  useEffect(() => {
    const list = key.split('|');
    const offs = list.map((ev) => onRealtime(ev, (p) => ref.current?.(p, ev)));
    return () => offs.forEach((off) => off());
  }, [key]);
}
