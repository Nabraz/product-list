(function (global) {
  'use strict';

  const CONFIG = {
    url: 'https://ubgffcxvcpatshfgklqo.supabase.co',
    anonKey: 'sb_publishable_3V1cAp6Xx_bAydW_wuToOA_Gr9jWWcI',
    table: 'generated_documents'
  };

  let client = null;
  let channel = null;

  function isConfigured() {
    return Boolean(
      CONFIG.url &&
      CONFIG.anonKey &&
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

  async function fetchAll() {
    const sb = getClient();
    if (!sb) throw new Error('Supabase client is unavailable.');
    const { data, error } = await sb
      .from(CONFIG.table)
      .select('id, doc_type, voucher, branch, data, created_at, updated_at')
      .order('created_at', { ascending: true });
    if (error) throw error;
    const grouped = { receipt: [], quotation: [], emi: [] };
    (Array.isArray(data) ? data : []).forEach(row => {
      if (!grouped[row.doc_type]) return;
      const doc = Object.assign({}, row.data || {}, {
        id: row.id,
        voucher: row.voucher || (row.data && row.data.voucher) || '',
        branch: row.branch || (row.data && row.data.branch) || ''
      });
      grouped[row.doc_type].push(doc);
    });
    return grouped;
  }

  async function upsertDoc(docType, doc) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase client is unavailable.');
    const payload = {
      id: String(doc.id),
      doc_type: String(docType),
      voucher: String(doc.voucher || ''),
      branch: doc.branch ? String(doc.branch) : null,
      data: JSON.parse(JSON.stringify(doc))
    };
    const { error } = await sb
      .from(CONFIG.table)
      .upsert(payload, { onConflict: 'id' });
    if (error) throw error;
    return true;
  }

  async function deleteDoc(id) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase client is unavailable.');
    const { error } = await sb
      .from(CONFIG.table)
      .delete()
      .eq('id', String(id));
    if (error) throw error;
    return true;
  }

  function subscribe(onChange) {
    const sb = getClient();
    if (!sb) return null;
    if (channel) {
      try { sb.removeChannel(channel); } catch (_) {}
      channel = null;
    }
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

  global.DocumentsCloud = {
    CONFIG,
    isConfigured,
    fetchAll,
    upsertDoc,
    deleteDoc,
    subscribe
  };
})(window);
