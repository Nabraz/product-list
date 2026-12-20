/* Inventory & Catalog Alpine component. */
let brandChartInstance = null, typeChartInstance = null, priceRangeChartInstance = null, valueByBrandChartInstance = null;
const ACTIVE_PHYSICAL_WAREHOUSES = [
    { key: 'CITY CENTER WAREHOUSE', label: 'City Center Warehouse' },
    { key: 'Jawalakhel A', label: 'Apple Store JWL' },
    { key: 'Jawalakhel B', label: 'LMC' },
    { key: 'NEW ROAD WAREHOUSE', label: 'New Road Warehouse' }
];

// Install the replacement Mobile view after document markup is available.
// This dynamic load leaves the existing analytics module unchanged.
function loadMobileTabIntegration() {
    import('./mobileTab.js').catch(error => console.error('Unable to load Mobile stock tab:', error));
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', loadMobileTabIntegration, { once: true });
else loadMobileTabIntegration();

function catalogApp() {
    return {
        secondHandProducts: [], physicalStockProducts: [],
        physicalStockWarehouses: ACTIVE_PHYSICAL_WAREHOUSES.map(warehouse => warehouse.key),
        _physicalStockReportSource: null, _physicalStockReportCache: null,
        inventoryAnalytics: null, analyticsEngine: null,
        loading: false, loadingSecondHand: false, loadingPhysicalStock: false,
        lastSynced: '', lastSyncedSecondHand: '', lastSyncedPhysicalStock: '', stockSyncError: '',
        activeTab: 'summary', showAllPrices: false, showNav: true, lastScrollY: 0,
        cacheKeys: {
            secondHandData: 'catalog_secondhand_data', secondHandTime: 'catalog_secondhand_time',
            physicalStockData: 'catalog_physicalstock_data', physicalStockTime: 'catalog_physicalstock_time',
            globalTime: 'catalog_global_time'
        },
        shSearchQuery: '', shFilterBy: 'branch', shFilterValue: '', shGroupBy: 'branch', shStatusFilter: 'available',
        shModalOpen: false, shSaving: false, shDeletingId: null, shError: '',
        shForm: { branch: 'Main Branch', brand: 'iPhone', type: 'iPhone', acquiredDate: '', productName: '', costPrice: '', expectedSalesPrice: '', imei: '', color: '', batteryHealth: '', otherInfo: '' },
        shSoldModalOpen: false, shSoldSaving: false, shSoldTarget: null,
        shSoldForm: { soldDate: '', soldPrice: '', soldDetails: '' },

        parseNum(value) {
            if (value === null || value === undefined || value === '' || value === '-') return 0;
            const match = String(value).replace(/,/g, '').match(/-?(?:\d+(?:\.\d+)?|\.\d+)/);
            const parsed = match ? Number.parseFloat(match[0]) : NaN;
            return Number.isFinite(parsed) ? parsed : 0;
        },
        formatCurrency(value) { return 'Rs. ' + this.parseNum(value).toLocaleString('en-IN', { maximumFractionDigits: 0 }); },
        formatStockValue(value) { return 'Rs. ' + this.parseNum(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); },
        isToday(value) { if (!value) return false; const date = new Date(value); return !Number.isNaN(date.getTime()) && date.toDateString() === new Date().toDateString(); },
        isCacheStale(key = this.cacheKeys.globalTime) { const time = localStorage.getItem(key); return !time || !this.isToday(time); },
        formatSyncTime(value) { const date = new Date(value); return Number.isNaN(date.getTime()) ? value : date.toLocaleString(); },

        init() {
            this.loadAllCaches();
            import('./inventoryAnalytics.js').then(module => {
                this.analyticsEngine = module;
                this.refreshInventoryAnalytics();
            }).catch(error => console.error('Unable to load inventory analytics module:', error));
            this.fetchSecondHandData();
            if (window.SecondHandCloud && window.SecondHandCloud.isConfigured()) {
                window.SecondHandCloud.subscribe(() => this.fetchSecondHandData());
            }
            if (!window.PhysicalStockSync) {
                this.stockSyncError = 'Stock sync service is unavailable.';
                console.error(this.stockSyncError);
            } else if (!window.PhysicalStockSync.isFresh()) {
                this.fetchPhysicalStockData(false);
            }
            if (this.activeTab === 'analytics') setTimeout(() => this.renderCharts(), 150);
        },
        handleScroll() { const y = window.scrollY; this.showNav = !(y > this.lastScrollY && y > 60); this.lastScrollY = y; },
        toggleAllPrices() { this.showAllPrices = !this.showAllPrices; },
        switchTab(tab) { this.activeTab = tab; if (tab === 'analytics') setTimeout(() => this.renderCharts(), 150); },

        loadAllCaches() {
            this.loadSecondHandFromCache(); this.loadPhysicalStockFromCache();
            this.lastSynced = this.lastSyncedPhysicalStock || localStorage.getItem(this.cacheKeys.globalTime) || this.lastSyncedSecondHand || '';
        },
        loadSecondHandFromCache() {
            try {
                const data = localStorage.getItem(this.cacheKeys.secondHandData);
                this.lastSyncedSecondHand = localStorage.getItem(this.cacheKeys.secondHandTime) || '';
                if (data) this.secondHandProducts = (JSON.parse(data) || []).map((p, index) => ({
                    id: p.id ?? index, branch: p.branch || 'Main Branch', brand: p.brand || 'iPhone', type: p.type || 'iPhone',
                    acquiredDate: p.acquiredDate || '-', age: p.age ?? '', productName: p.productName || p.name || 'Device',
                    costPrice: this.parseNum(p.costPrice), expectedSalesPrice: this.parseNum(p.expectedSalesPrice),
                    imei: p.imei || '-', color: p.color || '', batteryHealth: this.parseNum(p.batteryHealth), otherInfo: p.otherInfo || '',
                    status: p.status === 'sold' ? 'sold' : 'available',
                    soldDate: p.soldDate || '', soldPrice: p.soldPrice !== null && p.soldPrice !== undefined ? this.parseNum(p.soldPrice) : null, soldDetails: p.soldDetails || ''
                }));
            } catch (error) { console.error('Error loading second-hand cache:', error); this.secondHandProducts = []; }
        },
        loadPhysicalStockFromCache() {
            try {
                const cached = window.PhysicalStockSync?.readCache();
                if (cached) {
                    this.physicalStockProducts = cached.products;
                    this.lastSyncedPhysicalStock = this.formatSyncTime(cached.syncedAt);
                    return;
                }
                const data = localStorage.getItem(this.cacheKeys.physicalStockData) || localStorage.getItem('inv_scan_products') || localStorage.getItem('inv_scan_product') || localStorage.getItem('physicalStock');
                this.lastSyncedPhysicalStock = localStorage.getItem(this.cacheKeys.physicalStockTime) || '';
                if (data) this.physicalStockProducts = JSON.parse(data) || [];
            } catch (error) { console.error('Error loading physical stock cache:', error); this.physicalStockProducts = []; }
        },
        saveSecondHandToCache(data) {
            const now = new Date().toISOString();
            try {
                localStorage.setItem(this.cacheKeys.secondHandData, JSON.stringify(data));
                localStorage.setItem(this.cacheKeys.secondHandTime, now);
                localStorage.setItem(this.cacheKeys.globalTime, now);
            } catch (error) { console.error('Unable to save second-hand cache:', error); }
            this.lastSyncedSecondHand = this.formatSyncTime(now); this.lastSynced = this.lastSyncedSecondHand;
        },
        savePhysicalStockToCache(data, syncedAt) {
            const timestamp = syncedAt || new Date().toISOString();
            try {
                const serialized = JSON.stringify(data);
                localStorage.setItem(this.cacheKeys.physicalStockData, serialized);
                localStorage.setItem(this.cacheKeys.physicalStockTime, timestamp);
                localStorage.setItem(this.cacheKeys.globalTime, timestamp);
                try { localStorage.setItem('inv_scan_products', serialized); } catch (mirrorError) { console.warn('Unable to mirror physical stock cache to inv_scan_products:', mirrorError); }
            } catch (error) { console.error('Unable to save physical stock cache:', error); }
            this.lastSyncedPhysicalStock = this.formatSyncTime(timestamp);
            this.lastSynced = this.lastSyncedPhysicalStock;
            this.stockSyncError = '';
            this._physicalStockReportSource = null;
            this.refreshInventoryAnalytics();
        },

        fetchData() { this.fetchAllData(); },
        fetchAllData() { this.loading = true; this.fetchSecondHandData(); this.fetchPhysicalStockData(true); },
        openAddSecondHand() {
            const now = new Date();
            const today = new Date(now - now.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
            this.shError = '';
            this.shForm = {
                branch: this.shFilterBy === 'branch' && this.shFilterValue ? this.shFilterValue : 'Main Branch',
                brand: 'iPhone',
                type: this.shFilterBy === 'type' && this.shFilterValue ? this.shFilterValue : 'iPhone',
                acquiredDate: today,
                productName: '',
                costPrice: '',
                expectedSalesPrice: '',
                imei: '',
                color: '',
                batteryHealth: '',
                otherInfo: ''
            };
            this.shModalOpen = true;
        },
        closeAddSecondHand() {
            if (this.shSaving) return;
            this.shModalOpen = false;
        },
        async saveSecondHandDevice() {
            if (!String(this.shForm.productName || '').trim()) {
                this.shError = 'Product name is required.';
                return;
            }
            if (!window.SecondHandCloud || !window.SecondHandCloud.isConfigured()) {
                this.shError = 'Supabase is not available. Please check your connection.';
                return;
            }
            this.shSaving = true;
            this.shError = '';
            try {
                const created = await window.SecondHandCloud.addDevice(this.shForm);
                this.secondHandProducts = [created, ...this.secondHandProducts.filter(p => p.id !== created.id)];
                this.saveSecondHandToCache(this.secondHandProducts);
                this.shModalOpen = false;
            } catch (error) {
                console.error('Error adding second-hand device:', error);
                this.shError = `Failed to save device: ${error.message}`;
            } finally {
                this.shSaving = false;
            }
        },
        openMarkSold(item) {
            if (!item || !item.id) return;
            const now = new Date();
            const today = new Date(now - now.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
            this.shError = '';
            this.shSoldTarget = item;
            this.shSoldForm = {
                soldDate: today,
                soldPrice: item.expectedSalesPrice || '',
                soldDetails: ''
            };
            this.shSoldModalOpen = true;
        },
        closeMarkSold() {
            if (this.shSoldSaving) return;
            this.shSoldModalOpen = false;
            this.shSoldTarget = null;
        },
        async saveMarkSold() {
            if (!this.shSoldTarget || !this.shSoldTarget.id) return;
            if (!this.shSoldForm.soldDate) {
                this.shError = 'Sold date is required.';
                return;
            }
            if (this.shSoldForm.soldPrice === '' || this.shSoldForm.soldPrice === null) {
                this.shError = 'Sold price is required.';
                return;
            }
            if (!window.SecondHandCloud || !window.SecondHandCloud.isConfigured()) {
                this.shError = 'Supabase is not available. Please check your connection.';
                return;
            }
            this.shSoldSaving = true;
            this.shError = '';
            try {
                const updated = await window.SecondHandCloud.markSold(this.shSoldTarget.id, this.shSoldForm);
                this.secondHandProducts = this.secondHandProducts.map(p => p.id === updated.id ? updated : p);
                this.saveSecondHandToCache(this.secondHandProducts);
                this.shSoldModalOpen = false;
                this.shSoldTarget = null;
            } catch (error) {
                console.error('Error marking device as sold:', error);
                this.shError = `Failed to mark sold: ${error.message}`;
            } finally {
                this.shSoldSaving = false;
            }
        },
        async restoreSecondHandDevice(item) {
            if (!item || !item.id) return;
            if (!confirm(`Mark "${item.productName}" as Available again?`)) return;
            if (!window.SecondHandCloud || !window.SecondHandCloud.isConfigured()) {
                this.shError = 'Supabase is not available. Please check your connection.';
                return;
            }
            this.shDeletingId = item.id;
            this.shError = '';
            try {
                const updated = await window.SecondHandCloud.markAvailable(item.id);
                this.secondHandProducts = this.secondHandProducts.map(p => p.id === updated.id ? updated : p);
                this.saveSecondHandToCache(this.secondHandProducts);
            } catch (error) {
                console.error('Error restoring device:', error);
                this.shError = `Failed to restore device: ${error.message}`;
            } finally {
                this.shDeletingId = null;
            }
        },
        async deleteSecondHandDevice(item) {
            if (!item || !item.id) return;
            if (!confirm(`Delete "${item.productName}"? This will remove it from Supabase for all devices.`)) return;
            if (!window.SecondHandCloud || !window.SecondHandCloud.isConfigured()) {
                this.shError = 'Supabase is not available. Please check your connection.';
                return;
            }
            this.shDeletingId = item.id;
            this.shError = '';
            try {
                await window.SecondHandCloud.deleteDevice(item.id);
                this.secondHandProducts = this.secondHandProducts.filter(p => p.id !== item.id);
                this.saveSecondHandToCache(this.secondHandProducts);
            } catch (error) {
                console.error('Error deleting second-hand device:', error);
                this.shError = `Failed to delete device: ${error.message}`;
            } finally {
                this.shDeletingId = null;
            }
        },
        async fetchSecondHandData() {
            this.loadingSecondHand = true;
            this.shError = '';
            if (!window.SecondHandCloud || !window.SecondHandCloud.isConfigured()) {
                this.shError = 'Supabase is unavailable for Second Hand DB (showing cached devices).';
                this.loadingSecondHand = false;
                this.checkOverallLoading();
                return;
            }
            try {
                const items = await window.SecondHandCloud.fetchAll();
                this.secondHandProducts = items;
                this.saveSecondHandToCache(this.secondHandProducts);
            } catch (error) {
                console.error('Error loading second-hand devices from Supabase:', error);
                this.shError = `Second hand sync failed: ${error.message}`;
            } finally {
                this.loadingSecondHand = false;
                this.checkOverallLoading();
            }
        },
        fetchPhysicalStockData(force = true) {
            this.loading = true;
            this.loadingPhysicalStock = true;
            this.stockSyncError = '';
            if (!window.PhysicalStockSync) {
                this.stockSyncError = 'Stock sync service is unavailable.';
                console.error(this.stockSyncError);
                this.loadingPhysicalStock = false;
                this.checkOverallLoading();
                return;
            }
            window.PhysicalStockSync.ensureFresh(force)
                .then(({ products, syncedAt }) => {
                    this.physicalStockProducts = products;
                    this.savePhysicalStockToCache(products, syncedAt);
                    if (this.activeTab === 'analytics') setTimeout(() => this.renderCharts(), 100);
                })
                .catch(error => {
                    this.stockSyncError = `Stock sync failed: ${error.message}`;
                    console.error('Unable to sync physical stock:', error);
                })
                .finally(() => {
                    this.loadingPhysicalStock = false;
                    this.checkOverallLoading();
                });
        },
        checkOverallLoading() { if (!this.loadingSecondHand && !this.loadingPhysicalStock) this.loading = false; },
        get shFilterOptions() { return [...new Set(this.secondHandProducts.map(p => this.shFilterBy === 'branch' ? p.branch : p.type))].filter(Boolean).sort(); },
        get shAvailableCount() { return this.secondHandProducts.filter(p => p.status !== 'sold').length; },
        get shSoldCount() { return this.secondHandProducts.filter(p => p.status === 'sold').length; },
        get filteredSecondHand() {
            const q = this.shSearchQuery.toLowerCase().trim();
            return this.secondHandProducts.filter(p => {
                const isSold = p.status === 'sold';
                if (this.shStatusFilter === 'available' && isSold) return false;
                if (this.shStatusFilter === 'sold' && !isSold) return false;
                return (!q || [p.productName,p.brand,p.type,p.imei,p.color,p.soldDetails].some(v => String(v || '').toLowerCase().includes(q))) &&
                    (!this.shFilterValue || (this.shFilterBy === 'branch' ? p.branch : p.type) === this.shFilterValue);
            });
        },
        get groupedSecondHand() {
            const groups = new Map();
            this.filteredSecondHand.forEach(item => { const key = this.shGroupBy === 'branch' ? (item.branch || 'Unassigned') : (item.type || 'Uncategorized'); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(item); });
            return [...groups].map(([key,items]) => ({key,items})).sort((a,b) => a.key.localeCompare(b.key));
        },
        get groupedSecondHandByBranch() { return this.groupedSecondHand; },
        get physicalStockReport() {
            if (this._physicalStockReportSource === this.physicalStockProducts && this._physicalStockReportCache) return this._physicalStockReportCache;
            const itemMap=new Map(),categoryMap=new Map(),groupMap=new Map(),supplierMap=new Map(),branchCategoryMap=new Map(),branchGroupMap=new Map(),negativeBalances=[];
            const branches=new Map(ACTIVE_PHYSICAL_WAREHOUSES.map(w=>[w.key,{name:w.label,quantity:0,value:0,batchCount:0,itemQty:new Map()}]));
            let totalQuantity=0,totalValue=0,negativeBatchCount=0;
            const add=(map,key,name,code,quantity,value)=>{if(!map.has(key))map.set(key,{name,quantity:0,value:0,batchCount:0,items:new Set()});const x=map.get(key);x.quantity+=quantity;x.value+=value;x.batchCount++;if(code)x.items.add(code);};
            this.physicalStockProducts.forEach(row=>{
                if(!row)return;
                const code=String(row['ITEM CODE']||row.itemCode||'').trim(),name=String(row['ITEM NAME']||row.productName||'Unnamed item').trim();
                const key=code||name;
                const category=String(row.CATEGORY||row.category||'').trim(),mainGroup=String(row['MAIN GROUP']||row.mainGroup||'').trim(),supplier=String(row.SUPPLIER||row.supplier||'').trim(),rate=this.parseNum(row.RATE??row.rate);
                let rowQty=0,rowValue=0,hasNegative=false;
                ACTIVE_PHYSICAL_WAREHOUSES.forEach(w=>{const quantity=this.parseNum(row[w.key]),value=quantity*rate,branch=branches.get(w.key);rowQty+=quantity;rowValue+=value;branch.quantity+=quantity;branch.value+=value;
                    if(quantity!==0){branch.batchCount++;branch.itemQty.set(key,(branch.itemQty.get(key)||0)+quantity);if(category)add(branchCategoryMap,`${w.key}\0${category}`,category,code,quantity,value);if(mainGroup)add(branchGroupMap,`${w.key}\0${mainGroup}`,mainGroup,code,quantity,value);}
                    if(quantity<0){hasNegative=true;negativeBalances.push({branch:w.label,code:code||'—',name,category,batch:String(row.BATCH||row.BATCHID||row.batch||'—'),quantity,value});}
                });
                if(hasNegative)negativeBatchCount++;totalQuantity+=rowQty;totalValue+=rowValue;
                if(category)add(categoryMap,category,category,code,rowQty,rowValue);if(mainGroup)add(groupMap,mainGroup,mainGroup,code,rowQty,rowValue);if(supplier)add(supplierMap,supplier,supplier,code,rowQty,rowValue);
                if(!itemMap.has(key))itemMap.set(key,{key,code:code||'—',name,category,mainGroup,quantity:0,value:0,batchCount:0});
                const item=itemMap.get(key);item.quantity+=rowQty;item.value+=rowValue;item.batchCount++;
            });
            const finalize=x=>({name:x.name,quantity:x.quantity,value:x.value,batchCount:x.batchCount,productCount:x.items.size});
            const report={totals:{productCount:itemMap.size,batchCount:this.physicalStockProducts.length,totalQuantity,totalValue,negativeBatchCount},
                branches:ACTIVE_PHYSICAL_WAREHOUSES.map(w=>{const b=branches.get(w.key);return{name:b.name,quantity:b.quantity,value:b.value,batchCount:b.batchCount,productCount:[...b.itemQty.values()].filter(q=>q!==0).length};}).sort((a,b)=>b.quantity-a.quantity),
                categories:[...categoryMap.values()].map(finalize).sort((a,b)=>b.quantity-a.quantity),mainGroups:[...groupMap.values()].map(finalize).sort((a,b)=>b.quantity-a.quantity),suppliers:[...supplierMap.values()].map(finalize).sort((a,b)=>b.value-a.value),
                branchCategories:[...branchCategoryMap].map(([key,x])=>({...finalize(x),branch:ACTIVE_PHYSICAL_WAREHOUSES.find(w=>key.startsWith(w.key+'\0'))?.label||''})).sort((a,b)=>a.branch.localeCompare(b.branch)||b.quantity-a.quantity),
                branchGroups:[...branchGroupMap].map(([key,x])=>({...finalize(x),branch:ACTIVE_PHYSICAL_WAREHOUSES.find(w=>key.startsWith(w.key+'\0'))?.label||''})).sort((a,b)=>a.branch.localeCompare(b.branch)||b.quantity-a.quantity),
                negativeBalances:negativeBalances.sort((a,b)=>a.quantity-b.quantity),topProducts:[...itemMap.values()].sort((a,b)=>b.quantity-a.quantity||b.value-a.value).slice(0,20)};
            this._physicalStockReportSource=this.physicalStockProducts;this._physicalStockReportCache=report;return report;
        },
        refreshInventoryAnalytics() { if(!this.analyticsEngine)return;try{this.inventoryAnalytics=this.analyticsEngine.computeInventoryAnalytics(this.physicalStockProducts);this.renderEnhancedDashboard();}catch(error){console.error('Error computing inventory analytics:',error);} },
        escapeDashboard(value) { return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); },
        fmtDashboard(value,decimals=0) { return this.analyticsEngine?this.analyticsEngine.formatNumber(value,decimals):this.parseNum(value).toLocaleString('en-IN',{maximumFractionDigits:decimals}); },
        moneyDashboard(value) { return this.analyticsEngine?this.analyticsEngine.formatMoney(value):this.formatStockValue(value); },
        renderEnhancedDashboard() {
            const a=this.inventoryAnalytics;if(!a)return;const money=v=>this.moneyDashboard(v),num=v=>this.fmtDashboard(v),esc=v=>this.escapeDashboard(v);
            const card=(title,value,color='blue')=>`<div class="bg-white border border-gray-200 rounded-xl p-3 shadow-sm"><p class="text-[9px] uppercase font-semibold text-gray-500">${title}</p><p class="mt-1 text-base font-extrabold text-${color}-700 break-words">${value}</p></div>`;
            const list=(items,render,empty='No data available.')=>items.length?items.map(render).join(''):`<p class="p-3 text-xs text-gray-500">${empty}</p>`;
            const summary=document.querySelector('.summary-layout');
            if(summary){summary.innerHTML=`<div class="space-y-3 min-w-0"><div><h2 class="text-lg font-extrabold text-gray-900">Physical Stock Overview</h2><p class="text-[10px] text-gray-500">Active warehouses only · ${num(a.globalStats.totalBatches)} batch records</p></div><div class="grid grid-cols-2 gap-2">${card('Unique SKUs',num(a.globalStats.totalSKUs))}${card('Net Stock Quantity',`${num(a.globalStats.totalQty)} units`,'emerald')}${card('Inventory Value',money(a.globalStats.totalValue),'orange')}${card('Weighted Avg. Rate',money(a.globalStats.weightedAvgRate),'indigo')}</div><section class="bg-gray-50 rounded-xl p-3"><h3 class="font-bold text-sm mb-2">Stock by Active Warehouse</h3><div class="grid grid-cols-2 gap-2">${a.warehouseBreakdown.map(w=>`<article class="rounded-xl border bg-white p-3"><b class="text-xs">${esc(w.label)}</b><p class="mt-1 text-sm font-bold text-indigo-700">${num(w.totalQty)} units</p><p class="text-[11px] text-gray-600">${money(w.totalValue)}</p><p class="text-[10px] text-gray-500">${num(w.skuCount)} SKUs · ${num(w.percentQty,1)}%</p></article>`).join('')}</div><p class="mt-2 text-[10px] text-gray-500">${num(a.warehouseBreakdown.itemsInMultipleWarehouses)} in multiple warehouses · ${num(a.warehouseBreakdown.itemsInSingleWarehouse)} in one · ${num(a.warehouseBreakdown.itemsInZeroWarehouses)} with zero active stock</p></section><section class="bg-white border rounded-xl overflow-hidden"><h3 class="p-3 font-bold text-sm border-b">Highest Value Items</h3>${list(a.topItems.topByValue.slice(0,10),(item,index)=>`<div class="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-2 px-3 py-2 border-b"><span class="text-[10px] text-gray-400">${index+1}</span><div class="min-w-0"><b class="block text-xs break-words">${esc(item.itemName)}</b><span class="text-[10px] font-mono text-gray-500 break-all">${esc(item.itemCode)}</span></div><div class="text-right text-xs"><b>${num(item.totalQty)}</b><span class="block text-[10px] text-emerald-700">${money(item.totalValue)}</span></div></div>` )}</section><section class="bg-white border rounded-xl overflow-hidden"><h3 class="p-3 font-bold text-sm border-b">Stock Health Alerts · ${num(a.alerts.length)}</h3>${list(a.alerts.slice(0,15),alert=>`<article class="p-3 border-b"><div class="flex justify-between gap-2"><b class="text-[10px] ${alert.severity==='HIGH'?'text-red-700':alert.severity==='MEDIUM'?'text-amber-700':'text-gray-600'}">${esc(alert.severity)} · ${esc(alert.type)}</b><span class="font-mono text-[10px]">${esc(alert.itemCode)}</span></div><p class="mt-1 text-xs">${esc(alert.itemName)}</p><p class="text-[10px] text-gray-500">${esc(alert.message)}</p></article>`,'No stock alerts.')}</section><section class="bg-white border rounded-xl overflow-hidden"><h3 class="p-3 font-bold text-sm border-b">Data Quality Checks</h3>${a.dataQualityReport.checks.map(check=>`<div class="flex justify-between gap-2 px-3 py-2 border-b"><span class="text-[10px]">${esc(check.name)}</span><b class="text-[10px] ${check.status==='PASS'?'text-emerald-700':'text-amber-700'}">${esc(check.status)} · ${num(check.count)}</b></div>`).join('')}</section></div>`;}
            const metrics=document.querySelector('.analytics-layout');
            if(metrics){metrics.innerHTML=`<div class="space-y-3 min-w-0"><div><h2 class="text-lg font-extrabold text-gray-900">Inventory Metrics</h2><p class="text-[10px] text-gray-500">Only City Center, Apple Store JWL, LMC, and New Road Warehouse.</p></div><div class="grid grid-cols-2 gap-2">${card('Active SKUs',num(a.globalStats.totalSKUs))}${card('Active Quantity',`${num(a.globalStats.totalQty)} units`,'emerald')}${card('Active Stock Value',money(a.globalStats.totalValue),'orange')}${card('Negative Batch Records',num(this.physicalStockReport.totals.negativeBatchCount),'red')}</div><div class="analytics-charts grid grid-cols-1 gap-3 lg:grid-cols-2"><section class="bg-white p-3 rounded-xl shadow-sm min-w-0"><h3 class="font-bold text-xs mb-2">Quantity by Active Warehouse</h3><canvas id="brandChart"></canvas></section><section class="bg-white p-3 rounded-xl shadow-sm min-w-0"><h3 class="font-bold text-xs mb-2">Value by Active Warehouse</h3><canvas id="valueByBrandChart"></canvas></section><section class="bg-white p-3 rounded-xl shadow-sm min-w-0"><h3 class="font-bold text-xs mb-2">Top Categories by Quantity</h3><canvas id="typeChart"></canvas></section><section class="bg-white p-3 rounded-xl shadow-sm min-w-0"><h3 class="font-bold text-xs mb-2">Top Main Groups by Quantity</h3><canvas id="priceRangeChart"></canvas></section></div><section class="bg-white border rounded-xl overflow-hidden"><h3 class="p-3 font-bold text-sm border-b">Category Breakdown</h3>${list(a.categoryBreakdown.slice(0,10),x=>`<div class="grid grid-cols-[minmax(0,1fr)_auto] gap-2 p-3 border-b"><div><b class="text-xs break-words">${esc(x.category)}</b><p class="text-[10px] text-gray-500">${num(x.skuCount)} SKUs · ${num(x.percentValue,1)}%</p></div><div class="text-right text-xs"><b>${num(x.totalQty)}</b><span class="block text-[10px]">${money(x.totalValue)}</span></div></div>`)}</section><section class="bg-white border rounded-xl overflow-hidden"><h3 class="p-3 font-bold text-sm border-b">Supplier Leaderboard</h3>${list(a.supplierBreakdown.slice(0,10),x=>`<div class="grid grid-cols-[minmax(0,1fr)_auto] gap-2 p-3 border-b"><div><b class="text-xs break-words">${esc(x.supplier)}</b><p class="text-[10px] text-gray-500">${num(x.skuCount)} SKUs</p></div><div class="text-right text-xs"><b>${money(x.totalValue)}</b><span class="block text-[10px]">${num(x.totalQty)} units</span></div></div>`)}</section><section class="bg-white border rounded-xl overflow-hidden"><h3 class="p-3 font-bold text-sm border-b">Batch Vintage</h3><div class="grid grid-cols-2 gap-2 p-3">${['OP','PI','PERI','OTHER'].map(key=>`<article class="rounded-lg bg-gray-50 p-2"><b class="text-xs">${key}</b><p class="text-xs">${num(a.batchVintage[key].qty)} units</p><p class="text-[10px] text-gray-500">${num(a.batchVintage[key].percentQty,1)}% · ${money(a.batchVintage[key].value)}</p></article>`).join('')}</div></section><section class="bg-white border rounded-xl overflow-hidden"><h3 class="p-3 font-bold text-sm border-b">Stock Health</h3><div class="grid grid-cols-2 gap-2 p-3">${[['Negative stock',a.stockHealth.negativeStock.length],['Zero-rate stock',a.stockHealth.zeroRateWithStock.length],['Price anomalies',a.stockHealth.priceAnomalies.length],['Missing supplier',a.stockHealth.missingSupplier.length],['Missing category',a.stockHealth.missingCategory.length],['Duplicate names',a.stockHealth.duplicateNames.length]].map(([label,count])=>`<article class="rounded-lg bg-gray-50 p-2"><span class="text-[10px] text-gray-500">${label}</span><b class="block text-sm">${num(count)}</b></article>`).join('')}</div></section></div>`;if(this.activeTab==='analytics')setTimeout(()=>this.renderCharts(),50);}
        },
        renderCharts() {
            if(typeof Chart==='undefined'||!this.inventoryAnalytics)return;
            try {
                [brandChartInstance,typeChartInstance,priceRangeChartInstance,valueByBrandChartInstance].forEach(chart=>chart?.destroy());
                brandChartInstance=typeChartInstance=priceRangeChartInstance=valueByBrandChartInstance=null;
                const a=this.inventoryAnalytics,palette=['#2563eb','#059669','#f59e0b','#dc2626'];
                const makeChart=(id,labels,data,color)=>{const canvas=document.getElementById(id);return canvas?new Chart(canvas.getContext('2d'),{type:'bar',data:{labels,datasets:[{data,backgroundColor:color}]},options:{responsive:true,maintainAspectRatio:false,indexAxis:'y',plugins:{legend:{display:false}},scales:{x:{beginAtZero:true}}}}):null;};
                brandChartInstance=makeChart('brandChart',a.warehouseBreakdown.map(x=>x.label),a.warehouseBreakdown.map(x=>x.totalQty),palette);
                valueByBrandChartInstance=makeChart('valueByBrandChart',a.warehouseBreakdown.map(x=>x.label),a.warehouseBreakdown.map(x=>x.totalValue),'#ea580c');
                const categories=a.categoryBreakdown.slice(0,8),groups=a.mainGroupBreakdown.slice(0,8);
                typeChartInstance=makeChart('typeChart',categories.map(x=>x.category),categories.map(x=>x.totalQty),palette);
                priceRangeChartInstance=makeChart('priceRangeChart',groups.map(x=>x.mainGroup),groups.map(x=>x.totalQty),'#0d9488');
            } catch(error) { console.error('Error rendering stock charts:',error); }
        }
    };
}
