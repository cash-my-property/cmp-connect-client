import { friendlyError, NETWORK_ERROR } from '../utils/errorText';
/**
 * CMP Connect Registration & Onboarding API Client
 * Integrates all 7 Public / Registration Portal APIs from cmp-server:
 * 1. GET   /api/cmpConnect/check-existence
 * 2. POST  /api/cmpConnect/register
 * 3. GET   /api/cmpConnect/portal/:token
 * 4. GET   /api/cmpConnect/upload/:token
 * 5. PATCH /api/cmpConnect/upload/:token/details
 * 6. POST  /api/cmpConnect/upload/:token/documents/:docKey
 * 7. POST  /api/cmpConnect/upload/:token/submit
 */

export function getBaseUrl() {
  const envUrl =
    (typeof import.meta !== 'undefined' && import.meta.env?.NEXT_PUBLIC_API_URL) ||
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL) ||
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL) ||
    'https://testapi.cmpdubai.com/api';

  return String(envUrl).trim().replace(/\/+$/, '');
}

function resolveApiUrl(path) {
  const base = getBaseUrl();
  const cleanPath = path.startsWith('/') ? path : `/${path}`;

  // If base is empty, use relative path (e.g. /api/cmpConnect/register)
  if (!base) {
    return cleanPath;
  }

  // If base already ends with /api (e.g. https://testapi.cmpdubai.com/api)
  // and cleanPath starts with /api/, strip leading /api to avoid duplicate /api/api
  if (base.endsWith('/api') && cleanPath.startsWith('/api/')) {
    return `${base}${cleanPath.substring(4)}`;
  }

  return `${base}${cleanPath}`;
}

const DEVICE_ID_KEY = 'cmpc_device_id';
const AUTH_TOKEN_KEY = 'cmp_connect_auth_token';

/**
 * Returns or generates a unique persistent device ID for x-device-id header
 */
export function getDeviceId() {
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      if (typeof crypto !== 'undefined' && crypto.randomUUID) {
        id = crypto.randomUUID();
      } else {
        id = 'dev_' + Math.random().toString(36).substring(2, 12) + Date.now().toString(36);
      }
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch {
    return 'cmpc_device_default';
  }
}

// Backward compatibility helpers for token storage (cookies are primary)
export function getAuthToken() {
  try {
    // Sirf apni key — 'token'/'authToken' kisi aur app (same origin) ke ho sakte hain → ghalat Bearer, 401 loop
    const direct =
      localStorage.getItem(AUTH_TOKEN_KEY) ||
      sessionStorage.getItem(AUTH_TOKEN_KEY);
    if (direct) return direct;

    if (typeof document !== 'undefined' && document.cookie) {
      const match = document.cookie.match(/(?:^|;\s*)cmp_connect_auth_token=([^;]+)/);
      if (match && match[1]) {
        return decodeURIComponent(match[1]);
      }
    }
    return null;
  } catch {
    return null;
  }
}

// rememberMe abhi istemal nahi hota (dono storages mein save) — signature callers ke liye same
export function setAuthToken(token, _rememberMe = null) {
  try {
    if (token) {
      localStorage.setItem(AUTH_TOKEN_KEY, token);
      sessionStorage.setItem(AUTH_TOKEN_KEY, token);
    } else {
      clearAuthToken();
    }
  } catch (e) {
    console.error('[cmpConnectApi] Failed to set auth token:', e);
  }
}

export function clearAuthToken() {
  try {
    localStorage.removeItem(AUTH_TOKEN_KEY);
    sessionStorage.removeItem(AUTH_TOKEN_KEY);
  } catch (e) {
    console.error('[cmpConnectApi] Failed to clear auth token:', e);
  }
}

// Single in-flight token refresh promise (shared across concurrent requests)
let activeRefreshPromise = null;

async function executeTokenRefresh() {
  if (activeRefreshPromise) {
    return activeRefreshPromise;
  }

  activeRefreshPromise = (async () => {
    try {
      const url = resolveApiUrl('/api/cmpConnect/auth/refresh');
      const res = await fetch(url, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'x-device-id': getDeviceId()
        }
      });

      if (!res.ok) {
        const data = await res.json().catch(() => null);
        const err = new Error(data?.message || 'Session refresh failed');
        err.status = res.status;
        throw err;
      }

      const data = await res.json();
      return data;
    } finally {
      activeRefreshPromise = null;
    }
  })();

  return activeRefreshPromise;
}

/**
 * Generic request helper with credentials: 'include' (httpOnly cookies) and single in-flight 401 refresh
 */
// "Pehli 5 muft" — in calls ke baad free-allowance counter badal sakta hai
export const QUOTA_EVENT = 'cmp_connect_quota_changed';
// Credits kaatne wali calls → header ka balance foran dobara (RTO / project placement, spotlight offer bhi)
const QUOTA_ENDPOINT = /\/api\/cmpConnect\/(listings\/[^/]+\/(publish|approve|submit|feature|premium|boost|refresh)|listings\/bulk|billing\/topups\/verify|rto\/properties\/[^/]+\/(submit|feature|premium|boost)|developer\/projects(\/[^/]+(\/(feature|premium))?)?|insights\/spotlight\/bids)$/;

async function apiRequest(endpoint, options = {}) {
  const url = resolveApiUrl(endpoint);
  const headers = { ...options.headers };

  // Always send device ID for session tracking and new device alerts
  const deviceId = getDeviceId();
  if (deviceId && !headers['x-device-id']) {
    headers['x-device-id'] = deviceId;
  }

  // If token is provided explicitly (e.g. mobile or legacy), attach Bearer header
  const token = options.token || getAuthToken();
  if (token && token !== 'cookie_session_active' && !headers['Authorization']) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  // If body is NOT FormData, set JSON Content-Type
  if (options.body && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }

  try {
    // Every call sends httpOnly cookies via credentials: 'include'
    const response = await fetch(url, {
      ...options,
      credentials: 'include',
      headers
    });

    const contentType = response.headers.get('content-type') || '';
    let data;
    if (contentType.includes('application/json')) {
      data = await response.json();
    } else {
      data = await response.text();
    }

    // Muft slot kharch ho sakta hai (publish / RTO submit / project save) → counter dobara parho
    const method = (options.method || 'GET').toUpperCase();
    if (
      (method === 'POST' || method === 'PATCH') &&
      (response.ok || response.status === 402) &&
      QUOTA_ENDPOINT.test(endpoint.split('?')[0]) &&
      typeof window !== 'undefined'
    ) {
      // Project save 200 deta hai magar submit ruk sakta hai: data.blocked { code, message, details } → 402 jaisa batao
      const blocked = response.ok ? data?.data?.blocked : null;
      window.dispatchEvent(new CustomEvent(QUOTA_EVENT, {
        detail: blocked
          ? { status: 402, code: blocked.code || null, details: blocked.details || null, message: blocked.message || null }
          : { status: response.status, code: data?.code || null, details: data?.details || null, message: data?.message || null }
      }));
    }

    if (!response.ok) {
      // Technical server text (HTTP 500, Cast to ObjectId…) → saaf jumla; asal text err.rawMessage mein
      const rawMsg = data?.message || data?.error || (typeof data === 'string' ? data : `HTTP ${response.status}`);
      const errorMsg = friendlyError(response.status, data);
      const err = new Error(errorMsg);
      err.rawMessage = rawMsg;
      err.status = response.status;
      err.data = data;

      // Handle 401: Auto-refresh once if not already retried and not an auth entry point
      const isAuthPath =
        endpoint.includes('/auth/login') ||
        endpoint.includes('/auth/refresh') ||
        endpoint.includes('/auth/forgot-password') ||
        endpoint.includes('/auth/reset-password') ||
        endpoint.includes('/auth/logout') ||
        endpoint.includes('/auth/invite') ||
        endpoint.includes('/auth/2fa');

      const isRtoPath = endpoint.includes('/cmpConnect/rto');

      if (response.status === 401 && !isAuthPath && !options._retry) {
        if (options._ignoreAuthRedirect) {
          throw err;
        }

        // Access token expire (15 min) → refresh, phir original request ek dafa dobara. RTO pe bhi.
        try {
          await executeTokenRefresh();
        } catch {
          // RTO endpoints session wipe / logout nahi karte (sirf error)
          if (isRtoPath) throw err;
          clearAuthToken();
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('cmp_connect_unauthorized', {
                detail: { message: errorMsg || 'Your session has ended. Please log in again.' }
              })
            );
          }
          throw err;
        }
        // Refresh ho gaya → retry. Retry ka apna error (500, 404…) seedha upar — logout nahi.
        return apiRequest(endpoint, { ...options, _retry: true });
      }

      throw err;
    }

    // 200 magar HTML (proxy / SPA fallback) → kamyabi nahi; warna page khaali "sab theek" dikhata
    if (typeof data === 'string' && /^\s*</.test(data)) {
      const err = new Error('The server sent an unexpected response. Please try again in a moment.');
      err.status = response.status;
      err.rawMessage = data.slice(0, 200);
      err.data = null;
      throw err;
    }

    // Kuch save hua (form / listing / RTO / project) → "unsaved changes" wale page apni baseline taaza karen
    // body bhi detail mein: page dekh sake ke kya save hua (sirf photo upload ≠ poora form)
    if (method !== 'GET' && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('cmp:saved', { detail: { endpoint: endpoint.split('?')[0], method, body: typeof options.body === 'string' ? options.body : null } }));
    }

    return data;
  } catch (error) {
    // fetch khud fail (internet / CORS / server band) → status nahi hota
    if (error instanceof TypeError && error.status == null) {
      const net = new Error(NETWORK_ERROR);
      net.status = 0;
      net.network = true;
      net.rawMessage = error.message;
      if (!options._silent) console.error(`[cmpConnectApi] Network error on ${options.method || 'GET'} ${url}:`, error);
      throw net;
    }
    if (!options._silent && error.status !== 401) {
      console.error(`[cmpConnectApi] Error on ${options.method || 'GET'} ${url}:`, error);
    }
    throw error;
  }
}

