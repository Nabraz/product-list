/** Active physical-stock analytics. Pure functions; no browser APIs or DOM access. */
export const ACTIVE_WAREHOUSES = [
  { key: 'CITY CENTER WAREHOUSE', label: 'City Center', short: 'City Center', property: 'CityCenter' },
  { key: 'Jawalakhel A', label: 'Apple Store JWL', short: 'Apple Store JWL', property: 'JwlA' },
  { key: 'Jawalakhel B', label: 'LMC', short: 'LMC', property: 'JwlB' },
  { key: 'NEW ROAD WAREHOUSE', label: 'New Road Warehouse', short: 'New Road', property: 'NewRoad' }
];

export const HIGH_VALUE_VAT_MULTIPLIER = 1.13;
export const ACCESSORY_VAT_MULTIPLIER = 1.0;

const HIGH_VALUE_CODE_PREFIXES = ['111.', '106.', '13.', '18.', '110.'];
const HIGH_VALUE_GROUPS = new Set([
  'android', 'andorid', 'iphone', 'ipad', 'macbook', 'laptop', 'laptops',
  'tab', 'tablet', 'tablets', 'mac', 'smartphones', 'smartphone', 'mobiles', 'mobile'
]);
const ACCESSORY_TERM_RE = /\b(accessor(?:y|ies)?|case|cover|cable|charger|adapter|adaptor|glass|guard|protector|sleeve|bag|pouch|strap|band|skin|film|holder|stand|mount|hub|dock|mouse|keyboard|pencil|earbud|airpod|headphone|speaker|power\s*bank|cleaner|kit)\b/i;

const FIELDS = ['ITEM CODE','BATCH','BATCHID','ITEM NAME','UNIT','SUPPLIER','CATEGORY','MAIN GROUP','SUB GROUP_A','SUB GROUP_B','SUB GROUP_C'];
const VALID_UNITS = new Set(['Pcs','PCS','Pcs.','Each']);
const SEVERITY_ORDER = { HIGH: 0, MEDIUM: 1, LOW: 2 };
const PRICE_TIERS = [
  { key: 'lt_1k', label: '< Rs. 1k', min: -Infinity, max: 1000 },
  { key: '1k_5k', label: '1k – 5k', min: 1000, max: 5000 },
  { key: '5k_25k', label: '5k – 25k', min: 5000, max: 25000 },
  { key: '25k_75k', label: '25k – 75k', min: 25000, max: 75000 },
  { key: '75k_150k', label: '75k – 1.5L', min: 75000, max: 150000 },
  { key: 'gte_150k', label: '1.5L+', min: 150000, max: Infinity }
];

const emptyWh = () => ({ CityCenter: 0, JwlA: 0, JwlB: 0, NewRoad: 0 });
const text = value => value == null ? '' : String(value).trim();
const numeric = value => {
  if (value == null || value === '' || value === '-') return 0;
  const match = String(value).replace(/,/g, '').match(/-?(?:\d+(?:\.\d+)?|\.\d+)/);
  const parsed = match ? Number.parseFloat(match[0]) : NaN;
  return Number.isFinite(parsed) ? parsed : 0;
};
const percent = (part, total) => total ? part / total * 100 : 0;
const cap = (list, limit = 25) => Object.assign(list.slice(0, limit), { truncated: list.length > limit, remainingCount: Math.max(0, list.length - limit) });

/** Returns true for high-value device categories (Android, iPhone, MacBook, Tab/iPad, Laptop). */
export function isHighValueItem(row = {}) {
  if (!row || typeof row !== 'object') return false;
  const code = text(row['ITEM CODE'] || row.itemCode);
  if (code && HIGH_VALUE_CODE_PREFIXES.some(prefix => code.startsWith(prefix))) return true;
  const mg = text(row['MAIN GROUP'] || row.mainGroup).toLowerCase();
  const cat = text(row.CATEGORY || row.category).toLowerCase();
  if (mg && !ACCESSORY_TERM_RE.test(mg) && HIGH_VALUE_GROUPS.has(mg)) return true;
  if (cat && !ACCESSORY_TERM_RE.test(cat) && HIGH_VALUE_GROUPS.has(cat)) return true;
  const combined = `${mg} ${cat}`.trim();
  if (combined && !ACCESSORY_TERM_RE.test(combined)) {
    if (/\b(android|andorid|iphone|ipad|macbook|laptops?|tablets?|tabs?)\b/i.test(combined)) return true;
  }
  return false;
}

