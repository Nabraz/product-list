/**
 * Pranish Store — Stock Verification Studio Cloud Sync (Supabase)
 * Explicit row-by-row operation model:
 * - Pulls stock list JSON from cloud on load (no realtime ping-pong).
 * - NO automatic background sync on clicks or typing.
 * - Add / Rename / Edit / Stock changes queue row-level ops locally until user clicks Save.
 * - Delete pushes immediately to cloud using a row-level delete against the latest cloud JSON.
 * - Every cloud write fetches the latest remote JSON first and applies ONLY the queued row ops,
 *   so untouched groups/items/stock from other devices are never overwritten.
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

  const OPS_STORAGE_KEY = 'pranish_stock_studio_pending_ops_v1';
  const CLIENT_ID = `studio_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  let localClient = null;
  let pendingOps = loadPendingOps();
  let isBusy = false;

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function loadPendingOps() {
    try {
      const raw = global.localStorage && global.localStorage.getItem(OPS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (_) {}
    return [];
  }

  function persistPendingOps() {
    try {
      if (global.localStorage) {
        if (pendingOps.length) {
          global.localStorage.setItem(OPS_STORAGE_KEY, JSON.stringify(pendingOps));
        } else {
          global.localStorage.removeItem(OPS_STORAGE_KEY);
        }
      }
    } catch (_) {}
  }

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

  function getPendingOps() {
    return pendingOps.slice();
  }

  function getPendingCount() {
    return pendingOps.length;
  }

  function hasPendingOps() {
    return pendingOps.length > 0;
  }

  function clearPendingOps() {
    pendingOps = [];
    persistPendingOps();
  }

  // Coalesce repeated edits to the exact same row/field so the queue stays minimal.
  function opKey(entry) {
    if (!entry || !entry.op) return '';
    switch (entry.op) {
      case 'setSetting':
        return `setSetting:${entry.key}`;
      case 'setDeptMeta':
        return `setDeptMeta:${entry.deptId}:${entry.field}`;
      case 'setDeptGroupIds':
        return `setDeptGroupIds:${entry.deptId}`;
      case 'upsertDept':
        return `upsertDept:${entry.dept && entry.dept.id}`;
      case 'renameDept':
        return `renameDept:${entry.deptId}`;
      case 'deleteDept':
        return `deleteDept:${entry.deptId}`;
      case 'upsertGroup':
        return `upsertGroup:${entry.group && entry.group.id}`;
      case 'renameGroup':
        return `renameGroup:${entry.gid}`;
      case 'setGroupEnabled':
        return `setGroupEnabled:${entry.gid}`;
      case 'deleteGroup':
        return `deleteGroup:${entry.gid}`;
      case 'upsertItem':
        return `upsertItem:${entry.gid}:${entry.item && entry.item.id}`;
      case 'updateItemField':
        return `updateItemField:${entry.gid}:${entry.itemId}:${entry.field}`;
      case 'deleteItem':
        return `deleteItem:${entry.gid}:${entry.itemId}`;
      case 'setDeptDisabledItem':
        return `setDeptDisabledItem:${entry.deptId}:${entry.itemId}`;
      case 'setStock':
        return `setStock:${entry.deptId}:${entry.itemId}`;
      case 'replaceDeptStock':
        return `replaceDeptStock:${entry.deptId}`;
      case 'replaceAll':
        return 'replaceAll';
      default:
        return '';
    }
  }

  function queueOp(entry) {
    if (!entry || !entry.op) return pendingOps.length;
    const stamped = Object.assign({}, clone(entry), { ts: Date.now() });

    if (stamped.op === 'replaceAll') {
      pendingOps = [stamped];
      persistPendingOps();
      return pendingOps.length;
    }

    const key = opKey(stamped);
    if (key) {
      pendingOps = pendingOps.filter(existing => opKey(existing) !== key);
    }
    pendingOps.push(stamped);
    persistPendingOps();
    return pendingOps.length;
  }

  function pruneOpsForDelete(deleteOp) {
    if (!deleteOp || !deleteOp.op) return;
    if (deleteOp.op === 'deleteItem') {
      const targetId = deleteOp.itemId;
      pendingOps = pendingOps.filter(e => {
        if ((e.op === 'upsertItem' && e.item && e.item.id === targetId)) return false;
        if (e.op === 'updateItemField' && e.itemId === targetId) return false;
        if (e.op === 'setStock' && e.itemId === targetId) return false;
        if (e.op === 'setDeptDisabledItem' && e.itemId === targetId) return false;
        return true;
      });
    } else if (deleteOp.op === 'deleteGroup') {
      const gid = deleteOp.gid;
      pendingOps = pendingOps.filter(e => {
        if (e.op === 'upsertGroup' && e.group && e.group.id === gid) return false;
        if (e.gid === gid) return false;
        return true;
      });
    } else if (deleteOp.op === 'deleteDept') {
      const did = deleteOp.deptId;
      pendingOps = pendingOps.filter(e => {
        if (e.op === 'upsertDept' && e.dept && e.dept.id === did) return false;
        if (e.deptId === did) return false;
        return true;
      });
    }
    persistPendingOps();
  }

  // Pure row-by-row state mutator.
  function applyOpToState(target, entry) {
    if (!target || !entry || !entry.op) return target;
    normalizeState(target);

    switch (entry.op) {
      case 'replaceAll':
        if (isValidState(entry.state)) {
          return normalizeState(clone(entry.state));
        }
        return target;

      case 'setSetting':
        target[entry.key] = entry.value;
        return target;

      case 'setDeptMeta': {
        const dept = target.departments.find(d => d.id === entry.deptId);
        if (dept) dept[entry.field] = entry.value;
        return target;
      }

      case 'setDeptGroupIds': {
        const dept = target.departments.find(d => d.id === entry.deptId);
        if (dept && Array.isArray(entry.groupIds)) {
          const validIds = new Set(target.groups.map(g => g.id));
          dept.groupIds = entry.groupIds.filter(id => validIds.has(id));
        }
        return target;
      }

      case 'upsertDept': {
        if (!entry.dept || !entry.dept.id) return target;
        const idx = target.departments.findIndex(d => d.id === entry.dept.id);
        if (idx >= 0) {
          target.departments[idx] = Object.assign({}, target.departments[idx], clone(entry.dept));
        } else {
          target.departments.push(clone(entry.dept));
        }
        return target;
      }

      case 'renameDept': {
        const dept = target.departments.find(d => d.id === entry.deptId);
        if (dept) {
          const oldName = dept.name;
          dept.name = entry.name;
          if (entry.syncBranch && dept.branch === oldName) {
            dept.branch = entry.name;
          }
        }
        return target;
      }

      case 'deleteDept':
        if (target.departments.length > 1) {
          target.departments = target.departments.filter(d => d.id !== entry.deptId);
        }
        delete target.deptStock[entry.deptId];
        delete target.deptDisabledItems[entry.deptId];
        return target;

      case 'upsertGroup': {
        if (!entry.group || !entry.group.id) return target;
        const idx = target.groups.findIndex(g => g.id === entry.group.id);
        if (idx >= 0) {
          const existing = target.groups[idx];
          target.groups[idx] = Object.assign({}, existing, clone(entry.group), {
            items: Array.isArray(existing.items) ? existing.items : (entry.group.items || [])
          });
        } else {
          target.groups.push(clone(entry.group));
        }
        if (entry.addToDeptId) {
          const dept = target.departments.find(d => d.id === entry.addToDeptId);
          if (dept && Array.isArray(dept.groupIds) && !dept.groupIds.includes(entry.group.id)) {
            dept.groupIds.push(entry.group.id);
          }
        }
        return target;
      }

      case 'renameGroup': {
        const grp = target.groups.find(g => g.id === entry.gid);
        if (grp) grp.title = entry.title;
        return target;
      }

      case 'setGroupEnabled': {
        const grp = target.groups.find(g => g.id === entry.gid);
        if (grp) grp.enabled = Boolean(entry.enabled);
        return target;
      }

      case 'deleteGroup':
        target.groups = target.groups.filter(g => g.id !== entry.gid);
        target.departments.forEach(d => {
          if (Array.isArray(d.groupIds)) {
            d.groupIds = d.groupIds.filter(id => id !== entry.gid);
          }
        });
        return target;

      case 'upsertItem': {
        const grp = target.groups.find(g => g.id === entry.gid);
        if (!grp || !entry.item || !entry.item.id) return target;
        if (!Array.isArray(grp.items)) grp.items = [];
        const idx = grp.items.findIndex(it => it.id === entry.item.id);
        if (idx >= 0) {
          grp.items[idx] = Object.assign({}, grp.items[idx], clone(entry.item));
        } else {
          grp.items.push(clone(entry.item));
        }
        return target;
      }

      case 'updateItemField': {
        const grp = target.groups.find(g => g.id === entry.gid);
        if (!grp || !Array.isArray(grp.items)) return target;
        const it = grp.items.find(x => x.id === entry.itemId);
        if (it) it[entry.field] = entry.value;
        return target;
      }

      case 'deleteItem': {
        const grp = target.groups.find(g => g.id === entry.gid);
        if (grp && Array.isArray(grp.items)) {
          grp.items = grp.items.filter(x => x.id !== entry.itemId);
        }
        Object.keys(target.deptStock).forEach(did => {
          if (target.deptStock[did] && target.deptStock[did][entry.itemId]) {
            delete target.deptStock[did][entry.itemId];
          }
        });
        Object.keys(target.deptDisabledItems).forEach(did => {
          if (target.deptDisabledItems[did] && target.deptDisabledItems[did][entry.itemId]) {
            delete target.deptDisabledItems[did][entry.itemId];
            if (Object.keys(target.deptDisabledItems[did]).length === 0) {
              delete target.deptDisabledItems[did];
            }
          }
        });
        return target;
      }

      case 'setDeptDisabledItem': {
        if (!entry.deptId || !entry.itemId) return target;
        if (!target.deptDisabledItems[entry.deptId]) target.deptDisabledItems[entry.deptId] = {};
        if (entry.disabled) {
          target.deptDisabledItems[entry.deptId][entry.itemId] = true;
        } else {
          delete target.deptDisabledItems[entry.deptId][entry.itemId];
          if (Object.keys(target.deptDisabledItems[entry.deptId]).length === 0) {
            delete target.deptDisabledItems[entry.deptId];
          }
        }
        return target;
      }

      case 'setStock': {
        if (!entry.deptId || !entry.itemId) return target;
        if (!entry.rec || (entry.rec.op === '' && entry.rec.inQty === '' && entry.rec.outQty === '')) {
          if (target.deptStock[entry.deptId]) {
            delete target.deptStock[entry.deptId][entry.itemId];
            if (Object.keys(target.deptStock[entry.deptId]).length === 0) {
              delete target.deptStock[entry.deptId];
            }
          }
        } else {
          if (!target.deptStock[entry.deptId]) target.deptStock[entry.deptId] = {};
          target.deptStock[entry.deptId][entry.itemId] = clone(entry.rec);
        }
        return target;
      }

      case 'replaceDeptStock': {
        if (!entry.deptId) return target;
        if (entry.stockMap && Object.keys(entry.stockMap).length) {
          target.deptStock[entry.deptId] = clone(entry.stockMap);
        } else {
          delete target.deptStock[entry.deptId];
        }
        return target;
      }

      default:
        return target;
    }
  }

  function applyOpsToState(baseState, ops) {
    let next = normalizeState(clone(baseState));
    (ops || []).forEach(entry => {
      next = applyOpToState(next, entry);
    });
    return next;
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
      state: normalizeState(clone(state)),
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

  // Pull latest cloud JSON, apply ONLY the provided row-level ops, and push back.
  async function pushOpsToCloud(ops, fallbackState) {
    if (!isConfigured()) {
      throw new Error('Cloud is not configured.');
    }
    if (!Array.isArray(ops) || !ops.length) {
      return null;
    }
    const remote = await loadRemote();
    const base = (remote && remote.state) ? remote.state : fallbackState;
    if (!base) throw new Error('No base state available for cloud update.');
    const merged = applyOpsToState(base, ops);
    await saveRemoteNow(merged);
    return merged;
  }

  // Explicit Save button handler: commits all queued row-level ops onto the latest cloud JSON.
  async function commitPendingOps(fallbackState) {
    if (isBusy) return { ok: false, reason: 'busy' };
    if (!pendingOps.length) return { ok: true, count: 0, state: null };
    if (!isConfigured()) return { ok: false, reason: 'offline', error: new Error('Cloud is not configured.') };

    const opsSnapshot = pendingOps.slice();
    isBusy = true;
    try {
      const merged = await pushOpsToCloud(opsSnapshot, fallbackState);
      // Remove only the ops that were committed; keep any new op queued mid-flight.
      pendingOps = pendingOps.filter(item => !opsSnapshot.includes(item));
      persistPendingOps();
      return { ok: true, count: opsSnapshot.length, state: merged };
    } catch (error) {
      console.error('Failed to commit stock studio changes to cloud:', error);
      return { ok: false, reason: 'error', error };
    } finally {
      isBusy = false;
    }
  }

  // Instant Delete handler: removes matching queued edits and pushes ONLY the delete op immediately.
  async function pushInstantDelete(deleteOp, fallbackState) {
    pruneOpsForDelete(deleteOp);
    if (!isConfigured()) {
      queueOp(deleteOp);
      return { ok: false, queued: true, reason: 'offline' };
    }
    try {
      const merged = await pushOpsToCloud([deleteOp], fallbackState);
      return { ok: true, state: merged };
    } catch (error) {
      console.error('Instant delete cloud push failed; queued for manual Save:', error);
      queueOp(deleteOp);
      return { ok: false, queued: true, error };
    }
  }

  global.StockStudioCloud = {
    CONFIG,
    isConfigured,
    isValidState,
    normalizeState,
    getPendingOps,
    getPendingCount,
    hasPendingOps,
    clearPendingOps,
    queueOp,
    applyOpToState,
    applyOpsToState,
    loadDefaults,
    loadRemote,
    saveRemoteNow,
    pushOpsToCloud,
    commitPendingOps,
    pushInstantDelete
  };
})(window);
