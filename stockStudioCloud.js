(function (global) {
  'use strict';

  // Paste your Supabase Project URL and anon public key here
  // (Supabase Dashboard -> Settings -> API).
  const CONFIG = {
    url: 'https://ubgffcxvcpatshfgklqo.supabase.co',
    anonKey: 'sb_publishable_3V1cAp6Xx_bAydW_wuToOA_Gr9jWWcI',
    table: 'stock_studio_state',
    rowId: 'default'
  };

  const CLIENT_ID = `studio_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  let client = null;
  let channel = null;
  let saveTimer = null;
  let pendingState = null;

  function isConfigured() {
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
    if (!client) {
      const baseUrl = String(CONFIG.url).trim().replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
      client = global.supabase.createClient(baseUrl, CONFIG.anonKey, {
        auth: { persistSession: false }
      });
    }
    return client;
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

  async function loadDefaults() {
    try {
      const response = await fetch('stock-studio-data.json', { cache: 'no-cache' });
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
  }

  async function saveRemoteNow(state) {
    const sb = getClient();
    if (!sb) return false;
    const payload = {
      id: CONFIG.rowId,
      state: normalizeState(JSON.parse(JSON.stringify(state))),
      updated_by: CLIENT_ID
    };
    const { error } = await sb
      .from(CONFIG.table)
      .upsert(payload, { onConflict: 'id' });
    if (error) throw error;
    return true;
  }

  function scheduleSave(state, onStatus) {
    if (!isConfigured()) return;
    pendingState = state;
    if (onStatus) onStatus('saving', 'Cloud: Saving…');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      const snapshot = pendingState;
      pendingState = null;
      try {
        await saveRemoteNow(snapshot);
        if (onStatus) onStatus('live', 'Cloud: Saved');
      } catch (error) {
        console.error('Unable to save stock studio state to Supabase:', error);
        const detail = error && error.message ? `: ${error.message}` : '';
        if (onStatus) onStatus('error', `Cloud: Save failed${detail}`);
      }
    }, 450);
  }

  function subscribe(onRemoteUpdate) {
    const sb = getClient();
    if (!sb) return null;
    if (channel) {
      try { sb.removeChannel(channel); } catch (_) {}
      channel = null;
    }
    channel = sb
      .channel(`stock_studio_${CONFIG.rowId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: CONFIG.table, filter: `id=eq.${CONFIG.rowId}` },
        payload => {
          const row = payload && payload.new;
          if (!row || row.updated_by === CLIENT_ID) return;
          if (!isValidState(row.state)) return;
          onRemoteUpdate(normalizeState(row.state), row.updated_at || '');
        }
      )
      .subscribe();
    return channel;
  }

  global.StockStudioCloud = {
    CONFIG,
    isConfigured,
    isValidState,
    normalizeState,
    loadDefaults,
    loadRemote,
    saveRemoteNow,
    scheduleSave,
    subscribe
  };
})(window);