/** Returns 1.13 for high-value devices, 1.0 for accessories and other items. */
export function getVatMultiplier(row = {}) {
  return isHighValueItem(row) ? HIGH_VALUE_VAT_MULTIPLIER : ACCESSORY_VAT_MULTIPLIER;
}

function batchPrefix(batch) {
  const value = text(batch).toUpperCase();
  return value.startsWith('PERI') ? 'PERI' : value.startsWith('OP') ? 'OP' : value.startsWith('PI') ? 'PI' : 'OTHER';
}
function keyedAggregate(rows, keyOf) {
  const map = new Map();
  rows.forEach(row => {
    const key = keyOf(row);
    if (!key) return;
    if (!map.has(key)) map.set(key, { name: key, skuSet: new Set(), totalQty: 0, totalValue: 0, rawValue: 0 });
    const item = map.get(key);
    item.skuSet.add(row.itemCode);
    item.totalQty += row.activeQty;
    item.totalValue += row.activeValue;
    item.rawValue += row.rawValue;
  });
  return map;
}
function sortedAggregate(map, nameKey, grandValue) {
  return [...map.values()].map(item => ({
    [nameKey]: item.name, skuCount: item.skuSet.size, totalQty: item.totalQty,
    totalValue: item.totalValue, rawValue: item.rawValue, percentValue: percent(item.totalValue, grandValue)
  })).sort((a,b) => b.totalValue-a.totalValue || b.totalQty-a.totalQty);
}

/** Cleans one batch record and derives active warehouse stock with VAT-adjusted valuation. */
export function cleanRow(row = {}) {
  const fields = Object.fromEntries(FIELDS.map(key => [key, text(row[key])]));
  const wh = {
    CityCenter: numeric(row['CITY CENTER WAREHOUSE']), JwlA: numeric(row['Jawalakhel A']),
    JwlB: numeric(row['Jawalakhel B']), NewRoad: numeric(row['NEW ROAD WAREHOUSE'])
  };
  const baseRate = numeric(row.RATE);
  const highValue = isHighValueItem(row);
  const vatMultiplier = highValue ? HIGH_VALUE_VAT_MULTIPLIER : ACCESSORY_VAT_MULTIPLIER;
  const effectiveRate = baseRate * vatMultiplier;
  const activeQty = wh.CityCenter + wh.JwlA + wh.JwlB + wh.NewRoad;
  const rawValue = activeQty * baseRate;
  const activeValue = activeQty * effectiveRate;
  return {
    itemCode: fields['ITEM CODE'], batch: fields.BATCH || fields.BATCHID, itemName: fields['ITEM NAME'],
    unit: 'Pcs', supplier: fields.SUPPLIER, category: fields.CATEGORY, mainGroup: fields['MAIN GROUP'],
    subA: fields['SUB GROUP_A'], subB: fields['SUB GROUP_B'], subC: fields['SUB GROUP_C'],
    rate: effectiveRate, baseRate, isHighValue: highValue, vatMultiplier,
    totalQty: numeric(row['TOTAL STOCK QTY']), totalValue: numeric(row['TOTAL STOCK VALUE']),
    wh, activeQty, rawValue, activeValue, batchPrefix: batchPrefix(fields.BATCH || fields.BATCHID),
    _unitRaw: fields.UNIT
  };
}

