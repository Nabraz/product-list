(function (global) {
  'use strict';

  const CONFIG = {
    url: 'https://ubgffcxvcpatshfgklqo.supabase.co',
    anonKey: 'sb_publishable_3V1cAp6Xx_bAydW_wuToOA_Gr9jWWcI',
    table: 'second_hand_devices'
  };

  let client = null;
  let channel = null;

  function parseNum(value) {
    if (value === null || value === undefined || value === '' || value === '-') return 0;
    const match = String(value).replace(/,/g, '').match(/-?(?:\d+(?:\.\d+)?|\.\d+)/);
    const parsed = match ? Number.parseFloat(match[0]) : NaN;
    return Number.isFinite(parsed) ? parsed : 0;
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
      costPrice: parseNum(row.cost_price),
      expectedSalesPrice: parseNum(row.expected_sales_price),
      imei: row.imei || '-',
      color: row.color || '',
      batteryHealth: parseNum(row.battery_health),
      otherInfo: row.other_info || '',
      status: row.status === 'sold' ? 'sold' : 'available',
      soldDate: row.sold_date || '',
      soldPrice: row.sold_price !== null && row.sold_price !== undefined ? parseNum(row.sold_price) : null,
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
      cost_price: parseNum(device.costPrice),
      expected_sales_price: parseNum(device.expectedSalesPrice),
      imei: String(device.imei || '').trim() || null,
      color: String(device.color || '').trim() || null,
      battery_health: parseNum(device.batteryHealth),
      other_info: String(device.otherInfo || '').trim() || null,
      status: device.status === 'sold' ? 'sold' : 'available'
    };
  }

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
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (Array.isArray(data) ? data : []).map(fromRow);
  }

  async function addDevice(device) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase client is unavailable.');
    const payload = toRow(device);
    if (!payload.product_name) throw new Error('Product name is required.');
    const { data, error } = await sb
      .from(CONFIG.table)
      .insert(payload)
      .select('*')
      .single();
    if (error) throw error;
    return fromRow(data);
  }

  async function markSold(id, sale) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase client is unavailable.');
    const payload = {
      status: 'sold',
      sold_date: String(sale.soldDate || '').trim() || null,
      sold_price: parseNum(sale.soldPrice),
      sold_details: String(sale.soldDetails || '').trim() || null
    };
    const { data, error } = await sb
      .from(CONFIG.table)
      .update(payload)
      .eq('id', id)
      .select('*')
      .single();
    if (error) throw error;
    return fromRow(data);
  }

  async function markAvailable(id) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase client is unavailable.');
    const { data, error } = await sb
      .from(CONFIG.table)
      .update({ status: 'available', sold_date: null, sold_price: null, sold_details: null })
      .eq('id', id)
      .select('*')
      .single();
    if (error) throw error;
    return fromRow(data);
  }

  async function deleteDevice(id) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase client is unavailable.');
    const { error } = await sb
      .from(CONFIG.table)
      .delete()
      .eq('id', id);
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

  global.SecondHandCloud = {
    CONFIG,
    isConfigured,
    computeAge,
    fetchAll,
    addDevice,
    markSold,
    markAvailable,
    deleteDevice,
    subscribe
  };
})(window);