export const cmpConnectApi = {
  /**
   * 1. Check Existence (Pre-check)
   * GET /api/cmpConnect/check-existence?type=AGENCY&orn=... | ?type=DEVELOPER&companyName=...&email=...
   */
  async checkExistence({ type, orn, companyName, email, officeNumber }) {
    const params = new URLSearchParams();
    if (type) params.append('type', type);

    if (type === 'AGENCY') {
      if (orn) params.append('orn', orn.trim());
    } else if (type === 'DEVELOPER') {
      if (companyName && companyName.trim()) params.append('companyName', companyName.trim());
      if (email && email.trim()) params.append('email', email.trim().toLowerCase());
      // DLD office number mil jaye to whitelist exact match
      if (officeNumber && String(officeNumber).trim()) params.append('officeNumber', String(officeNumber).trim());
    }

    return apiRequest(`/api/cmpConnect/check-existence?${params.toString()}`, {
      method: 'GET'
    });
  },

  /**
   * 2. Step 1: Submit Registration Request
   * POST /api/cmpConnect/register
   */
  async register(payload) {
    return apiRequest('/api/cmpConnect/register', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  /**
   * 3. Hosted Portal URL (standalone HTML page)
   * GET /api/cmpConnect/portal/:token
   */
  getPortalUrl(token) {
    return resolveApiUrl(`/api/cmpConnect/portal/${token}`);
  },

  /**
   * 4. Fetch Portal State (Fields, Document requirements, Upload status)
   * GET /api/cmpConnect/upload/:token
   */
  async getPortal(token) {
    return apiRequest(`/api/cmpConnect/upload/${token}`, {
      method: 'GET'
    });
  },

  /**
   * 5. Save Details (Step 2 form fields)
   * PATCH /api/cmpConnect/upload/:token/details
   */
  async saveDetails(token, details) {
    return apiRequest(`/api/cmpConnect/upload/${token}/details`, {
      method: 'PATCH',
      body: JSON.stringify(details)
    });
  },

  /**
   * 6. Upload a Single Document
   * POST /api/cmpConnect/upload/:token/documents/:docKey
   * Expects multipart/form-data with field name "file"
   */
  async uploadDocument(token, docKey, file) {
    const formData = new FormData();
    formData.append('file', file);

    return apiRequest(`/api/cmpConnect/upload/${token}/documents/${docKey}`, {
      method: 'POST',
      body: formData
    });
  },

  /**
   * 7. Final Submission (Submit for CMP Compliance Review)
   * POST /api/cmpConnect/upload/:token/submit
   */
  async submit(token) {
    return apiRequest(`/api/cmpConnect/upload/${token}/submit`, {
      method: 'POST'
    });
  },

  /**
   * 8. CMP Connect Login
   * POST /api/cmpConnect/auth/login
   */
  async login({ email, password }) {
    return apiRequest('/api/cmpConnect/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: email ? email.trim().toLowerCase() : '',
        password
      })
    });
  },

  /**
   * 2FA (org Security switch on + naya device): login { twoFactorRequired, email, codeValidMinutes } deta hai,
   * phir email wala 6-digit code yahan. Wahi device (x-device-id) zaroori. Sahi code → session cookies (asli login).
   * POST /api/cmpConnect/auth/2fa/verify — { email, code }
   */
  async verifyTwoFactor({ email, code }) {
    return apiRequest('/api/cmpConnect/auth/2fa/verify', {
      method: 'POST',
      body: JSON.stringify({ email: String(email || '').trim().toLowerCase(), code: String(code || '').trim() })
    });
  },

  /** POST /api/cmpConnect/auth/2fa/resend — { email } (60 sec gap, 429 agar jaldi) */
  async resendTwoFactor({ email }) {
    return apiRequest('/api/cmpConnect/auth/2fa/resend', {
      method: 'POST',
      body: JSON.stringify({ email: String(email || '').trim().toLowerCase() })
    });
  },

  /**
   * Refresh session tokens (httpOnly cookies)
   * POST /api/cmpConnect/auth/refresh
   */
  async refresh() {
    return executeTokenRefresh();
  },

  /**
   * Logout current session & clear cookies
   * POST /api/cmpConnect/auth/logout
   */
  async logout() {
    try {
      return await apiRequest('/api/cmpConnect/auth/logout', {
        method: 'POST',
        _silent: true
      });
    } finally {
      clearAuthToken();
    }
  },

  /**
   * Logout all devices / revoke all sessions
   * POST /api/cmpConnect/auth/logout-all
   */
  async logoutAll() {
    return apiRequest('/api/cmpConnect/auth/logout-all', {
      method: 'POST'
    });
  },

  /**
   * List active sessions and devices
   * GET /api/cmpConnect/auth/sessions
   */
  async listSessions() {
    return apiRequest('/api/cmpConnect/auth/sessions', {
      method: 'GET'
    });
  },

  /**
   * Revoke a specific session
   * DELETE /api/cmpConnect/auth/sessions/:sessionId
   */
  async deleteSession(sessionId) {
    return apiRequest(`/api/cmpConnect/auth/sessions/${sessionId}`, {
      method: 'DELETE'
    });
  },

  /**
   * Forgot password request (always returns 200 with standard message)
   * POST /api/cmpConnect/auth/forgot-password
   */
  async forgotPassword({ email }) {
    return apiRequest('/api/cmpConnect/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({
        email: email ? email.trim().toLowerCase() : ''
      })
    });
  },

  /**
   * Verify reset password token on page load
   * GET /api/cmpConnect/auth/reset-password/:token
   */
  async verifyResetToken(token) {
    return apiRequest(`/api/cmpConnect/auth/reset-password/${encodeURIComponent(token)}`, {
      method: 'GET'
    });
  },

  /**
   * Submit new password with reset token
   * POST /api/cmpConnect/auth/reset-password
   */
  async resetPassword({ token, password }) {
    return apiRequest('/api/cmpConnect/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({
        token,
        password
      })
    });
  },

  /**
   * Team invite details (public verification)
   * GET /api/cmpConnect/auth/invite/:token
   */
  async getInviteDetails(token) {
    return apiRequest(`/api/cmpConnect/auth/invite/${encodeURIComponent(token)}`, {
      method: 'GET'
    });
  },

  /**
   * Accept team invite and set initial password
   * POST /api/cmpConnect/auth/accept-invite
   */
  async acceptInvite({ token, password }) {
    return apiRequest('/api/cmpConnect/auth/accept-invite', {
      method: 'POST',
      body: JSON.stringify({
        token,
        password
      })
    });
  },

  /**
   * 9. CMP Connect Change Password (Mandatory on first login or user request)
   * POST /api/cmpConnect/auth/change-password
   */
  async changePassword({ currentPassword, newPassword }, token) {
    return apiRequest('/api/cmpConnect/auth/change-password', {
      method: 'POST',
      token,
      body: JSON.stringify({
        currentPassword,
        newPassword
      })
    });
  },

  /**
   * 10. CMP Connect Current Session
   * GET /api/cmpConnect/auth/me
   */
  async getMe(token, options = {}) {
    return apiRequest('/api/cmpConnect/auth/me', {
      method: 'GET',
      token,
      ...options
    });
  },

  /**
   * Free allowance ("pehli 5 muft") — sirf wahi kismein jo account par lagti hain
   * GET /api/cmpConnect/free-allowance → { LISTING, RTO } (agency) · { LISTING, PROJECT } (developer)
   */
  async getFreeAllowance(options = {}) {
    return apiRequest('/api/cmpConnect/free-allowance', { method: 'GET', ...options });
  },

  // Subscription packages (Pricing page) — khula endpoint, login nahi chahiye.
  // Qeemat server banata hai; page par koi hisaab nahi.
  async getPublicPackages(options = {}) {
    return apiRequest('/api/cmpConnect/public/packages', { method: 'GET', _ignoreAuthRedirect: true, ...options });
  },

  // ── Billing (Stripe) — /api/cmpConnect/billing/* ──
  // Company ka plan (ya null). ACTIVE/TRIALING = chalu, PAST_DUE/UNPAID = payment overdue.
  async getSubscription(options = {}) {
    return apiRequest('/api/cmpConnect/billing/subscription', { method: 'GET', ...options });
  },
  // Owner ko Stripe invoices bhi (number, status, amount, pdfUrl, hostedUrl); baqi ko field aati hi nahi
  async getSubscriptionWithInvoices(limit = 24, options = {}) {
    return apiRequest(`/api/cmpConnect/billing/subscription?include=invoices&limit=${limit}`, { method: 'GET', ...options });
  },
  // Rate card: featured / premium / refresh kitne credits ({ key, title, desc, credits, durationDays })
  async getCreditRates(options = {}) {
    return apiRequest('/api/cmpConnect/billing/rates', { method: 'GET', ...options });
  },
  // Top-up packs (ek dafa ki kharidari, credits kabhi expire nahi)
  async getTopupPacks(options = {}) {
    return apiRequest('/api/cmpConnect/billing/topups', { method: 'GET', ...options });
  },
  // Owner: top-up kharido → Stripe Checkout (mode=payment) → { url }
  async startTopupCheckout(key, paths = {}, options = {}) {
    return apiRequest('/api/cmpConnect/billing/topups/checkout', { method: 'POST', body: JSON.stringify({ key, ...paths }), ...options });
  },
  // Top-up ke baad: { checkout, paid, credits, wallet: { balance } }
  async verifyTopup(sessionId, options = {}) {
    return apiRequest('/api/cmpConnect/billing/topups/verify', { method: 'POST', body: JSON.stringify({ sessionId }), ...options });
  },
  // Paid placement (credits): FEATURED / PREMIUM — live listing par, 402 INSUFFICIENT_CREDITS
  async featureListing(id, options = {}) {
    return apiRequest(`/api/cmpConnect/listings/${id}/feature`, { method: 'POST', ...options });
  },
  async premiumListing(id, options = {}) {
    return apiRequest(`/api/cmpConnect/listings/${id}/premium`, { method: 'POST', ...options });
  },
  // Smart Boost (rate: GET /billing/rates key "boost") — 200 listing detail { placement: BOOST, boostedUntil, can.boost }
  // 402 INSUFFICIENT_CREDITS { needed, balance } · 409 Featured / Premium pehle se laga hai
  async boostListing(id, options = {}) {
    return apiRequest(`/api/cmpConnect/listings/${id}/boost`, { method: 'POST', ...options });
  },
  // Kitne credits lagenge — wahi engine jo publish par kaatta hai.
  // { location, offering: SALE|RENT } → { location{name}, match, net, vat, total, credits, rate{credits, aedPerCredit} }
  // 409 = is location ka price set nahi (admin fallback BLOCK)
  async getPricingQuote({ location, offering }, options = {}) {
    return apiRequest(`/api/cmpConnect/pricing/quote${toQuery({ location, offering })}`, { method: 'GET', _silent: true, ...options });
  },
  // ── Messages (buyer ↔ agent threads) — /messages ──
  // { status OPEN|CLOSED, unread 1, agentId, listingId, search, page, limit } → { data, counts{OPEN,CLOSED,unreadMessages,unreadThreads}, pagination }
  async listConversations(params = {}, options = {}) {
    return apiRequest(`/api/cmpConnect/messages${toQuery(params)}`, { method: 'GET', ...options });
  },
  // { threads, messages } — sidebar / tab badge
  async getMessagesUnreadCount(options = {}) {
    return apiRequest('/api/cmpConnect/messages/unread-count', { method: 'GET', _silent: true, ...options });
  },
  // Thread + messages (khulte hi buyer ke messages read)
  async getConversation(id, params = {}, options = {}) {
    return apiRequest(`/api/cmpConnect/messages/${id}${toQuery(params)}`, { method: 'GET', ...options });
  },
  async replyConversation(id, text, options = {}) {
    return apiRequest(`/api/cmpConnect/messages/${id}/reply`, { method: 'POST', body: JSON.stringify({ text }), ...options });
  },
  async assignConversation(id, agentId, options = {}) {
    return apiRequest(`/api/cmpConnect/messages/${id}/assign`, { method: 'PATCH', body: JSON.stringify({ agentId }), ...options });
  },
  // action: 'close' | 'reopen'
  async setConversationStatus(id, action, options = {}) {
    return apiRequest(`/api/cmpConnect/messages/${id}/${action}`, { method: 'POST', ...options });
  },
  // Bani hui listing ka daam (uski location + purpose se)
  async getListingPrice(id, options = {}) {
    return apiRequest(`/api/cmpConnect/listings/${id}/price`, { method: 'GET', _silent: true, ...options });
  },
  // Credit return requests (credits.return_request): { data, counts{PENDING,APPROVED,REJECTED,CANCELLED}, pagination }
  async listCreditReturns(params = {}, options = {}) {
    return apiRequest(`/api/cmpConnect/billing/refunds${toQuery(params)}`, { method: 'GET', ...options });
  },
  // { credits, reason, ledgerEntryId? | listingId? }
  async createCreditReturn(payload, options = {}) {
    return apiRequest('/api/cmpConnect/billing/refunds', { method: 'POST', body: JSON.stringify(payload), ...options });
  },
  async cancelCreditReturn(id, options = {}) {
    return apiRequest(`/api/cmpConnect/billing/refunds/${id}/cancel`, { method: 'POST', ...options });
  },
  // Company ke contracts (admin upload karta hai): { data: [{ id, number, title, products, startDate, endDate, status, pdfUrl, fileName, notes }] }
  async listContracts(options = {}) {
    return apiRequest('/api/cmpConnect/billing/contracts', { method: 'GET', ...options });
  },
  // Credits ka khata: balance, is period ka jama/kharch, history (GRANT/DEDUCT/REVERSAL/ADJUST/EXPIRE)
  async getWallet({ page = 1, limit = 50 } = {}, options = {}) {
    return apiRequest(`/api/cmpConnect/billing/wallet?page=${page}&limit=${limit}`, { method: 'GET', ...options });
  },
  // { key: 'pro-yearly' } → { url } Stripe ka hosted checkout page
  // successPath / cancelPath: sirf path — origin backend khud lagata hai
  async startCheckout(key, options = {}, paths = {}) {
    return apiRequest('/api/cmpConnect/billing/checkout', { method: 'POST', body: JSON.stringify({ key, ...paths }), ...options });
  },
  // Stripe se wapas aane par (/billing?checkout=success&session_id=…) — webhook ka intezar nahi
  async verifyCheckout(sessionId, options = {}) {
    return apiRequest('/api/cmpConnect/billing/verify', { method: 'POST', body: JSON.stringify({ sessionId }), ...options });
  },
  // Plan badalna (upgrade / downgrade) — CMP approve karta hai (ya policy se foran lagta hai)
  // GET → { data: [row], pending: row | null } · row = { id, status, direction, from, to, effectiveAt, error, … }
  async listPlanChanges(options = {}) {
    return apiRequest('/api/cmpConnect/billing/plan-changes', { method: 'GET', ...options });
  },
  // { key, note? } (Owner) → 201 { data: row } — status PENDING (CMP ka intezar) ya APPLIED
  async requestPlanChange(payload, options = {}) {
    return apiRequest('/api/cmpConnect/billing/plan-changes', { method: 'POST', body: JSON.stringify(payload), ...options });
  },
  async cancelPlanChange(id, options = {}) {
    return apiRequest(`/api/cmpConnect/billing/plan-changes/${id}/cancel`, { method: 'POST', ...options });
  },
  // Stripe billing portal — card, invoices, cancel → { url } (plan badalna ab yahan nahi: changeTo = 410)
  // body: { returnPath? } aam portal · { cancel: true } cancel flow → /billing/success?change=cancelled
  async openBillingPortal(options = {}, body = {}) {
    return apiRequest('/api/cmpConnect/billing/portal', { method: 'POST', body: JSON.stringify(body), ...options });
  },

  // ─────────────────────────────────────────────────────────────
  // TEAM: MEMBERS (users.html)
  // ─────────────────────────────────────────────────────────────

  /**
   * 11. List Team Members
   * GET /api/cmpConnect/team/members?search=&roleId=&status=&page=&limit=
   */
  async listMembers(params = {}, token) {
    const query = new URLSearchParams();
    if (params.search) query.append('search', params.search);
    if (params.roleId) query.append('roleId', params.roleId);
    if (params.status && params.status !== 'all') query.append('status', params.status);
    if (params.page) query.append('page', params.page);
    if (params.limit) query.append('limit', params.limit);

    const queryString = query.toString();
    const endpoint = `/api/cmpConnect/team/members${queryString ? `?${queryString}` : ''}`;
    return apiRequest(endpoint, {
      method: 'GET',
      token
    });
  },

  /**
   * 12. Check Team Invite Field Existence (Email, Mobile, BRN)
   * GET /api/cmpConnect/team/check-existence?email=&mobile=&brn=
   */
  async checkTeamExistence({ email, mobile, brn } = {}, token) {
    const params = new URLSearchParams();
    if (email && String(email).trim()) {
      params.append('email', String(email).trim().toLowerCase());
    }
    if (mobile && String(mobile).trim()) {
      params.append('mobile', String(mobile).trim());
    }
    if (brn && String(brn).trim()) {
      params.append('brn', String(brn).trim());
    }

    const queryString = params.toString();
    const endpoint = `/api/cmpConnect/team/check-existence${queryString ? `?${queryString}` : ''}`;
    return apiRequest(endpoint, {
      method: 'GET',
      token
    });
  },

  /**
   * Check BRN existence against DLD broker list (legacy)
   * GET /api/cmpConnect/team/check-brn?brn=50318
   */
  async checkBrn(brn, token) {
    const cleanBrn = encodeURIComponent(String(brn || '').trim());
    return apiRequest(`/api/cmpConnect/team/check-brn?brn=${cleanBrn}`, {
      method: 'GET',
      token
    });
  },

  /**
   * 13. Invite New Team Member
   * POST /api/cmpConnect/team/invite
   */
  async inviteMember(data, token) {
    return apiRequest('/api/cmpConnect/team/invite', {
      method: 'POST',
      token,
      body: JSON.stringify(data)
    });
  },

  /**
   * 13. Resend Member Invite Email
   * POST /api/cmpConnect/team/members/:id/resend-invite
   */
  async resendInvite(memberId, token) {
    return apiRequest(`/api/cmpConnect/team/members/${memberId}/resend-invite`, {
      method: 'POST',
      token
    });
  },

  /**
   * 14. Change Member Role
   * PATCH /api/cmpConnect/team/members/:id/role
   */
  async changeMemberRole(memberId, roleId, token) {
    return apiRequest(`/api/cmpConnect/team/members/${memberId}/role`, {
      method: 'PATCH',
      token,
      body: JSON.stringify({ roleId })
    });
  },

  /**
   * 15. Set Member Status (Active / Inactive)
   * PATCH /api/cmpConnect/team/members/:id/status
   */
  async setMemberStatus(memberId, status, token) {
    return apiRequest(`/api/cmpConnect/team/members/${memberId}/status`, {
      method: 'PATCH',
      token,
      body: JSON.stringify({ status })
    });
  },

  /**
   * Request BRN Verification for Team Member (agencies only)
   * POST /api/cmpConnect/team/members/:id/request-verification
   */
  async requestMemberVerification(memberId, { brn, brnExpiry } = {}, token) {
    return apiRequest(`/api/cmpConnect/team/members/${memberId}/request-verification`, {
      method: 'POST',
      token,
      body: JSON.stringify({
        brn: String(brn || '').trim(),
        ...(brnExpiry ? { brnExpiry } : {})
      })
    });
  },

  async requestBrnVerification(memberId, payload, token) {
    return this.requestMemberVerification(memberId, payload, token);
  },

  /**
   * Get Member Details (Account, Public Profile, Licences, Away Mode, Permissions)
   * GET /api/cmpConnect/team/members/:id
   */
  async getMember(memberId, token) {
    return apiRequest(`/api/cmpConnect/team/members/${memberId}`, {
      method: 'GET',
      token
    });
  },

  /**
   * Update Member Account Details (firstName, lastName, mobile, email)
   * PATCH /api/cmpConnect/team/members/:id
   */
  async updateMemberAccount(memberId, data, token) {
    return apiRequest(`/api/cmpConnect/team/members/${memberId}`, {
      method: 'PATCH',
      token,
      body: JSON.stringify(data)
    });
  },

  /**
   * Update Member Public Profile, Licences & About Me
   * PATCH /api/cmpConnect/team/members/:id/profile
   */
  async updateMemberProfile(memberId, data, token) {
    return apiRequest(`/api/cmpConnect/team/members/${memberId}/profile`, {
      method: 'PATCH',
      token,
      body: JSON.stringify(data)
    });
  },

  /**
   * Get Signed Upload Signature for Member Profile Photo
   * GET /api/cmpConnect/team/members/:id/photo-signature
   */
  async getMemberPhotoSignature(memberId, token) {
    return apiRequest(`/api/cmpConnect/team/members/${memberId}/photo-signature`, {
      method: 'GET',
      token
    });
  },

  /**
   * Upload Member Profile Photo to Cloudinary using signed upload
   */
  async uploadMemberPhoto(file, sig) {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('api_key', sig.apiKey);
    formData.append('timestamp', sig.timestamp);
    formData.append('signature', sig.signature);
    formData.append('folder', sig.folder);

    const res = await fetch(`https://api.cloudinary.com/v1_1/${sig.cloudName}/auto/upload`, {
      method: 'POST',
      body: formData
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error?.message || 'Profile photo upload failed.');
    }

    const data = await res.json();
    return {
      url: data.secure_url || data.url,
      public_id: data.public_id
    };
  },

  /**
   * Get Broker / Team Leaderboard (Listings)
   * GET /api/cmpConnect/team/leaderboard?search=&platform=
   */
  async getLeaderboard(params = {}, token) {
    const query = new URLSearchParams();
    if (params.search) query.append('search', params.search);
    if (params.platform) query.append('platform', params.platform);

    const qs = query.toString() ? `?${query.toString()}` : '';
    return apiRequest(`/api/cmpConnect/team/leaderboard${qs}`, {
      method: 'GET',
      token
    });
  },

  /**
   * Get Real Time Offer Leaderboard (sorted by RTO sold, sold value, live)
   * GET /api/cmpConnect/team/leaderboard?platform=rto&search=
   */
  async getRtoLeaderboard(params = {}, token) {
    const query = new URLSearchParams();
    query.append('platform', 'rto');
    if (params.search) query.append('search', params.search);

    return apiRequest(`/api/cmpConnect/team/leaderboard?${query.toString()}`, {
      method: 'GET',
      token
    });
  },

  /**
   * Get Agent Summary (Performance, Away Mode, Live Properties, Transactions)
   * GET /api/cmpConnect/team/members/:id/summary
   */
  async getMemberSummary(memberId, token) {
    return apiRequest(`/api/cmpConnect/team/members/${memberId}/summary`, {
      method: 'GET',
      token
    });
  },

  /**
   * Set Member Away Mode
   * PATCH /api/cmpConnect/team/members/:id/away
   * Payload: { away: boolean }
   */
  async setMemberAway(memberId, away, token) {
    return apiRequest(`/api/cmpConnect/team/members/${memberId}/away`, {
      method: 'PATCH',
      token,
      body: JSON.stringify({ away: Boolean(away) })
    });
  },

  // ─────────────────────────────────────────────────────────────
  // TEAM: ROLES & ACCESS (roles.html)
  // ─────────────────────────────────────────────────────────────

  /**
   * 16. List Roles & Permission Matrix
   * GET /api/cmpConnect/roles
   */
  async listRoles(token) {
    return apiRequest('/api/cmpConnect/roles', {
      method: 'GET',
      token
    });
  },

  /**
   * 17. Create Custom Role
   * POST /api/cmpConnect/roles/custom
   */
  async createCustomRole(data, token) {
    return apiRequest('/api/cmpConnect/roles/custom', {
      method: 'POST',
      token,
      body: JSON.stringify(data)
    });
  },

  /**
   * 18. Update Custom Role
   * PATCH /api/cmpConnect/roles/custom/:id
   */
  async updateCustomRole(roleId, data, token) {
    return apiRequest(`/api/cmpConnect/roles/custom/${roleId}`, {
      method: 'PATCH',
      token,
      body: JSON.stringify(data)
    });
  },

  /**
   * 19. Delete Custom Role
   * DELETE /api/cmpConnect/roles/custom/:id
   */
  async deleteCustomRole(roleId, token) {
    return apiRequest(`/api/cmpConnect/roles/custom/${roleId}`, {
      method: 'DELETE',
      token
    });
  },

  // ─────────────────────────────────────────────────────────────
  // TEAM: INVITE ACCEPT / SET PASSWORD (Public) — getInviteDetails / acceptInvite upar AUTH section mein
  // ─────────────────────────────────────────────────────────────

  // ─────────────────────────────────────────────────────────────
  // PROPERTIES (SIMPLE LISTINGS)
  // ─────────────────────────────────────────────────────────────

  /**
   * 22. Get Wizard Options & Rules
   * GET /api/cmpConnect/listings/options
   */
  async getListingOptions(token) {
    return apiRequest('/api/cmpConnect/listings/options', {
      method: 'GET',
      token
    });
  },

  /**
   * 23. Get Signed Upload Signature for Cloudinary Direct Upload
   * GET /api/cmpConnect/listings/upload-signature?listingId=
   */
  async getListingUploadSignature(listingId, token) {
    const qs = listingId ? `?listingId=${encodeURIComponent(listingId)}` : '';
    return apiRequest(`/api/cmpConnect/listings/upload-signature${qs}`, {
      method: 'GET',
      token
    });
  },

  /**
   * Upload file directly to Cloudinary using signed params
   */
  async uploadListingFileToCloudinary(file, sig) {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('api_key', sig.apiKey);
    formData.append('timestamp', sig.timestamp);
    formData.append('signature', sig.signature);
    formData.append('folder', sig.folder);

    const res = await fetch(`https://api.cloudinary.com/v1_1/${sig.cloudName}/auto/upload`, {
      method: 'POST',
      body: formData
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error?.message || 'Cloudinary upload failed.');
    }

    const data = await res.json();
    return {
      url: data.secure_url || data.url,
      public_id: data.public_id,
      fileName: file.name
    };
  },

  /**
   * 24. List Listings (Portfolio)
   * GET /api/cmpConnect/listings?...
   */
  async listListings(params = {}, token) {
    const query = new URLSearchParams();
    if (params.status && params.status !== 'all') query.set('status', params.status);
    if (params.search) query.set('search', params.search);
    if (params.agentId) query.set('agentId', params.agentId);
    if (params.purpose) query.set('purpose', params.purpose);
    if (params.category) query.set('category', params.category);
    if (params.type) query.set('type', params.type);
    if (params.sort) query.set('sort', params.sort);
    if (params.page) query.set('page', params.page);
    if (params.limit) query.set('limit', params.limit);

    const qs = query.toString() ? `?${query.toString()}` : '';
    return apiRequest(`/api/cmpConnect/listings${qs}`, {
      method: 'GET',
      token
    });
  },

  /**
   * 25. Create Listing (Step 1 -> DRAFT)
   * POST /api/cmpConnect/listings
   */
  async createListing(data, token) {
    return apiRequest('/api/cmpConnect/listings', {
      method: 'POST',
      token,
      body: JSON.stringify(data)
    });
  },

  /**
   * 26. Get Listing Detail
   * GET /api/cmpConnect/listings/:id
   */
  async getListing(id, token) {
    return apiRequest(`/api/cmpConnect/listings/${id}`, {
      method: 'GET',
      token
    });
  },

  /**
   * 27. Update Listing (Steps 2–7)
   * PATCH /api/cmpConnect/listings/:id
   */
  async updateListing(id, data, token) {
    return apiRequest(`/api/cmpConnect/listings/${id}`, {
      method: 'PATCH',
      token,
      body: JSON.stringify(data)
    });
  },

  /**
   * 28. Assign Listing to Agent
   * PATCH /api/cmpConnect/listings/:id/assign
   */
  async assignListing(id, agentId, token) {
    return apiRequest(`/api/cmpConnect/listings/${id}/assign`, {
      method: 'PATCH',
      token,
      body: JSON.stringify({ agentId })
    });
  },

  /**
   * 29. Submit Listing for Approval
   * POST /api/cmpConnect/listings/:id/submit
   */
  async submitListing(id, token) {
    return apiRequest(`/api/cmpConnect/listings/${id}/submit`, {
      method: 'POST',
      token
    });
  },

  /**
   * 30. Approve Listing (→ LIVE)
   * POST /api/cmpConnect/listings/:id/approve
   */
  async approveListing(id, token) {
    return apiRequest(`/api/cmpConnect/listings/${id}/approve`, {
      method: 'POST',
      token
    });
  },

  /**
   * 31. Reject Listing (→ REJECTED)
   * POST /api/cmpConnect/listings/:id/reject
   */
  async rejectListing(id, reason, token) {
    return apiRequest(`/api/cmpConnect/listings/${id}/reject`, {
      method: 'POST',
      token,
      body: JSON.stringify({ reason })
    });
  },

  /**
   * 32. Publish Listing (UNPUBLISHED → LIVE)
   * POST /api/cmpConnect/listings/:id/publish
   */
  async publishListing(id, token) {
    return apiRequest(`/api/cmpConnect/listings/${id}/publish`, {
      method: 'POST',
      token
    });
  },

  /**
   * 33. Unpublish Listing (LIVE → UNPUBLISHED)
   * POST /api/cmpConnect/listings/:id/unpublish
   */
  async unpublishListing(id, token) {
    return apiRequest(`/api/cmpConnect/listings/${id}/unpublish`, {
      method: 'POST',
      token
    });
  },

  /**
   * Move Listing to Draft (LIVE/PENDING_APPROVAL/UNPUBLISHED/EXPIRED/REJECTED -> DRAFT)
   * POST /api/cmpConnect/listings/:id/move-to-draft
   */
  async moveListingToDraft(id, token) {
    return apiRequest(`/api/cmpConnect/listings/${id}/move-to-draft`, {
      method: 'POST',
      token
    });
  },

  /**
   * 34. Archive Listing (→ ARCHIVED)
   * POST /api/cmpConnect/listings/:id/archive
   */
  async archiveListing(id, token) {
    return apiRequest(`/api/cmpConnect/listings/${id}/archive`, {
      method: 'POST',
      token
    });
  },

  /**
   * 35. Restore Listing (ARCHIVED → DRAFT)
   * POST /api/cmpConnect/listings/:id/restore
   */
  async restoreListing(id, token) {
    return apiRequest(`/api/cmpConnect/listings/${id}/restore`, {
      method: 'POST',
      token
    });
  },

  /**
   * 36. Delete Listing (Soft Delete, not while LIVE)
   * DELETE /api/cmpConnect/listings/:id
   */
  async deleteListing(id, token) {
    return apiRequest(`/api/cmpConnect/listings/${id}`, {
      method: 'DELETE',
      token
    });
  },


  // ─────────────────────────────────────────────────────────────
  // 8. HOME ("Today"), ACTIVITY & GLOBAL SEARCH
  // ─────────────────────────────────────────────────────────────

  /**
   * 37. Get Home / Today Dashboard
   * GET /api/cmpConnect/home
   */
  async getHomeDashboard(token) {
    return apiRequest('/api/cmpConnect/home', {
      method: 'GET',
      token
    });
  },

  /**
   * 38. Get Activity Log
   * GET /api/cmpConnect/activity?type=&actorId=&from=&to=&page=&limit=
   */
  async getActivityLog(params = {}, token) {
    const query = new URLSearchParams();
    if (params.type && params.type !== 'ALL') query.set('type', params.type);
    if (params.actorId) query.set('actorId', params.actorId);
    if (params.from) query.set('from', params.from);
    if (params.to) query.set('to', params.to);
    if (params.page) query.set('page', params.page);
    if (params.limit) query.set('limit', params.limit);

    const qs = query.toString() ? `?${query.toString()}` : '';
    return apiRequest(`/api/cmpConnect/activity${qs}`, {
      method: 'GET',
      token
    });
  },

  /**
   * 39. Global Search (Ctrl + K)
   * GET /api/cmpConnect/search?q=
   */
  async globalSearch(q, token) {
    if (!q || q.trim().length < 2) return { data: { listings: [], members: [] } };
    return apiRequest(`/api/cmpConnect/search?q=${encodeURIComponent(q.trim())}`, {
      method: 'GET',
      token
    });
  },

  // ─────────────────────────────────────────────────────────────
  // 9. COMPANY: BRAND KIT (WATERMARK)
  // ─────────────────────────────────────────────────────────────

  /**
   * 40. Get Brand Kit (Watermark Settings)
   * GET /api/cmpConnect/company/brand-kit
   */
  async getBrandKit(token) {
    return apiRequest('/api/cmpConnect/company/brand-kit', {
      method: 'GET',
      token
    });
  },

  /**
   * 41. Update Brand Kit
   * PUT /api/cmpConnect/company/brand-kit
   */
  async updateBrandKit(data, token) {
    return apiRequest('/api/cmpConnect/company/brand-kit', {
      method: 'PUT',
      token,
      body: JSON.stringify(data)
    });
  },

  /**
   * 42. Brand Kit Upload Signature
   * GET /api/cmpConnect/company/brand-kit/upload-signature
   */
  async getBrandKitUploadSignature(token) {
    return apiRequest('/api/cmpConnect/company/brand-kit/upload-signature', {
      method: 'GET',
      token
    });
  },

  // ─────────────────────────────────────────────────────────────
  // 10. LISTINGS: REFRESH, BULK ACTIONS, EXPORT & TRANSFER
  // ─────────────────────────────────────────────────────────────

  /**
   * 43. Refresh / Bump Listing (once per 24h)
   * POST /api/cmpConnect/listings/:id/refresh
   */
  async refreshListing(id, token) {
    return apiRequest(`/api/cmpConnect/listings/${id}/refresh`, {
      method: 'POST',
      token
    });
  },

  /**
   * 44. Bulk Listings Actions (publish, unpublish, archive, restore, delete, assign, refresh)
   * POST /api/cmpConnect/listings/bulk
   */
  async bulkListingsAction({ ids, action, agentId }, token) {
    return apiRequest('/api/cmpConnect/listings/bulk', {
      method: 'POST',
      token,
      // agentId sirf 'assign' par — baqi actions par backend Joi.forbidden() (null bhi) → 400
      body: JSON.stringify(action === 'assign' ? { ids, action, agentId } : { ids, action })
    });
  },

  /**
   * 45. Export Listings to CSV
   * GET /api/cmpConnect/listings/export?...
   */
  async exportListingsCsv(params = {}, token) {
    const query = new URLSearchParams();
    if (params.status && params.status !== 'all') query.set('status', params.status);
    if (params.search) query.set('search', params.search);
    if (params.agentId) query.set('agentId', params.agentId);
    if (params.purpose) query.set('purpose', params.purpose);
    if (params.category) query.set('category', params.category);
    if (params.type) query.set('type', params.type);
    if (params.sort) query.set('sort', params.sort);

    const qs = query.toString() ? `?${query.toString()}` : '';
    return downloadCsv(`/api/cmpConnect/listings/export${qs}`, token, 'Failed to export listings CSV.');
  },

  /**
   * 46. Transfer Listings from one Agent to another
   * POST /api/cmpConnect/team/members/:id/transfer-listings
   */
  async transferAgentListings(memberId, toAgentId, token) {
    return apiRequest(`/api/cmpConnect/team/members/${memberId}/transfer-listings`, {
      method: 'POST',
      token,
      body: JSON.stringify({ toAgentId })
    });
  },

  // ─────────────────────────────────────────────────────────────
  // 11. TRANSACTIONS (CLOSED DEALS)
  // ─────────────────────────────────────────────────────────────

  /**
   * 47. Get Signed Upload Signature for Proof Document
   * GET /api/cmpConnect/transactions/upload-signature
   */
  async getTransactionUploadSignature(token) {
    return apiRequest('/api/cmpConnect/transactions/upload-signature', {
      method: 'GET',
      token
    });
  },

  /**
   * Helper: Upload proof file to Cloudinary using transaction signature
   */
  async uploadTransactionProof(file, sig) {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('api_key', sig.apiKey);
    formData.append('timestamp', sig.timestamp);
    formData.append('signature', sig.signature);
    formData.append('folder', sig.folder);

    const res = await fetch(`https://api.cloudinary.com/v1_1/${sig.cloudName}/auto/upload`, {
      method: 'POST',
      body: formData
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error?.message || 'Transaction proof document upload failed.');
    }

    const data = await res.json();
    return {
      url: data.secure_url || data.url,
      public_id: data.public_id,
      fileName: file.name
    };
  },

  /**
   * 48. List Closed Deals (Transactions)
   * GET /api/cmpConnect/transactions?status=&search=&ref=&agentId=&offering=&propertyType=&outcome=&page=&limit=
   */
  async listTransactions(params = {}, token) {
    const query = new URLSearchParams();
    if (params.status && params.status !== 'all') query.set('status', params.status);
    if (params.search) query.set('search', params.search);
    if (params.ref) query.set('ref', params.ref);
    if (params.agentId) query.set('agentId', params.agentId);
    if (params.offering) query.set('offering', params.offering);
    if (params.propertyType) query.set('propertyType', params.propertyType);
    if (params.outcome) query.set('outcome', params.outcome);
    if (params.page) query.set('page', params.page);
    if (params.limit) query.set('limit', params.limit);

    const qs = query.toString() ? `?${query.toString()}` : '';
    return apiRequest(`/api/cmpConnect/transactions${qs}`, {
      method: 'GET',
      token
    });
  },

  /**
   * 49. Get Closed Deal Details ("View claim")
   * GET /api/cmpConnect/transactions/:id
   */
  async getTransaction(id, token) {
    return apiRequest(`/api/cmpConnect/transactions/${id}`, {
      method: 'GET',
      token
    });
  },

  /**
   * 50. Record a Closed Deal (Mark as sold / rented with proof)
   * POST /api/cmpConnect/transactions
   * Payload: { listingId, agentId, transactionDate, finalPrice, counterpartyName, notes, document: { url, public_id, fileName }, declared: true }
   */
  async recordClosedDeal(payload, token) {
    return apiRequest('/api/cmpConnect/transactions', {
      method: 'POST',
      token,
      body: JSON.stringify(payload)
    });
  },

  /**
   * 51. Mark Listing as Sold / Rented (Step 1)
   * POST /api/cmpConnect/listings/:id/mark-sold
   * Moves listing to CLOSED and adds UNCLAIMED deal in Transactions
   */
  async markListingSold(listingId, closedAt, token) {
    let body = undefined;
    let actualToken = token;
    if (typeof closedAt === 'string') {
      body = JSON.stringify({ closedAt });
    } else if (typeof closedAt === 'object' && closedAt?.closedAt) {
      body = JSON.stringify(closedAt);
    } else if (closedAt && !token) {
      actualToken = closedAt;
    }

    return apiRequest(`/api/cmpConnect/listings/${listingId}/mark-sold`, {
      method: 'POST',
      token: actualToken,
      body
    });
  },

  /**
   * 52. Submit Contract (Step 2 - Agent)
   * POST /api/cmpConnect/transactions/:id/submit
   * Payload: { transactionDate, finalPrice, counterpartyName, notes, document, declared: true }
   */
  async submitTransactionContract(transactionId, payload, token) {
    return apiRequest(`/api/cmpConnect/transactions/${transactionId}/submit`, {
      method: 'POST',
      token,
      body: JSON.stringify(payload)
    });
  },

  /**
   * 53. Claim Deal (Step 3a - Company Manager / Accounts)
   * POST /api/cmpConnect/transactions/:id/claim
   * Finalises and marks deal as CLAIMED (no body)
   */
  async claimTransaction(transactionId, token) {
    return apiRequest(`/api/cmpConnect/transactions/${transactionId}/claim`, {
      method: 'POST',
      token
    });
  },

  /**
   * 54. Send Back Deal (Step 3b - Company Manager / Accounts)
   * POST /api/cmpConnect/transactions/:id/send-back
   * Payload: { reason: string } (3-500 chars)
   */
  async sendBackTransaction(transactionId, reason, token) {
    return apiRequest(`/api/cmpConnect/transactions/${transactionId}/send-back`, {
      method: 'POST',
      token,
      body: JSON.stringify(typeof reason === 'object' ? reason : { reason })
    });
  },

  /**
   * 53. Insights - Performance figures (Section 11)
   * GET /api/cmpConnect/insights/performance?agentId=&propertyType=&offering=&location=&range=
   */
  async getInsightsPerformance(params = {}, token) {
    const query = new URLSearchParams();
    if (params.agentId) {
      query.set('agentId', Array.isArray(params.agentId) ? params.agentId.join(',') : params.agentId);
    }
    if (params.propertyType) {
      query.set('propertyType', Array.isArray(params.propertyType) ? params.propertyType.join(',') : params.propertyType);
    }
    if (params.offering && params.offering !== 'all') {
      query.set('offering', params.offering);
    }
    if (params.location) {
      query.set('location', Array.isArray(params.location) ? params.location.join('|') : params.location);
    }
    if (params.range) {
      query.set('range', params.range);
    }

    const qs = query.toString() ? `?${query.toString()}` : '';
    return apiRequest(`/api/cmpConnect/insights/performance${qs}`, {
      method: 'GET',
      token
    });
  },

  /**
   * 54. Insights - Views, leads and locations overview (Section 11)
   * GET /api/cmpConnect/insights/overview?range=
   */
  async getInsightsOverview(params = {}, token) {
    const query = new URLSearchParams();
    if (params.range) {
      query.set('range', params.range);
    }

    const qs = query.toString() ? `?${query.toString()}` : '';
    return apiRequest(`/api/cmpConnect/insights/overview${qs}`, {
      method: 'GET',
      token
    });
  },

  /**
   * 55. Insights - Market Standing (Section 11)
   * GET /api/cmpConnect/insights/market?offering=all&search=
   */
  async getInsightsMarket(params = {}, token) {
    const query = new URLSearchParams();
    if (params.offering && params.offering !== 'all') {
      query.set('offering', params.offering);
    }
    if (params.search) {
      query.set('search', params.search);
    }

    const qs = query.toString() ? `?${query.toString()}` : '';
    return apiRequest(`/api/cmpConnect/insights/market${qs}`, {
      method: 'GET',
      token
    });
  },

  /**
   * 56. Insights - Enquiry Insights (Section 11)
   * GET /api/cmpConnect/insights/enquiries?range=7
   */
  async getInsightsEnquiries(params = {}, token) {
    const query = new URLSearchParams();
    if (params.range) {
      query.set('range', params.range);
    }

    const qs = query.toString() ? `?${query.toString()}` : '';
    return apiRequest(`/api/cmpConnect/insights/enquiries${qs}`, {
      method: 'GET',
      token
    });
  },

  /**
   * 57. Insights - Spotlighted Properties & Eligibility (Section 11)
   * GET /api/cmpConnect/insights/spotlight
   */
  async getInsightsSpotlight(token) {
    return apiRequest('/api/cmpConnect/insights/spotlight', {
      method: 'GET',
      token
    });
  },

  /**
   * Community Spotlight offer (raise bhi yahi). Credits foran katte hain.
   * POST /api/cmpConnect/insights/spotlight/bids { listingId, credits } → 201 { auction, bid, charged, balance }
   * 400 kam credits / quality · 402 wallet kam · 409 window band ya koi aage nikal gaya
   */
  // Listing ya Real Time Offer property — ek hi bhejo (dono = 400)
  async placeSpotlightBid({ listingId, rtoPropertyId, credits }, token) {
    const body = rtoPropertyId ? { rtoPropertyId, credits } : { listingId, credits };
    return apiRequest('/api/cmpConnect/insights/spotlight/bids', { method: 'POST', token, body: JSON.stringify(body) });
  },

  // ───────────────────────────────────────────────
  // Real Time Offer (RTO) APIs — /api/cmpConnect/rto
  // ───────────────────────────────────────────────

  /**
   * 58. RTO Options & Per-Type Rules
   * GET /api/cmpConnect/rto/options
   */
  async getRtoOptions(token) {
    return apiRequest('/api/cmpConnect/rto/options', {
      method: 'GET',
      token
    });
  },

  /**
   * 59. RTO Signed Upload Signature
   * GET /api/cmpConnect/rto/upload-signature?propertyId=
   */
  async getRtoUploadSignature(propertyId, token) {
    const qs = propertyId ? `?propertyId=${encodeURIComponent(propertyId)}` : '';
    return apiRequest(`/api/cmpConnect/rto/upload-signature${qs}`, {
      method: 'GET',
      token
    });
  },

  /**
   * 60. List RTO Properties (Entries)
   * GET /api/cmpConnect/rto/properties?...
   */
  async listRtoProperties(params = {}, token) {
    const query = new URLSearchParams();
    if (params.status && params.status !== 'all') query.set('status', params.status);
    if (params.search) query.set('search', params.search);
    if (params.agentId) query.set('agentId', params.agentId);
    if (params.page) query.set('page', params.page);
    if (params.limit) query.set('limit', params.limit);

    const qs = query.toString() ? `?${query.toString()}` : '';
    return apiRequest(`/api/cmpConnect/rto/properties${qs}`, {
      method: 'GET',
      token
    });
  },

  /**
   * 61. Enter a Property into RTO
   * POST /api/cmpConnect/rto/properties
   */
  async createRtoProperty(data, token) {
    return apiRequest('/api/cmpConnect/rto/properties', {
      method: 'POST',
      token,
      body: JSON.stringify(data)
    });
  },

  /**
   * 62. Get RTO Property Detail
   * GET /api/cmpConnect/rto/properties/:id
   */
  // RTO paid placement (credits, listings wale rates): kind FEATURED | PREMIUM | BOOST → RTO detail
  async placeRtoProperty(id, kind, options = {}) {
    const path = { FEATURED: 'feature', PREMIUM: 'premium', BOOST: 'boost' }[kind];
    return apiRequest(`/api/cmpConnect/rto/properties/${id}/${path}`, { method: 'POST', ...options });
  },
  /**
   * Location picker (posting form, replaces Google autocomplete) — GET /api/cmpConnect/locations/*
   * search → { data, total } (API order is the ranking: never re-sort), children → { data (first 300), total },
   * detail → location + childCount, units[], unitTypes, buildingTypes, floors.
   */
  async searchLocations({ q, buildings = false, limit = 12 } = {}, options = {}) {
    return apiRequest(`/api/cmpConnect/locations/search${toQuery({ q, limit, buildings: buildings ? 1 : undefined })}`, { method: 'GET', ...options });
  },
  async getLocationChildren(parent, options = {}) {
    return apiRequest(`/api/cmpConnect/locations/children${toQuery({ parent })}`, { method: 'GET', ...options });
  },
  async getLocation(id, options = {}) {
    return apiRequest(`/api/cmpConnect/locations/${encodeURIComponent(id)}`, { method: 'GET', ...options });
  },

  async getRtoProperty(id, token) {
    return apiRequest(`/api/cmpConnect/rto/properties/${id}`, {
      method: 'GET',
      token
    });
  },

  /**
   * 63. Update RTO Property (Save step / edit when DRAFT, AGENCY_REVIEW, AGENCY_REJECTED, REJECTED)
   * PATCH /api/cmpConnect/rto/properties/:id
   */
  async updateRtoProperty(id, data, token) {
    return apiRequest(`/api/cmpConnect/rto/properties/${id}`, {
      method: 'PATCH',
      token,
      body: JSON.stringify(data)
    });
  },

  /**
   * 63a. Submit RTO Property (DRAFT / AGENCY_REJECTED / REJECTED → AGENCY_REVIEW or AWAITING)
   * POST /api/cmpConnect/rto/properties/:id/submit
   */
  async submitRtoProperty(id, token) {
    return apiRequest(`/api/cmpConnect/rto/properties/${id}/submit`, {
      method: 'POST',
      token
    });
  },

  /**
   * 63a-2. Delete RTO Draft Property (Only when DRAFT and can.delete)
   * DELETE /api/cmpConnect/rto/properties/:id
   */
  async deleteRtoProperty(id, token) {
    return apiRequest(`/api/cmpConnect/rto/properties/${id}`, {
      method: 'DELETE',
      token
    });
  },

  /**
   * 63b. Agency Approve RTO Property (AGENCY_REVIEW → AWAITING)
   * POST /api/cmpConnect/rto/properties/:id/approve
   */
  async approveRtoProperty(id, token) {
    return apiRequest(`/api/cmpConnect/rto/properties/${id}/approve`, {
      method: 'POST',
      token
    });
  },

  /**
   * 63c. Agency Reject / Send Back RTO Property (AGENCY_REVIEW → AGENCY_REJECTED)
   * POST /api/cmpConnect/rto/properties/:id/reject
   * Payload: { reason: string } (3-500 chars)
   */
  async rejectRtoProperty(id, reason, token) {
    return apiRequest(`/api/cmpConnect/rto/properties/${id}/reject`, {
      method: 'POST',
      token,
      body: JSON.stringify(typeof reason === 'object' ? reason : { reason })
    });
  },

  /**
   * 64. Get Live Offers / Bids for RTO Property
   * GET /api/cmpConnect/rto/properties/:id/bids
   */
  async getRtoPropertyBids(id, token) {
    return apiRequest(`/api/cmpConnect/rto/properties/${id}/bids`, {
      method: 'GET',
      token
    });
  },

  /**
   * 65. Get RTO Live Desk (running / paused / scheduled auctions + stat tiles)
   * GET /api/cmpConnect/rto/desk
   */
  async getRtoDesk(token) {
    return apiRequest('/api/cmpConnect/rto/desk', {
      method: 'GET',
      token
    });
  },

  /**
   * 66. Get RTO Results (closed auctions: SOLD / SOLD_FAIL + stats)
   * GET /api/cmpConnect/rto/results?status=all|SOLD|SOLD_FAIL
   */
  async getRtoResults(params = {}, token) {
    const query = new URLSearchParams();
    if (params.status) query.append('status', params.status);
    if (params.page) query.append('page', params.page);
    if (params.limit) query.append('limit', params.limit);

    const qs = query.toString() ? `?${query.toString()}` : '';
    return apiRequest(`/api/cmpConnect/rto/results${qs}`, {
      method: 'GET',
      token
    });
  },

  /**
   * Upload RTO file directly to Cloudinary using signed signature
   */
  async uploadRtoFileToCloudinary(file, sig) {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('api_key', sig.apiKey);
    formData.append('timestamp', sig.timestamp);
    formData.append('signature', sig.signature);
    formData.append('folder', sig.folder);

    const res = await fetch(`https://api.cloudinary.com/v1_1/${sig.cloudName}/auto/upload`, {
      method: 'POST',
      body: formData
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error?.message || 'Cloudinary upload failed.');
    }

    const data = await res.json();
    return {
      url: data.secure_url || data.url,
      public_id: data.public_id,
      fileName: file.name
    };
  },

  // ─────────────────────────────────────────────────────────────
  // CRM: LEADS (Clients → Pipeline / Enquiries / Contacts)
  // ─────────────────────────────────────────────────────────────

  /**
   * GET /api/cmpConnect/leads
   * Query: tab (PIPELINE|ENQUIRIES), stage, kind (CTA|MANUAL), channel (CALL|WHATSAPP|EMAIL),
   *        agentId, listingId, search, from, to, page, limit (max 100)
   * Returns { data: [lead], counts: { stages: {NEW,CONTACTED,QUALIFIED,UNQUALIFIED}, tabs: {pipeline, enquiries} }, pagination }
   */
  async listLeads(params = {}, token) {
    return apiRequest(`/api/cmpConnect/leads${toQuery(params)}`, { method: 'GET', token });
  },

  /** GET /api/cmpConnect/leads/:id — lead + notes [{ text, by: {id,name}, at }] */
  async getLead(id, token) {
    return apiRequest(`/api/cmpConnect/leads/${id}`, { method: 'GET', token });
  },

  /**
   * POST /api/cmpConnect/leads — manual contact
   * Body: { name, phone, email?, message?, manualSource: WALK_IN|REFERRAL|OFFICE_CALL|OTHER, listingId?, agentId? }
   */
  async createLead(payload, token) {
    return apiRequest('/api/cmpConnect/leads', { method: 'POST', token, body: JSON.stringify(payload) });
  },

  /** PATCH /api/cmpConnect/leads/:id — { agentId?, note?, name?, phone?, email?, message?, manualSource? } */
  async updateLead(id, payload, token) {
    return apiRequest(`/api/cmpConnect/leads/${id}`, { method: 'PATCH', token, body: JSON.stringify(payload) });
  },

  /** PATCH /api/cmpConnect/leads/bulk — { ids (1–500), stage } ya { ids, agentId } (null = unassign) → { updated, skipped, results [{ id, ok }] } */
  async bulkUpdateLeads(payload, token) {
    return apiRequest('/api/cmpConnect/leads/bulk', { method: 'PATCH', token, body: JSON.stringify(payload) });
  },

  /** PATCH /api/cmpConnect/leads/:id/stage — { stage: NEW|CONTACTED|QUALIFIED|UNQUALIFIED } */
  async setLeadStage(id, stage, token) {
    return apiRequest(`/api/cmpConnect/leads/${id}/stage`, { method: 'PATCH', token, body: JSON.stringify({ stage }) });
  },

  /** DELETE /api/cmpConnect/leads/:id */
  async deleteLead(id, token) {
    return apiRequest(`/api/cmpConnect/leads/${id}`, { method: 'DELETE', token });
  },

  /** GET /api/cmpConnect/leads/export — CSV Blob (same filters as listLeads) */
  async exportLeadsCsv(params = {}, token) {
    return downloadCsv(`/api/cmpConnect/leads/export${toQuery(params)}`, token, 'Failed to export leads.');
  },

  // ─────────────────────────────────────────────────────────────
  // CRM: SETTINGS (bell notifications, preferences, company profile, follow-ups)
  // ─────────────────────────────────────────────────────────────

  /** GET /api/cmpConnect/notifications — { data: [{ id, type, title, body, data, read, at }], unread, pagination } */
  async listNotifications(params = {}, token) {
    return apiRequest(`/api/cmpConnect/notifications${toQuery(params)}`, { method: 'GET', token });
  },

  /** GET /api/cmpConnect/notifications/unread-count — { unread } */
  async getUnreadNotificationCount(token) {
    return apiRequest('/api/cmpConnect/notifications/unread-count', { method: 'GET', token, _silent: true });
  },

  /** POST /api/cmpConnect/notifications/:id/read */
  async markNotificationRead(id, token) {
    return apiRequest(`/api/cmpConnect/notifications/${id}/read`, { method: 'POST', token });
  },

  /** POST /api/cmpConnect/notifications/read-all — { read: count } */
  async markAllNotificationsRead(token) {
    return apiRequest('/api/cmpConnect/notifications/read-all', { method: 'POST', token });
  },

  /** GET /api/cmpConnect/notifications/preferences — { push: {leads,rto,listings,transactions,team}, email: {...} } */
  async getNotificationPreferences(token) {
    return apiRequest('/api/cmpConnect/notifications/preferences', { method: 'GET', token });
  },

  /** PUT /api/cmpConnect/notifications/preferences — { push?: {...booleans}, email?: {...booleans} } */
  async setNotificationPreferences(prefs, token) {
    return apiRequest('/api/cmpConnect/notifications/preferences', { method: 'PUT', token, body: JSON.stringify(prefs) });
  },

  /** GET /api/cmpConnect/company/profile — { organisation: {...readOnly}, contact: {...editable} } (agency only) */
  async getCompanyProfile(token) {
    return apiRequest('/api/cmpConnect/company/profile', { method: 'GET', token });
  },

  /**
   * PATCH /api/cmpConnect/company/profile
   * Body (any of): phone, email, adminContact, adminEmail, contactFirstName, contactLastName, emirate,
   *   companyType (Real estate brokerage | Property management | Holiday homes operator | Other)
   */
  async updateCompanyProfile(payload, token) {
    return apiRequest('/api/cmpConnect/company/profile', { method: 'PATCH', token, body: JSON.stringify(payload) });
  },

  /** GET /api/cmpConnect/company/security — { twoFactorEnabled } (security.manage) */
  async getCompanySecurity(token) {
    return apiRequest('/api/cmpConnect/company/security', { method: 'GET', token });
  },

  /** PATCH /api/cmpConnect/company/security — { twoFactorEnabled: boolean } → naye device pe email code */
  async setCompanySecurity(twoFactorEnabled, token) {
    return apiRequest('/api/cmpConnect/company/security', { method: 'PATCH', token, body: JSON.stringify({ twoFactorEnabled: !!twoFactorEnabled }) });
  },

  // ── Apna 2FA (Sign-in & security) ──
  /** GET /auth/2fa — { method: OFF|EMAIL|APP, enabledAt, backupCodesLeft, companyRequiresEmailCode, methods } */
  async getMyTwoFactor() {
    return apiRequest('/api/cmpConnect/auth/2fa', { method: 'GET' });
  },
  /** POST /auth/2fa/app/setup — { secret, otpauthUrl, issuer } (QR + manual key) */
  async setupTwoFactorApp() {
    return apiRequest('/api/cmpConnect/auth/2fa/app/setup', { method: 'POST' });
  },
  /** POST /auth/2fa/app/enable { code } — { method: 'APP', backupCodes: [...] } (ek dafa dikhao) */
  async enableTwoFactorApp(code) {
    return apiRequest('/api/cmpConnect/auth/2fa/app/enable', { method: 'POST', body: JSON.stringify({ code: String(code || '').trim() }) });
  },
  /** POST /auth/2fa/email/enable — naye device par email code */
  async enableTwoFactorEmail() {
    return apiRequest('/api/cmpConnect/auth/2fa/email/enable', { method: 'POST' });
  },
  /** POST /auth/2fa/disable { password, code? } — APP ho to app/backup code bhi */
  async disableTwoFactor({ password, code } = {}) {
    return apiRequest('/api/cmpConnect/auth/2fa/disable', { method: 'POST', body: JSON.stringify({ password, ...(code ? { code: String(code).trim() } : {}) }) });
  },
  /** POST /auth/2fa/backup-codes { code } — naye backup codes (purane band) */
  async regenerateBackupCodes(code) {
    return apiRequest('/api/cmpConnect/auth/2fa/backup-codes', { method: 'POST', body: JSON.stringify({ code: String(code || '').trim() }) });
  },

  /** GET /api/cmpConnect/follow-ups?status=PENDING|DONE — { data: [{ id, title, notes, dueAt, status, doneAt, lead, listingId }], pagination } */
  async listFollowUps(params = {}, token) {
    return apiRequest(`/api/cmpConnect/follow-ups${toQuery(params)}`, { method: 'GET', token });
  },

  /** POST /api/cmpConnect/follow-ups — { title, notes?, dueAt? (ISO), leadId?, listingId? } */
  async createFollowUp(payload, token) {
    return apiRequest('/api/cmpConnect/follow-ups', { method: 'POST', token, body: JSON.stringify(payload) });
  },

  /** PATCH /api/cmpConnect/follow-ups/:id — { title?, notes?, dueAt?, status?: PENDING|DONE } */
  async updateFollowUp(id, payload, token) {
    return apiRequest(`/api/cmpConnect/follow-ups/${id}`, { method: 'PATCH', token, body: JSON.stringify(payload) });
  },

  // ─────────────────────────────────────────────────────────────
  // CRM: RTO REGISTRATIONS + DEPOSIT CHEQUES (/rto/offers page)
  // ─────────────────────────────────────────────────────────────

  /**
   * GET /api/cmpConnect/rto/registrations
   * Query: status (PENDING|APPROVED|REJECTED), chequeStatus (NOT_RECEIVED|RECEIVED|RETURN_READY|RETURNED|CASHED|BOUNCED),
   *        propertyId, search (contractId), page, limit
   * Returns { data: [registration], counts: { statuses, cheques }, pagination }
   */
  async listRtoRegistrations(params = {}, token) {
    return apiRequest(`/api/cmpConnect/rto/registrations${toQuery(params)}`, { method: 'GET', token });
  },

  /** POST /api/cmpConnect/rto/registrations/:id/approve */
  async approveRtoRegistration(id, token) {
    return apiRequest(`/api/cmpConnect/rto/registrations/${id}/approve`, { method: 'POST', token });
  },

  /** POST /api/cmpConnect/rto/registrations/:id/decline — { reason (min 3) } */
  async declineRtoRegistration(id, reason, token) {
    return apiRequest(`/api/cmpConnect/rto/registrations/${id}/decline`, { method: 'POST', token, body: JSON.stringify({ reason }) });
  },

  /**
   * POST /api/cmpConnect/rto/registrations/:id/cheque — { action, note? }
   * action: RECEIVED | RETURN_READY | RETURNED | CASHED | BOUNCED (allowed moves: see CHEQUE_TRANSITIONS)
   */
  async rtoChequeAction(id, action, note, token) {
    return apiRequest(`/api/cmpConnect/rto/registrations/${id}/cheque`, { method: 'POST', token, body: JSON.stringify({ action, ...(note && { note }) }) });
  },

  /** POST /api/cmpConnect/rto/registrations/cheques/bulk — { ids, action: RETURN_READY } → { updated, skipped, results } */
  async rtoChequeBulkReturnReady(ids, token) {
    return apiRequest('/api/cmpConnect/rto/registrations/cheques/bulk', { method: 'POST', token, body: JSON.stringify({ ids, action: 'RETURN_READY' }) });
  },

  // ── /rto/cheques page: sirf APPROVED buyers, cheque ki nazar se ──
  /**
   * GET /api/cmpConnect/rto/cheques?chequeStatus=&propertyId=&search=&page=&limit=
   * Row: { id, contractId, property{id,ref,title}, buyer{id,name,email}, registration, cheque{status,note,updatedAt}, createdAt }
   * counts.cheques { NOT_RECEIVED, RECEIVED, RETURN_READY, RETURNED, CASHED, BOUNCED }
   */
  async listRtoCheques(params = {}, token) {
    return apiRequest(`/api/cmpConnect/rto/cheques${toQuery(params)}`, { method: 'GET', token });
  },

  /** POST /api/cmpConnect/rto/cheques/:id/received|return-ready|returned|cashed|bounced — { note? } */
  async setRtoCheque(id, action, note, token) {
    const path = { RECEIVED: 'received', RETURN_READY: 'return-ready', RETURNED: 'returned', CASHED: 'cashed', BOUNCED: 'bounced' }[action];
    if (!path) throw new Error('Unknown cheque action.');
    return apiRequest(`/api/cmpConnect/rto/cheques/${id}/${path}`, { method: 'POST', token, body: JSON.stringify(note ? { note } : {}) });
  },

  /** POST /api/cmpConnect/rto/cheques/bulk — { ids } → sab RETURN_READY: { updated, skipped, results } */
  async rtoChequesBulkReady(ids, token) {
    return apiRequest('/api/cmpConnect/rto/cheques/bulk', { method: 'POST', token, body: JSON.stringify({ ids, action: 'RETURN_READY' }) });
  }
};