/** Normalizes raw records and groups batches by ITEM CODE. Optional warehouseKey restricts active stock. */
export function buildNormalizedInventory(raw = [], options = {}) {
  const filterProp = options.warehouseKey
    ? ACTIVE_WAREHOUSES.find(w => w.key === options.warehouseKey || w.property === options.warehouseKey)?.property || null
    : null;
  const rows = (Array.isArray(raw) ? raw : []).map(row => {
    const cleaned = cleanRow(row || {});
    if (filterProp) {
      const scopedQty = cleaned.wh[filterProp] || 0;
      const scopedWh = emptyWh();
      scopedWh[filterProp] = scopedQty;
      cleaned.wh = scopedWh;
      cleaned.activeQty = scopedQty;
      cleaned.rawValue = scopedQty * cleaned.baseRate;
      cleaned.activeValue = scopedQty * cleaned.rate;
    }
    return cleaned;
  });

  const items = new Map();
  rows.forEach(row => {
    if (!items.has(row.itemCode)) items.set(row.itemCode, {
      itemCode: row.itemCode, itemName: row.itemName, category: row.category, mainGroup: row.mainGroup,
      subGroups: { a: row.subA, b: row.subB, c: row.subC }, supplier: row.supplier,
      supplierSet: new Set(), unit: 'Pcs', batchCount: 0, batches: [], totalQty: 0, activeQty: 0,
      totalValue: 0, rawValue: 0, activeValue: 0, weightedAvgRate: 0, isHighValue: row.isHighValue,
      vatMultiplier: row.vatMultiplier, whTotals: emptyWh(), hasNegativeStock: false,
      hasZeroRate: false, batchPrefixes: new Set(), positiveRates: []
    });
    const item = items.get(row.itemCode);
    ['itemName','category','mainGroup'].forEach(key => { if (!item[key] && row[key]) item[key] = row[key]; });
    ['a','b','c'].forEach((key, index) => { const val = [row.subA,row.subB,row.subC][index]; if (!item.subGroups[key] && val) item.subGroups[key] = val; });
    if (!item.supplier && row.supplier) item.supplier = row.supplier;
    if (row.supplier) item.supplierSet.add(row.supplier);
    item.isHighValue ||= row.isHighValue;
    item.vatMultiplier = item.isHighValue ? HIGH_VALUE_VAT_MULTIPLIER : ACCESSORY_VAT_MULTIPLIER;
    item.batchCount++; item.batches.push(row); item.totalQty += row.totalQty; item.activeQty += row.activeQty;
    item.totalValue += row.totalValue; item.rawValue += row.rawValue; item.activeValue += row.activeValue;
    Object.keys(item.whTotals).forEach(key => { item.whTotals[key] += row.wh[key]; });
    item.hasNegativeStock ||= row.totalQty < 0; item.batchPrefixes.add(row.batchPrefix);
    if (row.rate > 0) item.positiveRates.push(row.rate);
  });
  items.forEach(item => {
    item.weightedAvgRate = item.activeQty > 0 ? item.activeValue / item.activeQty :
      (item.positiveRates.length ? item.positiveRates.reduce((a,b)=>a+b,0)/item.positiveRates.length : 0);
    item.hasZeroRate = item.weightedAvgRate === 0 && item.totalQty !== 0;
    delete item.positiveRates;
  });
  return { items, rows };
}

