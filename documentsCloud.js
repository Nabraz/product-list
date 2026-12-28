/**
 * Pranish Store — Documents Cloud Sync (Supabase)
 * Uses AppCore for centralized client, timeouts, retries, and error normalization.
 */
(function (global) {
  'use strict';

  const core = global.AppCore;
  const CONFIG = {
    url: (core && core.SUPABASE_CONFIG.url) || 'https://ubgffcxvcpatshfgklqo.supabase.co',
    anonKey: (core && core.SUPABASE_CONFIG.anonKey) || 'sb_publishable_3V1cAp6Xx_bAydW_wuToOA_Gr9jWWcI',
    table: 'generated_documents'
  };

  let localClient = null;
  let channel = null;

  function isConfigured() {
    if (core && core.isSupabaseConfigured) return core.isSupabaseConfigured();
    return Boolean(
      CONFIG.url &&
      CONFIG.anonKey &&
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

  async function fetchAll() {
    const sb = getClient();
    if (!sb) throw new Error('Supabase client is unavailable.');
    return run(async () => {
      const { data, error } = await sb
        .from(CONFIG.table)
        .select('id, doc_type, voucher, branch, data, created_at, updated_at')
        .order('created_at', { ascending: true });
      if (error) throw error;
      const grouped = { receipt: [], quotation: [], emi: [] };
      (Array.isArray(data) ? data : []).forEach(row => {
        if (!row || !grouped[row.doc_type]) return;
        const doc = Object.assign({}, row.data || {}, {
          id: row.id,
          voucher: row.voucher || (row.data && row.data.voucher) || '',
          branch: row.branch || (row.data && row.data.branch) || ''
        });
        grouped[row.doc_type].push(doc);
      });
      return grouped;
    }, { label: 'Fetching documents', retries: 2, timeoutMs: 12000 });
  }

  async function upsertDoc(docType, doc) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase client is unavailable.');
    const type = String(docType || '').trim();
    if (!['receipt', 'quotation', 'emi'].includes(type)) {
      throw new Error(`Invalid document type: ${type}`);
    }
    if (!doc || !doc.id) {
      throw new Error('Document id is required.');
    }
    const payload = {
      id: String(doc.id),
      doc_type: type,
      voucher: String(doc.voucher || '').trim(),
      branch: doc.branch ? String(doc.branch).trim() : null,
      data: JSON.parse(JSON.stringify(doc))
    };
    return run(async () => {
      const { error } = await sb
        .from(CONFIG.table)
        .upsert(payload, { onConflict: 'id' });
      if (error) throw error;
      return true;
    }, { label: 'Saving document', retries: 2, timeoutMs: 12000 });
  }

  async function deleteDoc(id) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase client is unavailable.');
    if (!id) throw new Error('Document id is required.');
    return run(async () => {
      const { error } = await sb
        .from(CONFIG.table)
        .delete()
        .eq('id', String(id));
      if (error) throw error;
      return true;
    }, { label: 'Deleting document', retries: 2, timeoutMs: 12000 });
  }

  function unsubscribe() {
    const sb = getClient();
    if (sb && channel) {
      try { sb.removeChannel(channel); } catch (_) {}
      channel = null;
    }
  }

  function subscribe(onChange) {
    const sb = getClient();
    if (!sb) return null;
    unsubscribe();
    channel = sb
      .channel('generated_documents_changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: CONFIG.table },
        () => {
          if (typeof onChange === 'function') onChange();
        }
      )
      .subscribe();
    return channel;
  }

  global.addEventListener('pagehide', unsubscribe);

  global.DocumentsCloud = {
    CONFIG,
    isConfigured,
    fetchAll,
    upsertDoc,
    deleteDoc,
    subscribe,
    unsubscribe
  };
})(window);