// Params → "?a=1&b=2" (khali / null / 'all' values chhod do)
function toQuery(params = {}) {
  const q = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v === undefined || v === null || v === '' || v === 'all') return;
    q.append(k, v);
  });
  const s = q.toString();
  return s ? `?${s}` : '';
}

// CSV download (Blob). Cookie session pe Bearer nahi bhejte — "cookie_session_active" placeholder token tha, backend 401 deta tha.
// 401 (access token 15 min mein expire) → wahi shared refresh, phir ek dafa dobara
async function downloadCsv(path, token, failMessage, _retry = false) {
  const actualToken = token || getAuthToken();
  const hasRealToken = actualToken && actualToken !== 'cookie_session_active';
  const response = await fetch(resolveApiUrl(path), {
    method: 'GET',
    credentials: 'include',
    headers: {
      'x-device-id': getDeviceId(),
      ...(hasRealToken ? { Authorization: `Bearer ${actualToken}` } : {})
    }
  });
  if (response.status === 401 && !_retry) {
    let refreshed = true;
    try { await executeTokenRefresh(); } catch { refreshed = false; }
    if (refreshed) return downloadCsv(path, null, failMessage, true);
    clearAuthToken();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('cmp_connect_unauthorized', {
        detail: { message: 'Your session has ended. Please log in again.' }
      }));
    }
  }
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.message || failMessage);
  }
  return response.blob();
}

export default cmpConnectApi;


// Developer workspace API (services/developerApi.js) inhi helpers ko use karta hai
export { apiRequest, toQuery, downloadCsv };