/** Computes analytics for active warehouses (optionally scoped by options.warehouseKey). */
export function computeInventoryAnalytics(raw = [], options = {}) {
  const source = Array.isArray(raw) ? raw : [];
  const { items, rows } = buildNormalizedInventory(source, options);
  const itemList = [...items.values()];
  const totalQty = rows.reduce((sum,row)=>sum+row.activeQty,0);
  const totalRawValue = rows.reduce((sum,row)=>sum+row.rawValue,0);
  const totalValue = rows.reduce((sum,row)=>sum+row.activeValue,0);

  // High-value (x1.13) vs Accessories (x1.00) VAT breakdown
  const highValueRows = rows.filter(r => r.isHighValue);
  const accRows = rows.filter(r => !r.isHighValue);
  const hvRaw = highValueRows.reduce((s, r) => s + r.rawValue, 0);
  const hvAdj = highValueRows.reduce((s, r) => s + r.activeValue, 0);
  const hvQty = highValueRows.reduce((s, r) => s + r.activeQty, 0);
  const accRaw = accRows.reduce((s, r) => s + r.rawValue, 0);
  const accAdj = accRows.reduce((s, r) => s + r.activeValue, 0);
  const accQty = accRows.reduce((s, r) => s + r.activeQty, 0);
  const vatBreakdown = {
    highValue: {
      multiplier: HIGH_VALUE_VAT_MULTIPLIER,
      skuCount: itemList.filter(i => i.isHighValue).length,
      qty: hvQty, rawValue: hvRaw, adjustedValue: hvAdj, vatAdded: hvAdj - hvRaw,
      percentValue: percent(hvAdj, totalValue), percentQty: percent(hvQty, totalQty)
    },
    accessories: {
      multiplier: ACCESSORY_VAT_MULTIPLIER,
      skuCount: itemList.filter(i => !i.isHighValue).length,
      qty: accQty, rawValue: accRaw, adjustedValue: accAdj,
      percentValue: percent(accAdj, totalValue), percentQty: percent(accQty, totalQty)
    },
    totalRawValue,
    totalAdjustedValue: totalValue,
    totalVatAdded: totalValue - totalRawValue
  };

  const globalStats = {
    totalSKUs: items.size,
    totalBatches: source.length,
    totalQty,
    totalRawValue,
    totalValue,
    totalVatAdded: totalValue - totalRawValue,
    weightedAvgRate: totalQty ? totalValue / totalQty : 0,
    activeWarehouseCount: options.warehouseKey ? 1 : 4,
    activeWarehouseLabels: ACTIVE_WAREHOUSES.map(w => w.label),
    warehouseFilter: options.warehouseKey || 'ALL'
  };

  // Unfiltered warehouse comparison stays visible even when inspecting a branch
  const allNorm = options.warehouseKey ? buildNormalizedInventory(source) : { items, rows };
  const warehouseBreakdown = ACTIVE_WAREHOUSES.map(w => {
    const qty = allNorm.rows.reduce((s,r)=>s+r.wh[w.property],0);
    const value = allNorm.rows.reduce((s,r)=>s+r.wh[w.property]*r.rate,0);
    const rawVal = allNorm.rows.reduce((s,r)=>s+r.wh[w.property]*r.baseRate,0);
    const hvQ = allNorm.rows.reduce((s,r)=>s+(r.isHighValue?r.wh[w.property]:0),0);
    const hvV = allNorm.rows.reduce((s,r)=>s+(r.isHighValue?r.wh[w.property]*r.rate:0),0);
    const accQ = qty - hvQ;
    const accV = value - hvV;
    const allTotalQty = allNorm.rows.reduce((s,r)=>s+r.activeQty,0);
    const allTotalVal = allNorm.rows.reduce((s,r)=>s+r.activeValue,0);
    return {
      warehouseKey: w.key, property: w.property, label: w.label, short: w.short,
      totalQty: qty, totalValue: value, rawValue: rawVal,
      highValueQty: hvQ, highValueValue: hvV, accessoryQty: accQ, accessoryValue: accV,
      skuCount: [...allNorm.items.values()].filter(i=>i.whTotals[w.property]!==0).length,
      negativeCount: allNorm.rows.filter(r=>r.wh[w.property]<0).length,
      avgUnitRate: qty ? value / qty : 0,
      percentQty: percent(qty, allTotalQty), percentValue: percent(value, allTotalVal)
    };
  });

  let itemsInMultipleWarehouses=0, itemsInSingleWarehouse=0, itemsInZeroWarehouses=0;
  [...allNorm.items.values()].forEach(item=>{
    const count=ACTIVE_WAREHOUSES.filter(w=>item.whTotals[w.property]!==0).length;
    if(count>1)itemsInMultipleWarehouses++;else if(count===1)itemsInSingleWarehouse++;else itemsInZeroWarehouses++;
  });
  warehouseBreakdown.itemsInMultipleWarehouses=itemsInMultipleWarehouses;
  warehouseBreakdown.itemsInSingleWarehouse=itemsInSingleWarehouse;
  warehouseBreakdown.itemsInZeroWarehouses=itemsInZeroWarehouses;
  const maxWhQty = Math.max(0,...warehouseBreakdown.map(w=>w.totalQty));
  const totalAllWhQty = warehouseBreakdown.reduce((s,w)=>s+w.totalQty,0);
  warehouseBreakdown.concentrationIndex=percent(maxWhQty,totalAllWhQty);

  const categoryMap=keyedAggregate(rows,r=>r.category), groupMap=keyedAggregate(rows,r=>r.mainGroup);
  const categoryBreakdown=sortedAggregate(categoryMap,'category',totalValue), mainGroupBreakdown=sortedAggregate(groupMap,'mainGroup',totalValue);

  const supplierMap=new Map();
  rows.forEach(row=>{
    if(!row.supplier)return;
    if(!supplierMap.has(row.supplier))supplierMap.set(row.supplier,{supplier:row.supplier,skuSet:new Set(),totalQty:0,totalValue:0});
    const x=supplierMap.get(row.supplier);x.skuSet.add(row.itemCode);x.totalQty+=row.activeQty;x.totalValue+=row.activeValue;
  });
  const allSuppliers=[...supplierMap.values()].map(x=>({
    supplier:x.supplier,skuCount:x.skuSet.size,totalQty:x.totalQty,totalValue:x.totalValue,
    percentValue:percent(x.totalValue,totalValue),
    avgRatePerUnit:x.totalQty?x.totalValue/x.totalQty:0
  })).sort((a,b)=>b.totalValue-a.totalValue||b.totalQty-a.totalQty);
  const crossSupplierItems=itemList.filter(item=>item.supplierSet.size>1).map(item=>{
    const rates=new Map();item.batches.forEach(row=>{if(row.supplier&&row.rate>0){if(!rates.has(row.supplier))rates.set(row.supplier,[]);rates.get(row.supplier).push(row.rate);}});
    const averages=[...rates.values()].map(list=>list.reduce((a,b)=>a+b,0)/list.length);
    const min=averages.length?Math.min(...averages):0,max=averages.length?Math.max(...averages):0;
    return {itemCode:item.itemCode,itemName:item.itemName,suppliers:[...item.supplierSet].sort(),rateSpreadPercent:max?percent(max-min,max):0};
  }).sort((a,b)=>b.rateSpreadPercent-a.rateSpreadPercent);
  const supplierBreakdown=cap(allSuppliers);
  supplierBreakdown.supplierCount=allSuppliers.length;
  supplierBreakdown.top5ConcentrationPercent=percent(allSuppliers.slice(0,5).reduce((s,x)=>s+x.totalValue,0),totalValue);
  supplierBreakdown.crossSupplierItems=cap(crossSupplierItems);

  const brandMap=new Map();
  itemList.forEach(item=>{
    const match=item.itemName.match(/\b[A-Z][A-Z0-9&+-]{2,}\b/);
    if(!match)return;
    const brand=match[0];
    if(!brandMap.has(brand))brandMap.set(brand,{brand,skus:new Set(),totalQty:0,totalValue:0});
    const x=brandMap.get(brand);x.skus.add(item.itemCode);x.totalQty+=item.activeQty;x.totalValue+=item.activeValue;
  });
  const allBrands=[...brandMap.values()].map(x=>({
    brand:x.brand,skuCount:x.skus.size,totalQty:x.totalQty,totalValue:x.totalValue,percentValue:percent(x.totalValue,totalValue)
  })).sort((a,b)=>b.totalValue-a.totalValue||b.totalQty-a.totalQty);
  const brandBreakdown=cap(allBrands,20);

  const summaries=itemList.map(item=>({
    itemCode:item.itemCode,itemName:item.itemName,totalQty:item.activeQty,
    totalValue:item.activeValue,rawValue:item.rawValue,weightedAvgRate:item.weightedAvgRate,
    isHighValue:item.isHighValue,vatMultiplier:item.vatMultiplier
  }));
  const topByValSorted=[...summaries].sort((a,b)=>b.totalValue-a.totalValue||b.totalQty-a.totalQty);
  let cumVal=0;
  const topItemsPareto=topByValSorted.slice(0,20).map(item=>{
    cumVal+=Math.max(0,item.totalValue);
    return {...item,cumulativeValue:cumVal,cumulativePercent:totalValue>0?Math.min(100,cumVal/totalValue*100):0};
  });
  const topItems={
    topByValue:cap(topByValSorted,20),
    topByQuantity:cap([...summaries].sort((a,b)=>b.totalQty-a.totalQty||b.totalValue-a.totalValue),20)
  };

  // Price tier distribution (using VAT-adjusted effective rate)
  const priceTierBreakdown = PRICE_TIERS.map(tier => ({
    key: tier.key, label: tier.label, skuCount: 0, totalQty: 0, totalValue: 0
  }));
  itemList.forEach(item => {
    const r = item.weightedAvgRate;
    const idx = PRICE_TIERS.findIndex(t => r >= t.min && r < t.max);
    const bucket = priceTierBreakdown[idx >= 0 ? idx : 0];
    bucket.skuCount += 1;
    bucket.totalQty += item.activeQty;
    bucket.totalValue += item.activeValue;
  });

  const negativeItems=itemList.filter(i=>i.activeQty<0||i.totalQty<0), duplicateNames=new Map(), duplicateCodes=new Map();
  itemList.forEach(item=>{
    if(item.itemName)duplicateNames.set(item.itemName,[...(duplicateNames.get(item.itemName)||[]),item.itemCode]);
    duplicateCodes.set(item.itemCode,[...new Set([...(duplicateCodes.get(item.itemCode)||[]),...item.batches.map(r=>r.itemName).filter(Boolean)])]);
  });
  const priceAnomalies=itemList.map(item=>{
    if(!item.weightedAvgRate)return null;
    const outliers=item.batches.filter(r=>Math.abs(r.rate-item.weightedAvgRate)/Math.abs(item.weightedAvgRate)>.2)
      .map(r=>({batch:r.batch,rate:r.rate,deviationPercent:percent(Math.abs(r.rate-item.weightedAvgRate),Math.abs(item.weightedAvgRate))}));
    return outliers.length?{itemCode:item.itemCode,itemName:item.itemName,weightedAvgRate:item.weightedAvgRate,outliers}:null;
  }).filter(Boolean);
  const stockHealth={
    negativeStock:cap(negativeItems.map(i=>({itemCode:i.itemCode,itemName:i.itemName,totalQty:i.totalQty,totalValue:i.totalValue})).sort((a,b)=>a.totalQty-b.totalQty)),
    negativeStockValue:negativeItems.reduce((s,i)=>s+i.totalValue,0),
    zeroRateWithStock:cap(itemList.filter(i=>i.hasZeroRate).map(i=>({itemCode:i.itemCode,itemName:i.itemName,totalQty:i.totalQty}))),
    duplicateNames:cap([...duplicateNames].filter(([,codes])=>new Set(codes).size>1).map(([itemName,itemCodes])=>({itemName,itemCodes:[...new Set(itemCodes)]}))),
    duplicateCodes:cap([...duplicateCodes].filter(([,names])=>new Set(names).size>1).map(([itemCode,itemNames])=>({itemCode,itemNames:[...new Set(itemNames)]}))),
    priceAnomalies:cap(priceAnomalies),missingSupplier:cap(rows.filter(r=>!r.supplier).map(r=>({itemCode:r.itemCode,batch:r.batch}))),
    missingCategory:cap(rows.filter(r=>!r.category).map(r=>({itemCode:r.itemCode,batch:r.batch}))),
    orphanSKUs:cap(itemList.filter(i=>!i.itemName).map(i=>({itemCode:i.itemCode,itemName:i.itemName,totalQty:i.activeQty,totalValue:i.activeValue})))
  };
  const vintage={OP:{qty:0,value:0},PI:{qty:0,value:0},PERI:{qty:0,value:0},OTHER:{qty:0,value:0}};
  rows.forEach(r=>{vintage[r.batchPrefix].qty+=r.activeQty;vintage[r.batchPrefix].value+=r.activeValue;});
  Object.values(vintage).forEach(x=>{x.percentQty=percent(x.qty,totalQty);x.percentValue=percent(x.value,totalValue);});
  const batchCountHistogram={'1':0,'2-5':0,'6-10':0,'11-20':0,'21+':0};
  itemList.forEach(i=>{const n=i.batchCount;batchCountHistogram[n===1?'1':n<=5?'2-5':n<=10?'6-10':n<=20?'11-20':'21+']++;});
  const batchVintage={...vintage,mixedVintageSKUs:itemList.filter(i=>i.batchPrefixes.has('OP')&&i.batchPrefixes.has('PI')).length,avgBatchesPerItem:items.size?rows.length/items.size:0,batchCountHistogram};

  const alerts=[];
  itemList.forEach(item=>{
    const base={itemCode:item.itemCode,itemName:item.itemName,qty:item.activeQty,value:item.activeValue};
    if(item.totalQty<0)alerts.push({severity:'HIGH',type:'NEGATIVE',...base,message:`Total stock quantity is ${formatNumber(item.totalQty,0)}.`});
    if(item.weightedAvgRate===0&&item.totalQty>0)alerts.push({severity:'HIGH',type:'PRICE_GAP',...base,message:'Stock exists but the weighted average rate is zero.'});
    if(item.activeQty===0)alerts.push({severity:'MEDIUM',type:'OUT_OF_STOCK',...base,message:'No active-warehouse stock is available.'});
    const positive=ACTIVE_WAREHOUSES.filter(w=>item.whTotals[w.property]>0);
    if(item.activeQty>0&&positive.length===1)alerts.push({severity:'MEDIUM',type:'CONCENTRATION',...base,message:`All positive stock is concentrated in ${positive[0].label}.`});
    if(item.activeQty>0&&item.activeQty<5)alerts.push({severity:'MEDIUM',type:'LOW_STOCK',...base,message:'Active stock is below 5 units.'});
    if(item.batchCount&&[...item.batchPrefixes].every(prefix=>prefix==='OP'))alerts.push({severity:'LOW',type:'STALE',...base,message:'All batches have the OP prefix.'});
    if(item.batchCount===1)alerts.push({severity:'LOW',type:'SINGLE_BATCH',...base,message:'Item is represented by a single batch.'});
  });
  alerts.sort((a,b)=>SEVERITY_ORDER[a.severity]-SEVERITY_ORDER[b.severity]||a.type.localeCompare(b.type)||a.itemCode.localeCompare(b.itemCode));

  const alertSeveritySummary = {
    total: alerts.length,
    HIGH: alerts.filter(a => a.severity === 'HIGH').length,
    MEDIUM: alerts.filter(a => a.severity === 'MEDIUM').length,
    LOW: alerts.filter(a => a.severity === 'LOW').length,
    byType: alerts.reduce((acc, a) => { acc[a.type] = (acc[a.type] || 0) + 1; return acc; }, {})
  };

  const checks=[];
  const check=(name,bad)=>checks.push({name,status:bad.length?'WARN':'PASS',count:bad.length,samples:cap(bad.slice(0,5))});
  check('Blank ITEM CODE',source.map((r,i)=>({r,i})).filter(x=>!text(x.r?.['ITEM CODE'])).map(x=>({row:x.i+1})));
  check('Blank ITEM NAME',source.map((r,i)=>({r,i})).filter(x=>!text(x.r?.['ITEM NAME'])).map(x=>({row:x.i+1})));
  check('Blank RATE',source.map((r,i)=>({r,i})).filter(x=>x.r?.RATE==null||text(x.r.RATE)==='').map(x=>({row:x.i+1})));
  check('Blank TOTAL STOCK QTY',source.map((r,i)=>({r,i})).filter(x=>x.r?.['TOTAL STOCK QTY']==null||text(x.r['TOTAL STOCK QTY'])==='').map(x=>({row:x.i+1})));
  check('QTY=0 but VALUE≠0',source.map((r,i)=>({r,i})).filter(x=>numeric(x.r?.['TOTAL STOCK QTY'])===0&&numeric(x.r?.['TOTAL STOCK VALUE'])!==0).map(x=>({row:x.i+1,itemCode:text(x.r?.['ITEM CODE'])})));
  check('QTY≠0 but VALUE=0',source.map((r,i)=>({r,i})).filter(x=>numeric(x.r?.['TOTAL STOCK QTY'])!==0&&numeric(x.r?.['TOTAL STOCK VALUE'])===0).map(x=>({row:x.i+1,itemCode:text(x.r?.['ITEM CODE'])})));
  check('Active WH sum ≠ TOTAL STOCK QTY (±1)',allNorm.rows.map((r,i)=>({r,i})).filter(x=>Math.abs(x.r.activeQty-x.r.totalQty)>1).map(x=>({row:x.i+1,itemCode:x.r.itemCode,activeQty:x.r.activeQty,totalQty:x.r.totalQty})));
  const pairCounts=new Map();rows.forEach(r=>{const k=`${r.itemCode}\0${r.batch}`;pairCounts.set(k,(pairCounts.get(k)||0)+1);});
  check('Duplicate (ITEM CODE, BATCH) pairs',[...pairCounts].filter(([,n])=>n>1).map(([key,count])=>({key,count})));
  check('Placeholder ITEM CODE (PERI~)',rows.filter(r=>/^PERI~/i.test(r.itemCode)).map(r=>({itemCode:r.itemCode,batch:r.batch})));
  check('UNIT outside {Pcs, PCS, Pcs., Each}',source.filter(r=>text(r?.UNIT)&&!VALID_UNITS.has(text(r.UNIT))).map(r=>({unit:text(r.UNIT)})));
  check('RATE=0 with non-zero TOTAL STOCK QTY',rows.filter(r=>r.baseRate===0&&r.totalQty!==0).map(r=>({itemCode:r.itemCode,batch:r.batch})));
  checks.push({name:'Inactive warehouses excluded (Chalan/C/D/Main)',status:'PASS',count:0,samples:[]});
  const names=new Set(source.map(r=>text(r?.['ITEM NAME'])).filter(Boolean));
  const dataQualityReport={
    rowCount:source.length,distinctSKUs:items.size,distinctNames:names.size,
    passCount:checks.filter(c=>c.status==='PASS').length,
    warnCount:checks.filter(c=>c.status==='WARN').length,
    checks
  };

  // Single-pass O(N) Category x Warehouse Heatmap (uses unfiltered active rows)
  const heatmapMap = new Map();
  allNorm.rows.forEach(r => {
    if (!r.category) return;
    let entry = heatmapMap.get(r.category);
    if (!entry) {
      entry = { category: r.category, ...emptyWh(), totalQty: 0, totalValue: 0 };
      heatmapMap.set(r.category, entry);
    }
    ACTIVE_WAREHOUSES.forEach(w => { entry[w.property] += r.wh[w.property]; });
    entry.totalQty += r.activeQty;
    entry.totalValue += r.activeValue;
  });
  const categoryWarehouseHeatmap = [...heatmapMap.values()].sort((a, b) => b.totalValue - a.totalValue);

  return {
    globalStats,
    vatBreakdown,
    warehouseBreakdown,
    categoryBreakdown: cap(categoryBreakdown),
    mainGroupBreakdown: cap(mainGroupBreakdown),
    supplierBreakdown,
    brandBreakdown,
    topItems,
    topItemsPareto,
    priceTierBreakdown,
    stockHealth,
    batchVintage,
    alerts: cap(alerts),
    alertSeveritySummary,
    dataQualityReport,
    categoryWarehouseHeatmap: cap(categoryWarehouseHeatmap),
    categoryDrillDown: name => categoryDrillDownFromNormalized(items, rows, name)
  };
}

