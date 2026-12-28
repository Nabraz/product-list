/**
 * Pranish Store — Shared App Core
 * Centralizes Supabase config/client, VAT valuation rule (1.13x high-value / 1.00x accessories),
 * Light/Dark/System theme manager, unified SVG icons, resilient network helpers,
 * safe storage, accessible UI primitives, lazy script loader, and Service Worker registration.
 */
(function (global) {
  'use strict';

  const SUPABASE_CONFIG = Object.freeze({
    url: 'https://ubgffcxvcpatshfgklqo.supabase.co',
    anonKey: 'sb_publishable_3V1cAp6Xx_bAydW_wuToOA_Gr9jWWcI'
  });

  const THEME_STORAGE_KEY = 'pranish_theme';
  const HIGH_VALUE_VAT_MULTIPLIER = 1.13;
  const ACCESSORY_VAT_MULTIPLIER = 1.0;

  // High-value device code prefixes (Android, iPhone, iPad, MacBook, Laptop)
  const HIGH_VALUE_CODE_PREFIXES = ['111.', '106.', '13.', '18.', '110.'];
  const HIGH_VALUE_GROUPS = new Set([
    'android', 'andorid', 'iphone', 'ipad', 'macbook', 'laptop', 'laptops',
    'tab', 'tablet', 'tablets', 'mac', 'smartphones', 'smartphone', 'mobiles', 'mobile'
  ]);
  const ACCESSORY_TERM_RE = /\b(accessor(?:y|ies)?|case|cover|cable|charger|adapter|adaptor|glass|guard|protector|sleeve|bag|pouch|strap|band|skin|film|holder|stand|mount|hub|dock|mouse|keyboard|pencil|earbud|airpod|headphone|speaker|power\s*bank|cleaner|kit)\b/i;

  let sharedSupabaseClient = null;
  const loadedScripts = new Map();

  /* ---------- VAT Valuation Classifier ---------- */
  function isHighValueItem(row = {}) {
    if (!row || typeof row !== 'object') return false;
    const code = String(row['ITEM CODE'] || row.itemCode || '').trim();
    if (code && HIGH_VALUE_CODE_PREFIXES.some(prefix => code.startsWith(prefix))) {
      return true;
    }
    const mg = String(row['MAIN GROUP'] || row.mainGroup || '').trim().toLowerCase();
    const cat = String(row.CATEGORY || row.category || '').trim().toLowerCase();
    if (mg && !ACCESSORY_TERM_RE.test(mg) && HIGH_VALUE_GROUPS.has(mg)) return true;
    if (cat && !ACCESSORY_TERM_RE.test(cat) && HIGH_VALUE_GROUPS.has(cat)) return true;
    // Handle descriptive group names like "Samsung Tab", "Apple iPad", "Android Phone"
    const combinedGroup = `${mg} ${cat}`.trim();
    if (combinedGroup && !ACCESSORY_TERM_RE.test(combinedGroup)) {
      if (/\b(android|andorid|iphone|ipad|macbook|laptops?|tablets?|tabs?)\b/i.test(combinedGroup)) {
        return true;
      }
    }
    return false;
  }

  function getVatMultiplier(row = {}) {
    return isHighValueItem(row) ? HIGH_VALUE_VAT_MULTIPLIER : ACCESSORY_VAT_MULTIPLIER;
  }

  /* ---------- Unified Stroke SVG Icons (Lucide-style) ---------- */
  const ICONS = Object.freeze({
    inventory: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>',
    docs: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8"/><path d="M8 17h6"/></svg>',
    verify: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m9 12 2 2 4-4"/><path d="M8 4V2"/><path d="M16 4V2"/></svg>',
    scan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/></svg>',
    sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>',
    moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>',
    monitor: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg>',
    eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>',
    eyeOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c6.5 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3.5 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><path d="m2 2 20 20"/></svg>',
    sync: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>',
    print: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>'
  });

  /* ---------- Utilities ---------- */
  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[ch]));
  }

  function parseNum(value) {
    if (value === null || value === undefined || value === '' || value === '-') return 0;
    const match = String(value).replace(/,/g, '').match(/-?(?:\d+(?:\.\d+)?|\.\d+)/);
    const parsed = match ? Number.parseFloat(match[0]) : NaN;
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function fmtNumber(value, decimals = 0) {
    return parseNum(value).toLocaleString('en-IN', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    });
  }

  function fmtCurrency(value, decimals = 0) {
    return `Rs. ${fmtNumber(value, decimals)}`;
  }

  function debounce(fn, wait = 150) {
    let timer = null;
    return function debounced(...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), wait);
    };
  }

  function throttle(fn, wait = 120) {
    let last = 0;
    let timer = null;
    return function throttled(...args) {
      const now = Date.now();
      const remaining = wait - (now - last);
      if (remaining <= 0) {
        clearTimeout(timer);
        timer = null;
        last = now;
        fn.apply(this, args);
      } else if (!timer) {
        timer = setTimeout(() => {
          last = Date.now();
          timer = null;
          fn.apply(this, args);
        }, remaining);
      }
    };
  }

  function normalizeError(error, fallback = 'Something went wrong. Please try again.') {
    if (!error) return fallback;
    if (typeof error === 'string') return error;
    const msg = String(error.message || error.error_description || '').trim();
    if (/failed to fetch|networkerror|load failed/i.test(msg)) {
      return 'Network unavailable. Check your internet connection and retry.';
    }
    if (/timeout|timed out/i.test(msg)) {
      return 'The request took too long. Please retry on a stronger connection.';
    }
    if (/jwt|unauthorized|401/i.test(msg)) {
      return 'Authentication required or session expired.';
    }
    if (/permission denied|row-level security|403/i.test(msg)) {
      return 'Permission denied by database security policy.';
    }
    return msg || fallback;
  }

  /* ---------- Safe Storage Wrapper ---------- */
  const storage = {
    get(key, fallback = null) {
      try {
        const value = global.localStorage.getItem(key);
        return value === null ? fallback : value;
      } catch (_) {
        return fallback;
      }
    },
    set(key, value) {
      try {
        global.localStorage.setItem(key, value);
        return true;
      } catch (error) {
        console.warn(`Unable to persist localStorage key "${key}":`, error);
        return false;
      }
    },
    remove(key) {
      try {
        global.localStorage.removeItem(key);
        return true;
      } catch (_) {
        return false;
      }
    },
    getJSON(key, fallback = null) {
      const raw = storage.get(key);
      if (raw === null) return fallback;
      try {
        return JSON.parse(raw);
      } catch (error) {
        console.warn(`Unable to parse JSON from localStorage key "${key}":`, error);
        return fallback;
      }
    },
    setJSON(key, value) {
      try {
        return storage.set(key, JSON.stringify(value));
      } catch (error) {
        console.warn(`Unable to serialize JSON for localStorage key "${key}":`, error);
        return false;
      }
    }
  };

  /* ---------- Theme Manager (Light / Dark / System) ---------- */
  const mediaDark = typeof global.matchMedia === 'function'
    ? global.matchMedia('(prefers-color-scheme: dark)')
    : null;

  function getThemePreference() {
    const saved = storage.get(THEME_STORAGE_KEY, 'system');
    return saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'system';
  }

  function resolveTheme(pref = getThemePreference()) {
    if (pref === 'light' || pref === 'dark') return pref;
    return mediaDark && mediaDark.matches ? 'dark' : 'light';
  }

  function syncThemeSwitchButtons(pref) {
    document.querySelectorAll('[data-theme-switch]').forEach(group => {
      group.querySelectorAll('[data-theme-opt]').forEach(btn => {
        const active = btn.dataset.themeOpt === pref;
        btn.setAttribute('aria-checked', String(active));
      });
    });
    const labels = { system: 'Theme: System (tap to switch to Light)', light: 'Theme: Light (tap to switch to Dark)', dark: 'Theme: Dark (tap to switch to System)' };
    const icon = pref === 'light' ? ICONS.sun : pref === 'dark' ? ICONS.moon : ICONS.monitor;
    document.querySelectorAll('[data-theme-cycle]').forEach(btn => {
      btn.innerHTML = icon;
      btn.setAttribute('aria-label', labels[pref] || labels.system);
      btn.setAttribute('title', labels[pref] || labels.system);
    });
  }

  function applyTheme(pref = getThemePreference(), emit = true) {
    const resolved = resolveTheme(pref);
    const root = document.documentElement;
    root.dataset.themePreference = pref;
    root.dataset.theme = resolved;
    root.style.colorScheme = resolved;
    root.style.backgroundColor = resolved === 'dark' ? '#0b1220' : '#eef2f7';
    if (document.body) {
      document.body.style.backgroundColor = resolved === 'dark' ? '#0b1220' : '#eef2f7';
    }
    const statusBarColor = resolved === 'dark' ? '#0f172a' : '#ffffff';
    let metaTheme = document.querySelector('meta[name="theme-color"]');
    if (!metaTheme && document.head) {
      metaTheme = document.createElement('meta');
      metaTheme.setAttribute('name', 'theme-color');
      document.head.appendChild(metaTheme);
    }
    if (metaTheme) metaTheme.setAttribute('content', statusBarColor);
    const appleStatus = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    if (appleStatus) appleStatus.setAttribute('content', resolved === 'dark' ? 'black-translucent' : 'default');
    syncThemeSwitchButtons(pref);
    if (emit) {
      try {
        global.dispatchEvent(new CustomEvent('pranish-theme-change', { detail: { preference: pref, theme: resolved } }));
      } catch (_) {}
    }
    return resolved;
  }

  function cycleTheme() {
    const order = ['system', 'light', 'dark'];
    const cur = getThemePreference();
    const next = order[(order.indexOf(cur) + 1) % order.length];
    setTheme(next);
    toast(`Theme: ${next.charAt(0).toUpperCase() + next.slice(1)}`, 'info', 1400);
    return next;
  }

  function setTheme(pref) {
    const normalized = pref === 'light' || pref === 'dark' ? pref : 'system';
    storage.set(THEME_STORAGE_KEY, normalized);
    return applyTheme(normalized, true);
  }

  function mountThemeSwitchers() {
    document.querySelectorAll('[data-theme-switch]').forEach(el => {
      if (el.dataset.mounted === 'true') return;
      el.dataset.mounted = 'true';
      el.classList.add('ps-theme-switch');
      el.setAttribute('role', 'radiogroup');
      el.setAttribute('aria-label', 'Color theme');
      el.innerHTML = [
        { key: 'light', label: 'Light theme', icon: ICONS.sun },
        { key: 'dark', label: 'Dark theme', icon: ICONS.moon },
        { key: 'system', label: 'System theme', icon: ICONS.monitor }
      ].map(opt => (
        `<button type="button" role="radio" class="ps-theme-btn" data-theme-opt="${opt.key}" aria-label="${opt.label}" title="${opt.label}" aria-checked="false">${opt.icon}</button>`
      )).join('');
      el.addEventListener('click', event => {
        const btn = event.target.closest('[data-theme-opt]');
        if (btn) setTheme(btn.dataset.themeOpt);
      });
    });
    document.querySelectorAll('[data-theme-cycle]').forEach(btn => {
      if (btn.dataset.mounted === 'true') return;
      btn.dataset.mounted = 'true';
      btn.classList.add('ps-theme-cycle');
      btn.addEventListener('click', () => cycleTheme());
    });
    syncThemeSwitchButtons(getThemePreference());
  }

  // Apply immediately to avoid FOUC
  applyTheme(getThemePreference(), false);
  if (mediaDark) {
    const onSchemeChange = () => {
      if (getThemePreference() === 'system') applyTheme('system', true);
    };
    if (typeof mediaDark.addEventListener === 'function') mediaDark.addEventListener('change', onSchemeChange);
    else if (typeof mediaDark.addListener === 'function') mediaDark.addListener(onSchemeChange);
  }
  global.addEventListener('storage', event => {
    if (event.key === THEME_STORAGE_KEY) applyTheme(getThemePreference(), true);
  });

  /* ---------- Resilient Async Helpers ---------- */
  function withTimeout(promise, ms = 12000, label = 'Request') {
    let timer;
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s.`)), ms);
    });
    return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
  }

  async function withRetry(fn, opts = {}) {
    const retries = Number.isInteger(opts.retries) ? opts.retries : 2;
    const baseDelay = opts.baseDelayMs || 450;
    const timeoutMs = opts.timeoutMs || 12000;
    const label = opts.label || 'Request';
    let lastError = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await withTimeout(Promise.resolve().then(fn), timeoutMs, label);
      } catch (err) {
        lastError = err;
        const msg = String(err?.message || '');
        const nonRetryable = /required|permission denied|row-level security|invalid|400|401|403|404/i.test(msg);
        if (attempt === retries || nonRetryable) break;
        const jitter = Math.floor(Math.random() * 180);
        await new Promise(resolve => setTimeout(resolve, baseDelay * Math.pow(2, attempt) + jitter));
      }
    }
    throw lastError;
  }

  /* ---------- Centralized Supabase Client ---------- */
  function isSupabaseConfigured(overrideConfig) {
    const cfg = overrideConfig || SUPABASE_CONFIG;
    return Boolean(
      cfg.url &&
      cfg.anonKey &&
      !String(cfg.url).includes('YOUR_') &&
      !String(cfg.anonKey).includes('YOUR_') &&
      global.supabase &&
      typeof global.supabase.createClient === 'function'
    );
  }

  function getSupabaseClient(overrideConfig) {
    const cfg = overrideConfig || SUPABASE_CONFIG;
    if (!isSupabaseConfigured(cfg)) return null;
    if (!overrideConfig && sharedSupabaseClient) return sharedSupabaseClient;
    const baseUrl = String(cfg.url).trim().replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
    const client = global.supabase.createClient(baseUrl, cfg.anonKey, {
      auth: { persistSession: false }
    });
    if (!overrideConfig) sharedSupabaseClient = client;
    return client;
  }

  /* ---------- Lazy External Script Loader ---------- */
  function loadScript(src, attrs = {}) {
    if (loadedScripts.has(src)) return loadedScripts.get(src);
    const promise = new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing && existing.dataset.loaded === 'true') return resolve(src);
      const script = existing || document.createElement('script');
      if (!existing) {
        script.src = src;
        script.async = true;
        Object.entries(attrs).forEach(([k, v]) => { if (v !== undefined && v !== null) script.setAttribute(k, v); });
      }
      script.addEventListener('load', () => {
        script.dataset.loaded = 'true';
        resolve(src);
      }, { once: true });
      script.addEventListener('error', () => {
        loadedScripts.delete(src);
        reject(new Error(`Failed to load script: ${src}`));
      }, { once: true });
      if (!existing) document.head.appendChild(script);
    });
    loadedScripts.set(src, promise);
    return promise;
  }

  /* ---------- Accessible UI Primitives ---------- */
  function getToastRegion() {
    let region = document.getElementById('ds-toast-region');
    if (!region && document.body) {
      region = document.createElement('div');
      region.id = 'ds-toast-region';
      region.className = 'ds-toast-region';
      region.setAttribute('role', 'region');
      region.setAttribute('aria-label', 'Notifications');
      region.setAttribute('aria-live', 'polite');
      document.body.appendChild(region);
    }
    return region;
  }

  function toast(message, variant = 'info', duration = 3200) {
    const region = getToastRegion();
    if (!region) return;
    const item = document.createElement('div');
    const level = variant === true ? 'error' : variant === false ? 'info' : String(variant || 'info');
    item.className = `ds-toast is-${level}`;
    item.setAttribute('role', level === 'error' ? 'alert' : 'status');
    item.textContent = String(message ?? '');
    region.appendChild(item);

    while (region.children.length > 3) {
      region.firstElementChild.remove();
    }
    setTimeout(() => {
      item.classList.add('is-out');
      setTimeout(() => item.remove(), 220);
    }, Math.max(1200, duration));
  }

  function confirmDialog(options = {}) {
    const {
      title = 'Confirm action',
      message = 'Are you sure you want to continue?',
      confirmLabel = 'Confirm',
      cancelLabel = 'Cancel',
      danger = false
    } = typeof options === 'string' ? { message: options } : options;

    return new Promise(resolve => {
      if (!document.body) return resolve(false);
      const previousFocus = document.activeElement;
      const backdrop = document.createElement('div');
      backdrop.className = 'ds-modal-backdrop';
      backdrop.setAttribute('role', 'dialog');
      backdrop.setAttribute('aria-modal', 'true');
      const titleId = `ds-confirm-title-${Date.now()}`;
      backdrop.setAttribute('aria-labelledby', titleId);

      backdrop.innerHTML = `
        <div class="ds-modal-card">
          <h2 class="ds-modal-title" id="${titleId}">${escapeHtml(title)}</h2>
          <p class="ds-modal-body">${escapeHtml(message)}</p>
          <div class="ds-modal-actions">
            <button type="button" class="ds-btn ds-btn-secondary" data-ds-action="cancel">${escapeHtml(cancelLabel)}</button>
            <button type="button" class="ds-btn ${danger ? 'ds-btn-danger' : 'ds-btn-primary'}" data-ds-action="confirm">${escapeHtml(confirmLabel)}</button>
          </div>
        </div>
      `;

      const cleanup = result => {
        document.removeEventListener('keydown', onKeyDown, true);
        backdrop.remove();
        if (previousFocus && typeof previousFocus.focus === 'function') {
          try { previousFocus.focus(); } catch (_) {}
        }
        resolve(result);
      };

      const onKeyDown = event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          cleanup(false);
        }
        if (event.key === 'Tab') {
          const focusables = [...backdrop.querySelectorAll('button')];
          if (!focusables.length) return;
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }
      };

      backdrop.addEventListener('click', event => {
        if (event.target === backdrop) return cleanup(false);
        const btn = event.target.closest('[data-ds-action]');
        if (!btn) return;
        cleanup(btn.dataset.dsAction === 'confirm');
      });

      document.addEventListener('keydown', onKeyDown, true);
      document.body.appendChild(backdrop);
      const confirmBtn = backdrop.querySelector('[data-ds-action="confirm"]');
      const cancelBtn = backdrop.querySelector('[data-ds-action="cancel"]');
      (danger ? cancelBtn : confirmBtn)?.focus();
    });
  }

  function setButtonLoading(button, isLoading, loadingText) {
    if (!button) return;
    if (isLoading) {
      if (!button.dataset.dsOrigText) button.dataset.dsOrigText = button.textContent;
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      button.classList.add('is-loading');
      if (loadingText) button.textContent = loadingText;
    } else {
      button.disabled = false;
      button.removeAttribute('aria-busy');
      button.classList.remove('is-loading');
      if (button.dataset.dsOrigText) {
        button.textContent = button.dataset.dsOrigText;
        delete button.dataset.dsOrigText;
      }
    }
  }

  function initNetworkStatus() {
    if (!document.body || initNetworkStatus._bound) return;
    initNetworkStatus._bound = true;
    let banner = null;
    let hideTimer = null;

    const show = online => {
      if (!banner) {
        banner = document.createElement('div');
        banner.className = 'ds-network-banner';
        banner.setAttribute('role', 'status');
        banner.setAttribute('aria-live', 'polite');
        document.body.appendChild(banner);
      }
      clearTimeout(hideTimer);
      banner.className = `ds-network-banner ${online ? 'is-online' : 'is-offline'}`;
      banner.textContent = online
        ? 'Back online — syncing changes'
        : 'Offline mode — showing cached data';
      if (online) {
        hideTimer = setTimeout(() => {
          banner?.remove();
          banner = null;
        }, 2800);
      }
    };

    if (navigator.onLine === false) show(false);
    global.addEventListener('offline', () => show(false));
    global.addEventListener('online', () => show(true));
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    const protocol = global.location && global.location.protocol;
    if (protocol !== 'https:' && protocol !== 'http:') return;
    const run = () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(err => {
        console.warn('Service worker registration skipped:', err?.message || err);
      });
    };
    if (document.readyState === 'complete') run();
    else global.addEventListener('load', run, { once: true });
  }

  function initMobileScrollChrome() {
    if (initMobileScrollChrome._bound) return;
    initMobileScrollChrome._bound = true;
    const root = document.documentElement;
    const mobileQuery = typeof global.matchMedia === 'function' ? global.matchMedia('(max-width: 859px)') : null;
    let lastY = global.scrollY || 0;
    let ticking = false;
    const THRESHOLD = 8;

    const show = () => root.classList.remove('ps-chrome-hidden');
    const hide = () => root.classList.add('ps-chrome-hidden');

    const update = () => {
      ticking = false;
      if (mobileQuery && !mobileQuery.matches) {
        show();
        return;
      }
      const y = Math.max(0, global.scrollY || 0);
      const activeEl = document.activeElement;
      const typing = activeEl && /^(INPUT|TEXTAREA|SELECT)$/.test(activeEl.tagName);
      if (y <= 48 || typing) {
        show();
        lastY = y;
        return;
      }
      const delta = y - lastY;
      if (Math.abs(delta) < THRESHOLD) return;
      if (delta > 0) hide();
      else show();
      lastY = y;
    };

    global.addEventListener('scroll', () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    }, { passive: true });
    global.addEventListener('focusin', e => {
      if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) show();
    });
    if (mobileQuery && typeof mobileQuery.addEventListener === 'function') {
      mobileQuery.addEventListener('change', () => { if (!mobileQuery.matches) show(); });
    }
    global.addEventListener('resize', () => { if (global.innerWidth >= 860) show(); }, { passive: true });
  }

  function onReady() {
    initNetworkStatus();
    mountThemeSwitchers();
    initMobileScrollChrome();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onReady, { once: true });
  } else {
    onReady();
  }
  registerServiceWorker();

  global.AppTheme = {
    getPreference: getThemePreference,
    getResolved: resolveTheme,
    set: setTheme,
    cycle: cycleTheme,
    apply: applyTheme,
    mountSwitchers: mountThemeSwitchers
  };

  global.AppCore = {
    SUPABASE_CONFIG,
    HIGH_VALUE_VAT_MULTIPLIER,
    ACCESSORY_VAT_MULTIPLIER,
    isHighValueItem,
    getVatMultiplier,
    escapeHtml,
    parseNum,
    fmtNumber,
    fmtCurrency,
    debounce,
    throttle,
    normalizeError,
    withTimeout,
    withRetry,
    storage,
    isSupabaseConfigured,
    getSupabaseClient,
    loadScript
  };

  global.AppUI = {
    icons: ICONS,
    toast,
    confirm: confirmDialog,
    setButtonLoading,
    initNetworkStatus,
    mountThemeSwitchers
  };
})(window);
