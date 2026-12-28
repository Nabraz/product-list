/**
 * Pranish Store — Physical Stock Sync (Google Sheets JSONP)
 * Single canonical localStorage key (avoids 3x quota duplication), safe fallback
 * reads, retry with timeout, and clean metadata API.
 */
(function (global) {
  'use strict';

  const SHEET_ID = '1ZbuOEyC1OkxFQGImGZEwOlfK4Zi6mLYKB2BOkep-LE0';
  const SHEET_NAME = 'physical stock';
  const CANONICAL_DATA_KEY = 'catalog_physicalstock_data';
  const CANONICAL_TIME_KEY = 'physical_stock_synced_at';
  const LEGACY_DATA_KEYS = ['inv_scan_products', 'physicalStock', 'inv_scan_product'];
  const LEGACY_TIME_KEYS = ['catalog_physicalstock_time', 'physical_stock_time'];
  const DATA_KEYS = [CANONICAL_DATA_KEY, ...LEGACY_DATA_KEYS];
  const TIME_KEYS = [CANONICAL_TIME_KEY, ...LEGACY_TIME_KEYS];
  let inFlight = null;

  function safeGet(key) {
    try { return global.localStorage.getItem(key); } catch (_) { return null; }
  }

  function safeSet(key, value) {
    try {
      global.localStorage.setItem(key, value);
      return true;
    } catch (error) {
      // Free legacy duplicate mirrors if quota is tight, then retry once.
      if (error && (error.name === 'QuotaExceededError' || error.code === 22)) {
        LEGACY_DATA_KEYS.forEach(oldKey => {
          try { global.localStorage.removeItem(oldKey); } catch (_) {}
        });
        try {
          global.localStorage.setItem(key, value);
          return true;
        } catch (retryError) {
          console.warn(`Unable to persist ${key} after clearing legacy caches:`, retryError);
          return false;
        }
      }
      console.warn(`Unable to persist ${key}:`, error);
      return false;
    }
  }

  function getSyncTime() {
    for (const key of TIME_KEYS) {
      const value = safeGet(key);
      if (value) return value;
    }
    return '';
  }

  function isToday(value) {
    if (!value) return false;
    const date = new Date(value);
    return !Number.isNaN(date.getTime()) && date.toDateString() === new Date().toDateString();
  }

  function readCache() {
    for (const key of DATA_KEYS) {
      const raw = safeGet(key);
      if (!raw) continue;
      try {
        const products = JSON.parse(raw);
        if (Array.isArray(products)) return { products, syncedAt: getSyncTime() };
        console.error(`Ignoring invalid physical stock cache in ${key}: expected an array.`);
      } catch (error) {
        console.error(`Unable to parse physical stock cache in ${key}:`, error);
      }
    }
    return null;
  }

  function isFresh() {
    try {
      const cache = readCache();
      return Boolean(cache && isToday(cache.syncedAt));
    } catch (error) {
      console.error('Unable to check physical stock cache freshness:', error);
      return false;
    }
  }

  function parseNumber(value) {
    if (value === null || value === undefined || value === '') return 0;
    const match = String(value).replace(/,/g, '').match(/-?(?:\d+(?:\.\d+)?|\.\d+)/);
    const parsed = match ? Number.parseFloat(match[0]) : NaN;
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function normalizeRows(table) {
    if (!table || !Array.isArray(table.cols) || !Array.isArray(table.rows)) {
      throw new Error('Google Sheets returned an invalid physical stock worksheet.');
    }
    const headers = table.cols.map(column => String(column?.label || '').trim());
    if (!headers.includes('ITEM CODE') && !headers.includes('ITEM NAME')) {
      throw new Error('The physical stock worksheet is missing ITEM CODE and ITEM NAME columns.');
    }
    const value = (row, index) => {
      const cell = row?.c?.[index];
      return cell ? (cell.v ?? cell.f ?? '') : '';
    };
    return table.rows.map((row, id) => {
      if (!row?.c) return null;
      const product = { id };
      headers.forEach((header, index) => {
        if (!header) return;
        const raw = value(row, index);
        product[header] = /warehouse|jawalakhel|stock|qty|quantity|rate|value|mrp/i.test(header)
          ? parseNumber(raw)
          : String(raw ?? '').trim();
      });
      return product['ITEM CODE'] || product['ITEM NAME'] ? product : null;
    }).filter(Boolean);
  }

  function persistCanonical(products, syncedAt) {
    const serialized = JSON.stringify(products);
    const stored = safeSet(CANONICAL_DATA_KEY, serialized);
    if (stored) {
      // Remove duplicate legacy copies so storage stays well under 5 MB quota.
      LEGACY_DATA_KEYS.forEach(oldKey => {
        try { global.localStorage.removeItem(oldKey); } catch (_) {}
      });
    }
    safeSet(CANONICAL_TIME_KEY, syncedAt);
    safeSet('catalog_global_time', syncedAt);
  }

  function fetchLatestOnce(timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const callback = `__physicalStockSync_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      const script = document.createElement('script');
      let settled = false;
      const cleanup = () => {
        clearTimeout(timeout);
        script.remove();
        try { delete global[callback]; } catch (_) { global[callback] = undefined; }
      };
      const fail = error => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      };
      const timeout = setTimeout(
        () => fail(new Error('Timed out while fetching physical stock from Google Sheets.')),
        timeoutMs
      );

      global[callback] = response => {
        if (settled) return;
        try {
          if (response?.status && response.status !== 'ok') {
            throw new Error(
              response.errors?.[0]?.detailed_message ||
              'Google Sheets could not return the physical stock worksheet.'
            );
          }
          const products = normalizeRows(response?.table);
          const syncedAt = new Date().toISOString();
          persistCanonical(products, syncedAt);
          settled = true;
          cleanup();
          resolve({ products, syncedAt });
        } catch (error) {
          fail(error);
        }
      };

      script.onerror = () => fail(
        new Error('Unable to load physical stock from Google Sheets. Check your connection and sheet access.')
      );
      const sheet = encodeURIComponent(SHEET_NAME);
      script.src = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=responseHandler:${callback}&sheet=${sheet}&_=${Date.now()}`;
      document.head.appendChild(script);
    });
  }

  async function fetchLatest() {
    try {
      return await fetchLatestOnce(15000);
    } catch (firstErr) {
      if (navigator.onLine === false) throw firstErr;
      await new Promise(resolve => setTimeout(resolve, 600));
      return fetchLatestOnce(20000);
    }
  }

  function ensureFresh(force) {
    let cache;
    try {
      cache = readCache();
    } catch (error) {
      return Promise.reject(error);
    }
    if (!force && cache && isToday(cache.syncedAt)) return Promise.resolve(cache);
    if (inFlight) return inFlight;
    inFlight = fetchLatest().finally(() => { inFlight = null; });
    return inFlight;
  }

  function clearCache() {
    [...DATA_KEYS, ...TIME_KEYS].forEach(key => {
      try { global.localStorage.removeItem(key); } catch (_) {}
    });
  }

  global.PhysicalStockSync = { ensureFresh, isFresh, readCache, clearCache, getSyncTime };
})(window);
