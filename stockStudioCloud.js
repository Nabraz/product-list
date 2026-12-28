/**
 * Pranish Store — Stock Verification Studio Cloud Sync (Supabase)
 * Uses AppCore, adds flushPending() on tab close/hide, and guards against
 * realtime updates clobbering unsaved local edits.
 */
(function (global) {
  'use strict';

  const core = global.AppCore;
  const CONFIG = {
    url: (core && core.SUPABASE_CONFIG.url) || 'https://ubgffcxvcpatshfgklqo.supabase.co',
    anonKey: (core && core.SUPABASE_CONFIG.anonKey) || 'sb_publishable_3V1cAp6Xx_bAydW_wuToOA_Gr9jWWcI',
    table: 'stock_studio_state',
    rowId: 'default'
  };

  const CLIENT_ID = `studio_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  let localClient = null;
  let channel = null;
  let saveTimer = null;
  let pendingState = null;
  let lastStatusCallback = null;
  let isSaving = false;

  function isConfigured() {
    if (core && core.isSupabaseConfigured) return core.isSupabaseConfigured();
    return Boolean(
      CONFIG.url &&
      CONFIG.anonKey &&
      !CONFIG.url.includes('YOUR_') &&
      !CONFIG.anonKey.includes('YOUR_') &&
      global.supabase &&
      typeof global.supabase.createClient === 'function'
    );
  }

  function getClient() {
    if (!isConfigured()) return null;
    if (core && core.getSupabaseClient) return core.getSupabaseClient();
    if (!localClient) {
      const baseUrl = String(CONFIG.url).trim().replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
      localClient = global.supabase.createClient(baseUrl, CONFIG.anonKey, {
        auth: { persistSession: false }
      });
    }
    return localClient;
  }

  function run(fn, opts) {
    if (core && core.withRetry) return core.withRetry(fn, opts);
    return Promise.resolve().then(fn);
  }

  function isValidState(parsed) {
    return Boolean(
      parsed &&
      (parsed.version === 2 || parsed.version === 3 || parsed.version === 4) &&
      Array.isArray(parsed.groups) &&
      Array.isArray(parsed.departments)
    );
  }

  function normalizeState(parsed) {
    if (!parsed.deptStock || typeof parsed.deptStock !== 'object') {
      parsed.deptStock = {};
    }
    if (!parsed.deptDisabledItems || typeof parsed.deptDisabledItems !== 'object') {
      parsed.deptDisabledItems = {};
    }
    return parsed;
  }

  function hasPendingSave() {
    return Boolean(pendingState || isSaving);
  }

  async function loadDefaults() {
    try {
      const req = fetch('stock-studio-data.json', { cache: 'no-cache' });
      const response = core && core.withTimeout ? await core.withTimeout(req, 10000, 'Loading defaults') : await req;
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const parsed = await response.json();
      if (isValidState(parsed)) return normalizeState(parsed);
    } catch (error) {
      console.warn('Unable to fetch stock-studio-data.json:', error);
    }
    return null;
  }

  async function loadRemote() {
    const sb = getClient();
    if (!sb) return null;
    return run(async () => {
      const { data, error } = await sb
        .from(CONFIG.table)
        .select('state, updated_at, updated_by')
        .eq('id', CONFIG.rowId)
        .maybeSingle();
      if (error) throw error;
      if (!data || !isValidState(data.state)) return null;
      return {
        state: normalizeState(data.state),
        updatedAt: data.updated_at || '',
        updatedBy: data.updated_by || ''
      };
    }, { label: 'Loading studio state', retries: 2, timeoutMs: 12000 });
  }

  async function saveRemoteNow(state) {
    const sb = getClient();
    if (!sb) return false;
    const payload = {
      id: CONFIG.rowId,
      state: normalizeState(JSON.parse(JSON.stringify(state))),
      updated_by: CLIENT_ID
    };
    return run(async () => {
      const { error } = await sb
        .from(CONFIG.table)
        .upsert(payload, { onConflict: 'id' });
      if (error) throw error;
      return true;
    }, { label: 'Saving studio state', retries: 2, timeoutMs: 15000 });
  }

  async function flushPending() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!pendingState || !isConfigured()) return false;
    const snapshot = pendingState;
    pendingState = null;
    isSaving = true;
    try {
      await saveRemoteNow(snapshot);
      if (lastStatusCallback) lastStatusCallback('live', 'Cloud: Saved');
      return true;
    } catch (error) {
      pendingState = pendingState || snapshot;
      console.error('Unable to save stock studio state to Supabase:', error);
      const detail = core && core.normalizeError ? `: ${core.normalizeError(error)}` : (error && error.message ? `: ${error.message}` : '');
      if (lastStatusCallback) lastStatusCallback('error', `Cloud: Save failed${detail}`);
      return false;
    } finally {
      isSaving = false;
    }
  }

  function scheduleSave(state, onStatus) {
    if (!isConfigured()) return;
    pendingState = state;
    if (onStatus) lastStatusCallback = onStatus;
    if (onStatus) onStatus('saving', 'Cloud: Saving…');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { flushPending(); }, 450);
  }

  function unsubscribe() {
    const sb = getClient();
    if (sb && channel) {
      try { sb.removeChannel(channel); } catch (_) {}
      channel = null;
    }
  }

  function subscribe(onRemoteUpdate) {
    const sb = getClient();
    if (!sb) return null;
    unsubscribe();
    channel = sb
      .channel(`stock_studio_${CONFIG.rowId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: CONFIG.table, filter: `id=eq.${CONFIG.rowId}` },
        payload => {
          const row = payload && payload.new;
          if (!row || row.updated_by === CLIENT_ID) return;
          if (hasPendingSave()) return;
          if (!isValidState(row.state)) return;
          onRemoteUpdate(normalizeState(row.state), row.updated_at || '');
        }
      )
      .subscribe();
    return channel;
  }

  global.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && pendingState) flushPending();
  });
  global.addEventListener('pagehide', () => {
    if (pendingState) flushPending();
    unsubscribe();
  });

  global.StockStudioCloud = {
    CONFIG,
    isConfigured,
    isValidState,
    normalizeState,
    hasPendingSave,
    loadDefaults,
    loadRemote,
    saveRemoteNow,
    scheduleSave,
    flushPending,
    subscribe,
    unsubscribe
  };
})(window);
