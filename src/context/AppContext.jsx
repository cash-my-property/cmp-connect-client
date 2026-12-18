import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';

import { cmpConnectApi, getAuthToken, setAuthToken, clearAuthToken, QUOTA_EVENT } from '../services/cmpConnectApi';
import { allowanceMeta, normalizeAllowance } from '../utils/freeAllowance';
import { can as checkPermission, hasAny as checkHasAny } from '../utils/permissions';
import { RT_RESYNC, startRealtime, stopRealtime, useRealtime } from '../services/realtime';

const AppContext = createContext();

export function AppProvider({ children }) {
  const [platform, setPlatform] = useState('listings'); // 'listings' | 'auctions'
  const [theme, setTheme] = useState(() => {
    return (typeof localStorage !== 'undefined' && localStorage.getItem('cmp_theme')) || 'light';
  });
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isAssistantOpen, setIsAssistantOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);

  // CMP Connect Real Auth State
  const [authToken, setAuthTokenState] = useState(() => getAuthToken());
  const [account, setAccount] = useState(null);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [isAuthLoading, setIsAuthLoading] = useState(true);

  // Sirf live data — har cheez API se (mock mode hata diya gaya)

  const blankAgency = (acc) => ({
    name: acc?.organization?.companyName || 'My Agency',
    orn: acc?.organization?.orn || '—',
    tradeLicense: '—',
    ded: '—',
    email: acc?.email || '—',
    phone: acc?.mobile || '—',
    whatsapp: '—',
    address: '—',
    website: '—',
    credits: 0,
    creditsExpiryDays: 0,
    currentUser: {
      name: acc?.fullName || 'User',
      initials: acc?.fullName
        ? acc.fullName.split(' ').map((n) => n[0]).filter(Boolean).slice(0, 2).join('').toUpperCase()
        : 'U',
      role: acc?.role?.name || (typeof acc?.role === 'string' ? acc.role : acc?.role?.key) || 'User',
      email: acc?.email || '—'
    }
  });

  // Shared state — pages apna data API se bharte hain (koi static data nahi)
  const [agency, setAgency] = useState(() => blankAgency(null));
  const [listings, setListings] = useState([]);
  const [clients, setClients] = useState([]);
  const [rtoLots, setRtoLots] = useState([]);
  const [followUps, setFollowUps] = useState([]);
  const [team, setTeam] = useState([]);
  const [needsYou, setNeedsYou] = useState([]);
  const [transactions, setTransactions] = useState([]);

  // Account aaye / badle to agency ka khaka us se bharo
  useEffect(() => {
    setAgency((prev) => ({ ...prev, ...blankAgency(account) }));
  }, [account]);

  // Validate session on app mount (supports httpOnly cookies & hybrid tokens)
  useEffect(() => {
    const token = getAuthToken();

    cmpConnectApi.getMe(token, { _silent: true })
      .then((res) => {
        const acc = res?.data;
        if (acc) {
          setAccount(acc);
          setMustChangePassword(Boolean(acc.mustChangePassword));
          setAuthTokenState((prev) => prev || 'cookie_session_active');
          setAgency((prev) => ({
            ...prev,
            name: acc.organization?.companyName || prev.name,
            orn: acc.organization?.orn || prev.orn,
            currentUser: {
              ...prev.currentUser,
              name: acc.fullName || prev.currentUser.name,
              email: acc.email || prev.currentUser.email,
              // role is { name, key } from the API; never put the object itself in (it's rendered as text)
              role: acc.role?.name || (typeof acc.role === 'string' ? acc.role : acc.role?.key) || prev.currentUser.role,
              initials: acc.fullName
                ? acc.fullName.split(' ').map((n) => n[0]).filter(Boolean).slice(0, 2).join('').toUpperCase()
                : prev.currentUser.initials
            }
          }));
        }
      })
      .catch((err) => {
        // Not logged in or session expired
        clearAuthToken();
        setAuthTokenState(null);
        setAccount(null);
        setMustChangePassword(false);
      })
      .finally(() => {
        setIsAuthLoading(false);
      });
  }, []);

  // Listen for global 401 Unauthorized events from apiRequest
  useEffect(() => {
    const handleUnauthorized = (e) => {
      console.warn('[AppContext] Unauthorized 401 received:', e.detail?.message);
      clearAuthToken();
      setAuthTokenState(null);
      setAccount(null);
      setMustChangePassword(false);
      try {
        sessionStorage.setItem(
          'cmp_connect_auth_notice',
          e.detail?.message || 'Your session has expired. Please sign in again.'
        );
      } catch {}
    };

    window.addEventListener('cmp_connect_unauthorized', handleUnauthorized);
    return () => window.removeEventListener('cmp_connect_unauthorized', handleUnauthorized);
  }, []);

  // Multi-tab session synchronization on document visibility change
  useEffect(() => {
    const handleVisibilityChange = async () => {
      if (document.hidden || !account?.id || isAuthLoading) {
        return;
      }

      try {
        const res = await cmpConnectApi.getMe(undefined, { _silent: true });
        const freshAcc = res?.data;
        if (!freshAcc) {
          // Session ended in another tab
          logout();
          return;
        }

        if (freshAcc.id !== account.id) {
          // User switched accounts in another tab -> sync account and reload
          setAccount(freshAcc);
          setMustChangePassword(Boolean(freshAcc.mustChangePassword));
          window.location.reload();
        }
      } catch (err) {
        if (err.status === 401) {
          logout();
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [account?.id, isAuthLoading]);

  const loginUser = ({ token, account: acc, mustChangePassword: mcp, rememberMe = false }) => {
    const effectiveToken = token || (acc ? 'cookie_session_active' : null);
    if (token) {
      setAuthToken(token, rememberMe);
    }
    setAuthTokenState(effectiveToken);
    setAccount(acc);
    setMustChangePassword(Boolean(mcp));
    if (acc) {
      setAgency((prev) => ({
        ...prev,
        name: acc.organization?.companyName || prev.name,
        orn: acc.organization?.orn || prev.orn,
        currentUser: {
          ...prev.currentUser,
          name: acc.fullName || prev.currentUser.name,
          email: acc.email || prev.currentUser.email,
          role: acc.role?.name || (typeof acc.role === 'string' ? acc.role : acc.role?.key) || prev.currentUser.role,
          initials: acc.fullName
            ? acc.fullName.split(' ').map((n) => n[0]).filter(Boolean).slice(0, 2).join('').toUpperCase()
            : prev.currentUser.initials
        }
      }));
    }
  };

  const updateToken = (newToken) => {
    if (newToken) {
      setAuthToken(newToken);
      setAuthTokenState(newToken);
    }
    setMustChangePassword(false);
    if (account) {
      setAccount((prev) => (prev ? { ...prev, mustChangePassword: false } : prev));
    }
  };

  const logout = async () => {
    try {
      await cmpConnectApi.logout();
    } catch (err) {
      // Ignore network errors on logout
    } finally {
      clearAuthToken();
      setAuthTokenState(null);
      setAccount(null);
      setMustChangePassword(false);
    }
  };

  const isAuthenticated = Boolean(account && !mustChangePassword);

  // Workspace: account type se (onboarding pe approve hua)
  const workspace = account?.accountType === 'DEVELOPER' ? 'developer' : 'agency';
  const isDeveloper = workspace === 'developer';

  // Package badalna (upgrade/downgrade) poori company ka faisla — sirf Agency/Developer account ka Owner
  const canChangePackage = Boolean(account && account.role?.key === 'OWNER' && ['AGENCY', 'DEVELOPER'].includes(account.accountType || 'AGENCY'));

  // ── Free allowance ("pehli 5 muft") — header counter + Add screens ──
  // Live: GET /free-allowance (DB se har dafa gina jata hai, cache nahi). Publish / submit /
  // project save ke baad apiRequest QUOTA_EVENT bhejta hai → dobara parh lo.
  const [liveAllowance, setLiveAllowance] = useState(null);
  // { plan, overdue } — free-allowance ke saath aata hai (UNPAID bhi isi se pata chalta hai)
  const [liveAllowanceMeta, setLiveAllowanceMeta] = useState({ plan: null, overdue: false, grace: null, wallet: null });
  const allowanceSeq = useRef(0);
  const canLoadAllowance = Boolean(account?.id) && !mustChangePassword;
  const refreshFreeAllowance = useCallback(async () => {
    if (!canLoadAllowance) return;
    const seq = ++allowanceSeq.current;
    try {
      const res = await cmpConnectApi.getFreeAllowance({ _silent: true });
      if (seq === allowanceSeq.current) {
        setLiveAllowance(normalizeAllowance(res?.data));
        setLiveAllowanceMeta(allowanceMeta(res?.data));
      }
    } catch {
      // Counter na mile to kuch nahi rokna — bas dikhana band
      if (seq === allowanceSeq.current) {
        setLiveAllowance(null);
        setLiveAllowanceMeta({ plan: null, overdue: false, grace: null, wallet: null });
      }
    }
  }, [canLoadAllowance]);

  useEffect(() => {
    if (!canLoadAllowance) {
      setLiveAllowance(null);
      return undefined;
    }
    refreshFreeAllowance();
    const onChange = () => refreshFreeAllowance();
    window.addEventListener(QUOTA_EVENT, onChange);
    return () => window.removeEventListener(QUOTA_EVENT, onChange);
  }, [canLoadAllowance, account?.id, refreshFreeAllowance]);

  // ── Subscription (Stripe) — GET /billing/subscription ──
  // undefined = abhi load ho raha, null = koi plan nahi, object = plan
  const [liveSubscription, setLiveSubscription] = useState(undefined);
  // Plan na ho (cancel / kabhi liya hi nahi) to bhi top-up credits ho sakte hain — /billing/subscription
  // tab data:null deta hai, is liye balance /billing/wallet se lo
  const [noPlanBalance, setNoPlanBalance] = useState(null);
  const subscriptionSeq = useRef(0);
  const refreshSubscription = useCallback(async () => {
    if (!canLoadAllowance) return null;
    const seq = ++subscriptionSeq.current;
    let sub = null;
    try {
      const res = await cmpConnectApi.getSubscription({ _silent: true });
      sub = res?.data || null;
    } catch {
      sub = null;
    }
    if (seq !== subscriptionSeq.current) return sub;
    setLiveSubscription(sub);
    if (sub) {
      setNoPlanBalance(null);
    } else {
      try {
        const w = await cmpConnectApi.getWallet({ page: 1, limit: 1 }, { _silent: true });
        if (seq === subscriptionSeq.current) setNoPlanBalance(w?.data?.balance != null ? Number(w.data.balance) : null);
      } catch {
        if (seq === subscriptionSeq.current) setNoPlanBalance(null);
      }
    }
    return sub;
  }, [canLoadAllowance]);

  useEffect(() => {
    if (!canLoadAllowance) {
      setLiveSubscription(undefined);
      setNoPlanBalance(null);
      return;
    }
    refreshSubscription();
  }, [canLoadAllowance, account?.id, refreshSubscription]);

  // Rate card (featured / premium / refresh credits) — ek dafa, Wallet / listings / calculator sab yahi parhte hain
  const [creditRates, setCreditRates] = useState([]);
  useEffect(() => {
    if (!canLoadAllowance) { setCreditRates([]); return; }
    cmpConnectApi.getCreditRates({ _silent: true })
      .then((res) => setCreditRates(Array.isArray(res?.data) ? res.data : []))
      .catch(() => setCreditRates([]));
  }, [canLoadAllowance, account?.id]);

  // Credits kam pade (402 INSUFFICIENT_CREDITS) — banner ke liye { needed, balance, location }
  const [creditShortfall, setCreditShortfall] = useState(null);
  const clearCreditShortfall = useCallback(() => setCreditShortfall(null), []);

  // Publish / submit ke baad (kamyab ho ya 402) plan + wallet balance dobara parho — credits kat sakte hain
  useEffect(() => {
    if (!canLoadAllowance) return undefined;
    const onQuota = (e) => {
      const d = e?.detail || {};
      if (d.status === 402 && d.code === 'INSUFFICIENT_CREDITS') {
        setCreditShortfall({
          needed: Number(d.details?.needed) || null,
          balance: d.details?.balance != null ? Number(d.details.balance) : null,
          location: d.details?.price?.location?.name || d.details?.price?.input?.location || null,
          kind: d.details?.kind || 'LISTING',
          message: d.message || null,
          at: Date.now()
        });
      } else if (d.status !== 402) {
        setCreditShortfall(null);
      }
      refreshSubscription();
    };
    window.addEventListener(QUOTA_EVENT, onQuota);
    return () => window.removeEventListener(QUOTA_EVENT, onQuota);
  }, [canLoadAllowance, refreshSubscription]);

  const subscription = liveSubscription ?? null;
  const allowancePlan = liveAllowanceMeta.plan;
  // Asal credits (wallet) — subscription ya free-allowance se; plan na ho to null
  // Real-time: wallet:changed ka taaza balance (subscription dobara aaye to wahi maano)
  const [rtBalance, setRtBalance] = useState(null);
  useEffect(() => { setRtBalance(null); }, [liveSubscription, liveAllowanceMeta, noPlanBalance]);
  const walletBalance = rtBalance ?? subscription?.wallet?.balance ?? liveAllowanceMeta.wallet?.balance ?? noPlanBalance ?? null;

  // ── Real-time socket (/cmp-connect) — login par chalu, logout par band ──
  const realtimeOn = isAuthenticated && Boolean(account?.id);
  useEffect(() => {
    if (!realtimeOn) { stopRealtime(); return undefined; }
    startRealtime();
    return () => stopRealtime();
  }, [realtimeOn, account?.id]);
  useRealtime('wallet:changed', (p) => { if (p?.balance != null) setRtBalance(Number(p.balance)); });
  useRealtime(['billing:subscription', RT_RESYNC], () => { if (realtimeOn) refreshSubscription(); });
  const subscriptionLoading = canLoadAllowance && liveSubscription === undefined;
  // Do jagah se: /billing/subscription aur /free-allowance ka plan. Subscription endpoint
  // UNPAID nahi lautata, free-allowance lautata hai — is liye dono dekho.
  const hasActivePlan = ['ACTIVE', 'TRIALING'].includes(subscription?.status)
    || ['ACTIVE', 'TRIALING'].includes(allowancePlan?.status);
  const isPaymentOverdue = ['PAST_DUE', 'UNPAID'].includes(subscription?.status)
    || liveAllowanceMeta.overdue;
  // Grace (admin ke graceDays, default 3): payment fail ke baad itne din publish chalta hai.
  // inGrace = abhi chal raha hai (sirf warning); khatam = 402, publish ruka hua.
  const paymentGrace = isPaymentOverdue ? (subscription?.grace || liveAllowanceMeta.grace || null) : null;
  const isPublishingBlocked = isPaymentOverdue && !paymentGrace?.inGrace;

  // Plan wali company par '5 muft' ki had nahi lagti (backend) → counter, chips, notes sab chhupa do.
  // Overdue par bhi: wahan sab kuch payment ki wajah se rukta hai, muft ginti se nahi.
  const freeAllowance = (hasActivePlan || isPaymentOverdue) ? null : liveAllowance;

  // Real Time Offer ka haq nahi (developer / agency nahi / listings.view nahi) → platform wapas listings
  // (warna /rto se redirect ke baad bhi rail Real Time menu dikhata rehta)
  useEffect(() => {
    if (platform !== 'auctions' || !account) return;
    const rtoAllowed = !isDeveloper && account.accountType === 'AGENCY' && checkPermission(account, 'listings.view');
    if (!rtoAllowed) setPlatform('listings');
  }, [platform, account, isDeveloper]);

  // Sync data attributes to HTML root element & persist to localStorage
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    root.setAttribute('data-platform', platform);
    try {
      localStorage.setItem('cmp_theme', theme);
    } catch {}
  }, [theme, platform]);

  // Global Ctrl + K shortcut
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsSearchOpen((prev) => !prev);
      }
      if (e.key === 'Escape') {
        setIsSearchOpen(false);
        setIsAssistantOpen(false);
        setIsNotificationsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Soft circular sweep theme toggle:
  // Light -> Dark: originates at Top-Right corner (window.innerWidth, 0) and expands to Bottom-Left corner
  // Dark -> Light: originates at Bottom-Left corner (0, window.innerHeight) and expands to Top-Right corner (vice versa)
  const toggleTheme = (e) => {
    const nextTheme = theme === 'light' ? 'dark' : 'light';
    const isGoingDark = nextTheme === 'dark';

    const startX = isGoingDark ? window.innerWidth : 0;
    const startY = isGoingDark ? 0 : window.innerHeight;
    const endRadius = Math.ceil(Math.hypot(window.innerWidth, window.innerHeight) * 1.05);

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      setTheme(nextTheme);
      return;
    }

    // Modern Native View Transitions API
    if (typeof document !== 'undefined' && document.startViewTransition) {
      const transition = document.startViewTransition(() => {
        setTheme(nextTheme);
        document.documentElement.setAttribute('data-theme', nextTheme);
      });

      transition.ready
        .then(() => {
          document.documentElement.animate(
            {
              clipPath: [
                `circle(0px at ${startX}px ${startY}px)`,
                `circle(${endRadius}px at ${startX}px ${startY}px)`
              ]
            },
            {
              duration: 750,
              easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
              pseudoElement: '::view-transition-new(root)'
            }
          );
        })
        .catch(() => {
          setTheme(nextTheme);
        });
      return;
    }

    // High-fidelity fallback overlay for browsers without View Transitions API
    try {
      const overlay = document.createElement('div');
      overlay.setAttribute('aria-hidden', 'true');
      overlay.style.position = 'fixed';
      overlay.style.inset = '0';
      overlay.style.zIndex = '9999999';
      overlay.style.pointerEvents = 'none';
      overlay.style.backgroundColor = isGoingDark ? '#04150E' : '#FFFFFF';
      overlay.style.clipPath = `circle(0px at ${startX}px ${startY}px)`;
      overlay.style.transition = 'clip-path 750ms cubic-bezier(0.4, 0, 0.2, 1), opacity 250ms ease';
      document.body.appendChild(overlay);

      requestAnimationFrame(() => {
        overlay.style.clipPath = `circle(${endRadius}px at ${startX}px ${startY}px)`;
      });

      setTimeout(() => {
        setTheme(nextTheme);
        document.documentElement.setAttribute('data-theme', nextTheme);
        overlay.style.opacity = '0';
        setTimeout(() => {
          overlay.remove();
        }, 300);
      }, 500);
    } catch {
      setTheme(nextTheme);
    }
  };

  const addListing = (newListing) => {
    setListings((prev) => [newListing, ...prev]);
  };

  const moveClientStage = (clientId, newStage) => {
    setClients((prev) =>
      prev.map((c) => (c.id === clientId ? { ...c, stage: newStage } : c))
    );
  };

  const toggleFollowUp = (id) => {
    setFollowUps((prev) =>
      prev.map((item) => (item.id === id ? { ...item, done: !item.done } : item))
    );
  };

  const addFollowUp = (text) => {
    if (!text.trim()) return;
    const newItem = {
      id: Date.now(),
      text,
      status: 'Today · Just added',
      agent: agency.currentUser.name,
      done: false
    };
    setFollowUps((prev) => [newItem, ...prev]);
  };

  const extendRtoClock = (lotId, minutes = 10) => {
    setRtoLots((prev) =>
      prev.map((lot) =>
        lot.id === lotId
          ? {
              ...lot,
              clock: `+${minutes}m extended`,
              clockExtendedCount: lot.clockExtendedCount + 1
            }
          : lot
      )
    );
  };

  const placeRtoOffer = (lotId, amount) => {
    setRtoLots((prev) =>
      prev.map((lot) => {
        if (lot.id === lotId) {
          const newHighest = Math.max(lot.highestOffer || 0, amount);
          const reserveMet = newHighest >= lot.reservePrice;
          const newHistory = [
            { buyer: 'Buyer ' + Math.floor(Math.random() * 20 + 1), amount, time: 'Just now' },
            ...lot.history
          ];
          return {
            ...lot,
            highestOffer: newHighest,
            reserveMet,
            offersCount: lot.offersCount + 1,
            history: newHistory
          };
        }
        return lot;
      })
    );
  };

  const dismissNeedsYou = (id) => {
    setNeedsYou((prev) => prev.filter((item) => item.id !== id));
  };

  return (
    <AppContext.Provider
      value={{
        isAuthenticated,
        authToken: authToken || (account ? 'cookie_session_active' : null),
        account,
        setAccount,
        mustChangePassword,
        isAuthLoading,
        can: (...keys) => checkPermission(account, ...keys),
        hasAny: (...keys) => checkHasAny(account, ...keys),
        userPermissions: account?.permissions || [],
        userRole: account?.role || null,
        loginUser,
        updateToken,
        logout,
        workspace,
        isDeveloper,
        canChangePackage,
        freeAllowance,
        subscription,
        subscriptionLoading,
        hasActivePlan,
        isPaymentOverdue,
        allowancePlan,
        paymentGrace,
        walletBalance,
        creditRates,
        creditShortfall,
        clearCreditShortfall,
        isPublishingBlocked,
        refreshSubscription,
        refreshFreeAllowance,
        platform,
        setPlatform,
        theme,
        toggleTheme,
        isSearchOpen,
        setIsSearchOpen,
        isAssistantOpen,
        setIsAssistantOpen,
        isNotificationsOpen,
        setIsNotificationsOpen,
        agency,
        setAgency,
        listings,
        addListing,
        clients,
        moveClientStage,
        rtoLots,
        extendRtoClock,
        placeRtoOffer,
        followUps,
        toggleFollowUp,
        addFollowUp,
        team,
        needsYou,
        dismissNeedsYou,
        transactions
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
}
