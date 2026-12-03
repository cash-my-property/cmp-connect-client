import { useLocation } from 'react-router-dom';
import { useApp } from '../../context/AppContext';
import { useRealtime } from '../../services/realtime';
import { toast } from '../common/Feedback';

// Socket se nayi bell notification aaye to ek chhota toast — "Ahmed · CMP-101 · Open".
// Jis page par user pehle se hai (wahi thread / wahi link) wahan toast nahi — screen khud badal rahi hai.
const CRM_PREFIXES = ['/rto', '/properties', '/clients', '/messages', '/billing', '/pricing', '/developer', '/transactions', '/growth', '/wallet', '/team', '/members', '/account', '/help', '/activity'];
const isCrmPath = (url) => typeof url === 'string' && CRM_PREFIXES.some((p) => url === p || url.startsWith(`${p}/`) || url.startsWith(`${p}?`));
// /messages/:id → /clients/messages/:id (asal route)
// /insights/spotlight → /growth/spotlight (auction board)
const crmUrl = (url) => {
  if (typeof url !== 'string') return url;
  if (url.startsWith('/messages/')) return `/clients${url}`;
  if (url === '/insights/spotlight' || url.startsWith('/insights/spotlight?')) return url.replace('/insights/spotlight', '/growth/spotlight');
  return url;
};

const toneOf = (type = '') => {
  const t = String(type).toUpperCase();
  if (/PAYMENT_FAILED|CREDIT_LOW|CREDIT_EXPIR|BOUNCED|OUTBID|SPOTLIGHT_CANCELLED/.test(t)) return 'warning';
  if (/GRANTED|APPLIED|SPOTLIGHT_WON/.test(t)) return 'success';
  return 'info';
};

export default function RealtimeToasts() {
  const { pathname, search } = useLocation();
  const { account } = useApp();
  useRealtime('notification:new', (p) => {
    const n = p?.notification;
    if (!account || !n?.title) return;
    const url = crmUrl(n.data?.url);
    const here = `${pathname}${search}`;
    // Usi page par hain → screen real-time se khud update ho rahi hai
    if (url && (here === url || (url.split('?')[0] === pathname && /^\/clients\/messages\//.test(pathname)))) return;
    toast(n.body || '', {
      tone: toneOf(n.type),
      title: n.title,
      key: n.data?.conversationId ? `msg:${n.data.conversationId}` : null,
      action: url && isCrmPath(url) ? { label: 'Open', to: url } : null
    });
  });
  return null;
}