function categoryDrillDownFromNormalized(items,rows,value) {
  const target=text(value),matched=[...items.values()].filter(i=>i.category===target||i.mainGroup===target),codes=new Set(matched.map(i=>i.itemCode));
  const selected=rows.filter(r=>codes.has(r.itemCode)),totalValue=matched.reduce((s,i)=>s+i.activeValue,0);
  const warehouseSplit=Object.fromEntries(ACTIVE_WAREHOUSES.map(w=>[w.property,{qty:0,value:0}])),suppliers=new Map();
  selected.forEach(row=>{
    ACTIVE_WAREHOUSES.forEach(w=>{warehouseSplit[w.property].qty+=row.wh[w.property];warehouseSplit[w.property].value+=row.wh[w.property]*row.rate;});
    if(row.supplier){const x=suppliers.get(row.supplier)||{supplier:row.supplier,totalQty:0,totalValue:0};x.totalQty+=row.activeQty;x.totalValue+=row.activeValue;suppliers.set(row.supplier,x);}
  });
  const supplierSplit=[...suppliers.values()].sort((a,b)=>b.totalValue-a.totalValue||b.totalQty-a.totalQty);
  return {
    items:cap(matched.map(i=>({itemCode:i.itemCode,itemName:i.itemName,totalQty:i.activeQty,totalValue:i.activeValue,weightedAvgRate:i.weightedAvgRate,batchCount:i.batchCount,vatMultiplier:i.vatMultiplier})).sort((a,b)=>b.totalValue-a.totalValue||b.totalQty-a.totalQty)),
    warehouseSplit,supplierSplit:cap(supplierSplit),top5SharePercent:percent(supplierSplit.slice(0,5).reduce((s,x)=>s+x.totalValue,0),totalValue),
    flags:{negativeStock:matched.filter(i=>i.hasNegativeStock).length,zeroRate:matched.filter(i=>i.hasZeroRate).length}
  };
}
/** Returns category or main-group item, warehouse, and supplier breakdowns. */
export function categoryDrillDown(raw=[],categoryOrMainGroup='') {const {items,rows}=buildNormalizedInventory(raw);return categoryDrillDownFromNormalized(items,rows,categoryOrMainGroup);}
/** Formats locale-grouped values with configurable decimals. */
export function formatNumber(value,decimals=2) {return numeric(value).toLocaleString('en-IN',{minimumFractionDigits:decimals,maximumFractionDigits:decimals});}
/** Formats money in Rs. with exactly two decimal places. */
export function formatMoney(value) {return `Rs. ${formatNumber(value,2)}`;}
