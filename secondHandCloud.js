/**
 * Pranish Store — Second Hand Devices Cloud Sync (Supabase)
 * Centralizes client via AppCore, validates numeric/status bounds, adds retry & timeout.
 */
(function (global) {
  'use strict';

  const core = global.AppCore;
  const CONFIG = {
    url: (core && core.SUPABASE_CONFIG.url) || 'https://ubgffcxvcpatshfgklqo.supabase.co',
    anonKey: (core && core.SUPABASE_CONFIG.anonKey) || 'sb_publishable_3V1cAp6Xx_bAydW_wuToOA_Gr9jWWcI',
    table: 'second_hand_devices'
  };

  let localClient = null;
  let channel = null;

  function parseNum(value) {
    if (core && core.parseNum) return core.parseNum(value);
    if (value === null || value === undefined || value === '' || value === '-') return 0;
    const match = String(value).replace(/,/g, '').match(/-?(?:\d+(?:\.\d+)?|\.\d+)/);
    const parsed = match ? Number.parseFloat(match[0]) : NaN;
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function clampBattery(value) {
    return Math.min(100, Math.max(0, Math.round(parseNum(value))));
  }

  function nonNegative(value) {
    return Math.max(0, parseNum(value));
  }

  function computeAge(acquiredDate) {
    if (!acquiredDate || acquiredDate === '-') return '';
    const date = new Date(acquiredDate);
    if (Number.isNaN(date.getTime())) return '';
    return Math.max(0, Math.floor((Date.now() - date.getTime()) / 86400000));
  }

  function fromRow(row) {
    const acquiredDate = row.acquired_date || '-';
    return {
      id: row.id,
      branch: row.branch || 'Main Branch',
      brand: row.brand || 'iPhone',
      type: row.type || 'iPhone',
      acquiredDate,
      age: computeAge(acquiredDate),
      productName: row.product_name || 'Device',
      costPrice: nonNegative(row.cost_price),
      expectedSalesPrice: nonNegative(row.expected_sales_price),
      imei: row.imei || '-',
      color: row.color || '',
      batteryHealth: clampBattery(row.battery_health),
      otherInfo: row.other_info || '',
      status: row.status === 'sold' ? 'sold' : 'available',
      soldDate: row.sold_date || '',
      soldPrice: row.sold_price !== null && row.sold_price !== undefined ? nonNegative(row.sold_price) : null,
      soldDetails: row.sold_details || '',
      createdAt: row.created_at || ''
    };
  }

  function toRow(device) {
    return {
      branch: String(device.branch || 'Main Branch').trim() || 'Main Branch',
      brand: String(device.brand || 'iPhone').trim() || 'iPhone',
      type: String(device.type || 'iPhone').trim() || 'iPhone',
      acquired_date: String(device.acquiredDate || '').trim() || null,
      product_name: String(device.productName || '').trim(),
      cost_price: nonNegative(device.costPrice),
      expected_sales_price: nonNegative(device.expectedSalesPrice),
      imei: String(device.imei || '').trim() || null,
      color: String(device.color || '').trim() || null,
      battery_health: clampBattery(device.batteryHealth),
      other_info: String(device.otherInfo || '').trim() || null,
      status: device.status === 'sold' ? 'sold' : 'available'
    };
  }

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
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (Array.isArray(data) ? data : []).map(fromRow);
    }, { label: 'Loading second-hand devices', retries: 2, timeoutMs: 12000 });
  }

  async function addDevice(device) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase client is unavailable.');
    const payload = toRow(device);
    if (!payload.product_name) throw new Error('Product name is required.');
    return run(async () => {
      const { data, error } = await sb
        .from(CONFIG.table)
        .insert(payload)
        .select('*')
        .single();
      if (error) throw error;
      return fromRow(data);
    }, { label: 'Saving device', retries: 1, timeoutMs: 12000 });
  }

  async function markSold(id, sale) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase client is unavailable.');
    if (!id) throw new Error('Device id is required.');
    const payload = {
      status: 'sold',
      sold_date: String(sale.soldDate || '').trim() || null,
      sold_price: nonNegative(sale.soldPrice),
      sold_details: String(sale.soldDetails || '').trim() || null
    };
    return run(async () => {
      const { data, error } = await sb
        .from(CONFIG.table)
        .update(payload)
        .eq('id', id)
        .select('*')
        .single();
      if (error) throw error;
      return fromRow(data);
    }, { label: 'Marking device as sold', retries: 1, timeoutMs: 12000 });
  }

  async function markAvailable(id) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase client is unavailable.');
    if (!id) throw new Error('Device id is required.');
    return run(async () => {
      const { data, error } = await sb
        .from(CONFIG.table)
        .update({ status: 'available', sold_date: null, sold_price: null, sold_details: null })
        .eq('id', id)
        .select('*')
        .single();
      if (error) throw error;
      return fromRow(data);
    }, { label: 'Restoring device', retries: 1, timeoutMs: 12000 });
  }

  async function deleteDevice(id) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase client is unavailable.');
    if (!id) throw new Error('Device id is required.');
    return run(async () => {
      const { error } = await sb
        .from(CONFIG.table)
        .delete()
        .eq('id', id);
      if (error) throw error;
      return true;
    }, { label: 'Deleting device', retries: 1, timeoutMs: 12000 });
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
      .channel('second_hand_devices_changes')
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

  global.SecondHandCloud = {
    CONFIG,
    isConfigured,
    computeAge,
    fetchAll,
    addDevice,
    markSold,
    markAvailable,
    deleteDevice,
    subscribe,
    unsubscribe
  };
})(window);
