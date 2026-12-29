/* Inventory & Catalog Alpine component. */
let metricsCharts = [];
const ACTIVE_PHYSICAL_WAREHOUSES = [
    { key: 'CITY CENTER WAREHOUSE', label: 'City Center Warehouse' },
    { key: 'Jawalakhel A', label: 'Apple Store JWL' },
    { key: 'Jawalakhel B', label: 'LMC' },
    { key: 'NEW ROAD WAREHOUSE', label: 'New Road Warehouse' }
];

function getVatMultiplierForRow(row) {
    if (window.AppCore && typeof window.AppCore.getVatMultiplier === 'function') {
        return window.AppCore.getVatMultiplier(row);
    }
    return 1.0;
}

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
        activeTab: 'summary', showNav: true, lastScrollY: 0,
        metricsWarehouse: 'ALL',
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
            window.addEventListener('pranish-theme-change', () => {
                if (this.activeTab === 'analytics') this.renderCharts();
            });
        },
        setMetricsWarehouse(whKey) {
            this.metricsWarehouse = whKey || 'ALL';
            this.refreshInventoryAnalytics();
            if (this.activeTab === 'analytics') setTimeout(() => this.renderCharts(), 60);
        },
        handleScroll() { const y = window.scrollY; this.showNav = !(y > this.lastScrollY && y > 60); this.lastScrollY = y; },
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
                // PhysicalStockSync persists the canonical cache key; only mirror if sync service didn't.
                if (!window.PhysicalStockSync) {
                    localStorage.setItem(this.cacheKeys.physicalStockData, JSON.stringify(data));
                }
                localStorage.setItem(this.cacheKeys.physicalStockTime, timestamp);
                localStorage.setItem(this.cacheKeys.globalTime, timestamp);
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
                window.AppUI?.toast('Device added to inventory.', 'success');
            } catch (error) {
                console.error('Error adding second-hand device:', error);
                this.shError = `Failed to save device: ${window.AppCore ? window.AppCore.normalizeError(error) : error.message}`;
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
                window.AppUI?.toast('Device marked as sold.', 'success');
            } catch (error) {
                console.error('Error marking device as sold:', error);
                this.shError = `Failed to mark sold: ${window.AppCore ? window.AppCore.normalizeError(error) : error.message}`;
            } finally {
                this.shSoldSaving = false;
            }
        },
        async restoreSecondHandDevice(item) {
            if (!item || !item.id) return;
            const ok = window.AppUI?.confirm
                ? await window.AppUI.confirm({
                    title: 'Restore device',
                    message: `Mark "${item.productName}" as Available again?`,
                    confirmLabel: 'Restore'
                })
                : confirm(`Mark "${item.productName}" as Available again?`);
            if (!ok) return;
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
                window.AppUI?.toast('Device restored to available stock.', 'success');
            } catch (error) {
                console.error('Error restoring device:', error);
                this.shError = `Failed to restore device: ${window.AppCore ? window.AppCore.normalizeError(error) : error.message}`;
            } finally {
                this.shDeletingId = null;
            }
        },
        async deleteSecondHandDevice(item) {
            if (!item || !item.id) return;
            const ok = window.AppUI?.confirm
                ? await window.AppUI.confirm({
                    title: 'Delete device',
                    message: `Delete "${item.productName}"? This removes it from Supabase for all devices.`,
                    confirmLabel: 'Delete',
                    danger: true
                })
                : confirm(`Delete "${item.productName}"? This will remove it from Supabase for all devices.`);
            if (!ok) return;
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
                window.AppUI?.toast('Device deleted.', 'success');
            } catch (error) {
                console.error('Error deleting second-hand device:', error);
                this.shError = `Failed to delete device: ${window.AppCore ? window.AppCore.normalizeError(error) : error.message}`;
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
                this.shError = `Second hand sync failed: ${window.AppCore ? window.AppCore.normalizeError(error) : error.message}`;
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
                    this.stockSyncError = `Stock sync failed: ${window.AppCore ? window.AppCore.normalizeError(error) : error.message}`;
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
                const category=String(row.CATEGORY||row.category||'').trim(),mainGroup=String(row['MAIN GROUP']||row.mainGroup||'').trim(),supplier=String(row.SUPPLIER||row.supplier||'').trim();
                const vatMult=this.analyticsEngine?.getVatMultiplier?this.analyticsEngine.getVatMultiplier(row):getVatMultiplierForRow(row);
                const rate=this.parseNum(row.RATE??row.rate)*vatMult;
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
        refreshInventoryAnalytics() {
            if (!this.analyticsEngine) return;
            try {
                const opts = this.metricsWarehouse && this.metricsWarehouse !== 'ALL'
                    ? { warehouseKey: this.metricsWarehouse }
                    : {};
                this.inventoryAnalytics = this.analyticsEngine.computeInventoryAnalytics(this.physicalStockProducts, opts);
                this.renderEnhancedDashboard();
            } catch (error) { console.error('Error computing inventory analytics:', error); }
        },
        escapeDashboard(value) { return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); },
        fmtDashboard(value,decimals=0) { return this.analyticsEngine?this.analyticsEngine.formatNumber(value,decimals):this.parseNum(value).toLocaleString('en-IN',{maximumFractionDigits:decimals}); },
        moneyDashboard(value) { return this.analyticsEngine?this.analyticsEngine.formatMoney(value):this.formatStockValue(value); },
        renderEnhancedDashboard() {
            const a=this.inventoryAnalytics;if(!a)return;
            const money=v=>this.moneyDashboard(v),num=v=>this.fmtDashboard(v),esc=v=>this.escapeDashboard(v);
            const compactMoney=v=>{
                const n=Math.abs(this.parseNum(v));
                const sign=this.parseNum(v)<0?'-':'';
                if(n>=1e7)return `${sign}Rs. ${(n/1e7).toFixed(2)} Cr`;
                if(n>=1e5)return `${sign}Rs. ${(n/1e5).toFixed(2)} L`;
                if(n>=1e3)return `${sign}Rs. ${(n/1e3).toFixed(1)}k`;
                return `${sign}Rs. ${n.toFixed(0)}`;
            };
            const list=(items,render,empty='No data available.')=>items.length?items.map(render).join(''):`<p class="sum-empty">${empty}</p>`;
            const kpiCard=(label,value,sub,accent='#2563eb')=>`<div class="mx-kpi" style="--kpi-accent:${accent}"><span class="mx-kpi-label">${esc(label)}</span><strong class="mx-kpi-val">${value}</strong>${sub?`<span class="mx-kpi-sub">${sub}</span>`:''}</div>`;
            const vb=a.vatBreakdown;
            const al=a.alertSeveritySummary;
            const dq=a.dataQualityReport;
            const activeWh=this.metricsWarehouse||'ALL';
            const activeWhLabel=activeWh==='ALL'?'All branches':(ACTIVE_PHYSICAL_WAREHOUSES.find(w=>w.key===activeWh)?.label||activeWh);
            const whButtons=[{key:'ALL',label:'All 4 Branches'},...ACTIVE_PHYSICAL_WAREHOUSES.map(w=>({key:w.key,label:w.label.replace(' Warehouse','')}))];
            const filterBarHtml=(label)=>`<div class="mx-filter-bar" role="group" aria-label="${esc(label)}">${whButtons.map(b=>`<button type="button" class="mx-filter-pill${activeWh===b.key?' is-active':''}" data-mx-wh="${esc(b.key)}">${esc(b.label)}</button>`).join('')}</div>`;
            const dqTotal=Math.max(1,dq.passCount+dq.warnCount);
            const dqPct=Math.round((dq.passCount/dqTotal)*100);
            const topSupMax=Math.max(1,...a.supplierBreakdown.slice(0,12).map(s=>s.totalValue));
            const topCatMax=Math.max(1,...a.categoryBreakdown.slice(0,10).map(c=>c.totalValue));
            const topGrpMax=Math.max(1,...a.mainGroupBreakdown.slice(0,10).map(g=>g.totalValue));

            const summary=document.querySelector('.summary-layout');
            if(summary){
                const alertBadgeCls=sev=>sev==='HIGH'?'ds-badge-danger':sev==='MEDIUM'?'ds-badge-warning':'ds-badge-default';
                const alertAccent=sev=>sev==='HIGH'?'#dc2626':sev==='MEDIUM'?'#d97706':'#64748b';
                summary.innerHTML=`<div class="mx-shell">
                  <div class="mx-hero">
                    <div class="mx-hero-top">
                      <div>
                        <h2>Stock Summary</h2>
                        <p>${esc(activeWhLabel)} · ${num(a.globalStats.totalBatches)} batches · ${num(a.globalStats.totalSKUs)} SKUs</p>
                      </div>
                      <span class="mx-vat-tag">${al.HIGH>0?`${num(al.HIGH)} High Alerts`:`DQ ${dqPct}% · Healthy`}</span>
                    </div>
                    ${filterBarHtml('Filter stock summary by warehouse')}
                  </div>

                  <div class="mx-kpi-grid">
                    ${kpiCard('Unique SKUs',num(a.globalStats.totalSKUs),`${num(a.warehouseBreakdown.itemsInMultipleWarehouses)} multi-branch`,'#2563eb')}
                    ${kpiCard('Net Units',num(a.globalStats.totalQty),`${num(vb.highValue.qty)} devices · ${num(vb.accessories.qty)} acc`,'#059669')}
                    ${kpiCard('Inventory Value',compactMoney(a.globalStats.totalValue),money(a.globalStats.totalValue),'#7c3aed')}
                    ${kpiCard('Avg Rate',compactMoney(a.globalStats.weightedAvgRate),`Devices ${num(vb.highValue.percentValue,1)}%`,'#0891b2')}
                    ${kpiCard('Alerts',num(al.total),`${num(al.HIGH)} high · ${num(al.MEDIUM)} med`,al.HIGH>0?'#dc2626':'#059669')}
                    ${kpiCard('Data Quality',`${dqPct}%`,`${num(dq.passCount)} pass · ${num(dq.warnCount)} warn`,dqPct>=85?'#059669':'#d97706')}
                  </div>

                  <section class="mx-card">
                    <div class="mx-card-head">
                      <div>
                        <h3 class="mx-card-title">Stock by Branch</h3>
                        <p class="mx-card-sub">Quantity, value share, and health per warehouse</p>
                      </div>
                      <span class="ds-badge ds-badge-indigo">${num(a.warehouseBreakdown.length)} branches</span>
                    </div>
                    <div class="sum-branch-grid">
                      ${a.warehouseBreakdown.map(w=>`<article class="sum-branch-card">
                        <div class="sum-branch-head">
                          <span class="sum-branch-name" title="${esc(w.label)}">${esc(w.label)}</span>
                          <span class="ds-badge ${w.negativeCount?'ds-badge-danger':'ds-badge-success'}">${w.negativeCount?`${w.negativeCount} neg`:'Clean'}</span>
                        </div>
                        <div class="sum-branch-val">${compactMoney(w.totalValue)}</div>
                        <div class="sum-branch-meta">${num(w.totalQty)} units · ${num(w.skuCount)} SKUs</div>
                        <div class="mx-bar-track"><div class="mx-bar-fill" style="width:${Math.max(2,Math.min(100,w.percentValue||0)).toFixed(1)}%"></div></div>
                        <div class="sum-branch-meta">${num(w.percentValue,1)}% value · ${num(w.percentQty,1)}% units</div>
                      </article>`).join('')}
                    </div>
                  </section>

                  <div class="mx-grid-2">
                    <section class="mx-card">
                      <div class="mx-card-head">
                        <h3 class="mx-card-title">Top Categories</h3>
                        <span class="ds-badge ds-badge-default">${num(a.categoryBreakdown.length)} total</span>
                      </div>
                      <div class="mx-bar-list">
                        ${list(a.categoryBreakdown.slice(0,8),c=>`<div class="mx-bar-row"><div class="mx-bar-meta"><span class="font-semibold truncate">${esc(c.category)}</span><span class="font-mono whitespace-nowrap">${compactMoney(c.totalValue)} · ${num(c.percentValue,1)}%</span></div><div class="mx-bar-track"><div class="mx-bar-fill" style="width:${Math.max(2,(c.totalValue/topCatMax)*100).toFixed(1)}%"></div></div></div>`)}
                      </div>
                    </section>
                    <section class="mx-card">
                      <div class="mx-card-head">
                        <h3 class="mx-card-title">Top Main Groups</h3>
                        <span class="ds-badge ds-badge-default">${num(a.mainGroupBreakdown.length)} total</span>
                      </div>
                      <div class="mx-bar-list">
                        ${list(a.mainGroupBreakdown.slice(0,8),g=>`<div class="mx-bar-row"><div class="mx-bar-meta"><span class="font-semibold truncate">${esc(g.mainGroup)}</span><span class="font-mono whitespace-nowrap">${compactMoney(g.totalValue)} · ${num(g.percentValue,1)}%</span></div><div class="mx-bar-track"><div class="mx-bar-fill" style="width:${Math.max(2,(g.totalValue/topGrpMax)*100).toFixed(1)}%;background:linear-gradient(90deg,#0d9488,#0891b2)"></div></div></div>`)}
                      </div>
                    </section>
                  </div>

                  <div class="mx-grid-2">
                    <section class="mx-card">
                      <div class="mx-card-head">
                        <h3 class="mx-card-title">Highest Value Items</h3>
                        <span class="ds-badge ds-badge-default">Top 12</span>
                      </div>
                      <div class="sum-item-list">
                        ${list(a.topItems.topByValue.slice(0,12),(item,index)=>`<div class="sum-item-row"><span class="sum-rank${index<3?' is-top':''}">${index+1}</span><div class="min-w-0"><span class="sum-item-name" title="${esc(item.itemName)}">${esc(item.itemName)}</span><span class="sum-item-code">${esc(item.itemCode)}</span></div><div class="sum-item-vals"><span class="sum-item-val">${compactMoney(item.totalValue)}</span><span class="sum-item-qty">${num(item.totalQty)} pcs</span></div></div>`)}
                      </div>
                    </section>

                    <section class="mx-card">
                      <div class="mx-card-head">
                        <h3 class="mx-card-title">Stock Health Alerts</h3>
                        <span class="ds-badge ${al.HIGH>0?'ds-badge-danger':al.MEDIUM>0?'ds-badge-warning':'ds-badge-success'}">${num(al.total)} total</span>
                      </div>
                      <div class="flex flex-wrap gap-1.5">
                        <span class="ds-badge ds-badge-danger">${num(al.HIGH)} High</span>
                        <span class="ds-badge ds-badge-warning">${num(al.MEDIUM)} Medium</span>
                        <span class="ds-badge ds-badge-default">${num(al.LOW)} Low</span>
                      </div>
                      <div class="sum-alert-list">
                        ${list(a.alerts.slice(0,15),alert=>`<article class="sum-alert-row" style="--alert-accent:${alertAccent(alert.severity)}"><div class="sum-alert-top"><span class="ds-badge ${alertBadgeCls(alert.severity)}">${esc(alert.severity)} · ${esc(alert.type.replace(/_/g,' '))}</span><span class="sum-item-code">${esc(alert.itemCode)}</span></div><span class="sum-alert-name">${esc(alert.itemName)}</span><span class="sum-alert-msg">${esc(alert.message)}</span></article>`,'No stock alerts.')}
                      </div>
                    </section>
                  </div>

                  <div class="mx-grid-2">
                    <section class="mx-card">
                      <div class="mx-card-head">
                        <h3 class="mx-card-title">Data Quality Checks</h3>
                        <span class="ds-badge ${dqPct>=85?'ds-badge-success':'ds-badge-warning'}">${dqPct}%</span>
                      </div>
                      <div class="mx-bar-track" style="height:10px"><div class="mx-bar-fill" style="width:${dqPct}%;background:linear-gradient(90deg,#10b981,#059669)"></div></div>
                      <div>
                        ${dq.checks.map(check=>`<div class="sum-dq-row"><span>${esc(check.name)}</span><span class="ds-badge ${check.status==='PASS'?'ds-badge-success':'ds-badge-warning'}">${esc(check.status)} · ${num(check.count)}</span></div>`).join('')}
                      </div>
                    </section>

                    <section class="mx-card">
                      <div class="mx-card-head">
                        <h3 class="mx-card-title">Top Suppliers</h3>
                        <span class="ds-badge ds-badge-default">Top 5: ${num(a.supplierBreakdown.top5ConcentrationPercent,1)}%</span>
                      </div>
                      <div class="mx-bar-list">
                        ${list(a.supplierBreakdown.slice(0,10),x=>`<div class="mx-bar-row"><div class="mx-bar-meta"><span class="font-semibold truncate">${esc(x.supplier)}</span><span class="font-mono whitespace-nowrap">${compactMoney(x.totalValue)} · ${num(x.percentValue,1)}%</span></div><div class="mx-bar-track"><div class="mx-bar-fill" style="width:${Math.max(2,(x.totalValue/topSupMax)*100).toFixed(1)}%"></div></div></div>`)}
                      </div>
                    </section>
                  </div>
                </div>`;
                summary.querySelectorAll('[data-mx-wh]').forEach(btn => {
                    btn.addEventListener('click', () => this.setMetricsWarehouse(btn.dataset.mxWh));
                });
            }

            const metrics=document.querySelector('.analytics-layout');
            if(metrics){
                const heatmapRows=a.categoryWarehouseHeatmap.slice(0,14);
                const maxHeatVal=Math.max(1,...heatmapRows.flatMap(r=>[r.CityCenter,r.JwlA,r.JwlB,r.NewRoad].map(v=>Math.max(0,v))));
                const heatCell=q=>{
                    const intensity=q>0?Math.min(0.85,Math.max(0.08,Math.sqrt(q/maxHeatVal)*0.82)):0;
                    const bg=q<0?'rgba(239,68,68,0.22)':q>0?`rgba(37,99,235,${intensity.toFixed(2)})`:'transparent';
                    const color=q>0&&intensity>0.48?'#ffffff':'inherit';
                    return `<td style="background:${bg};color:${color};font-weight:${q!==0?'700':'400'}">${q===0?'–':num(q)}</td>`;
                };

                metrics.innerHTML=`<div class="mx-shell">
                  <div class="mx-hero">
                    <div class="mx-hero-top">
                      <div>
                        <h2>Inventory Metrics</h2>
                        <p>${esc(activeWhLabel)} · ${num(a.globalStats.totalBatches)} batches</p>
                      </div>
                    </div>
                    ${filterBarHtml('Filter metrics by warehouse')}
                  </div>

                  <div class="mx-kpi-grid">
                    ${kpiCard('Unique SKUs',num(a.globalStats.totalSKUs),`${num(a.warehouseBreakdown.itemsInMultipleWarehouses)} multi-branch`,'#2563eb')}
                    ${kpiCard('Net Units',num(a.globalStats.totalQty),`${num(vb.highValue.qty)} devices · ${num(vb.accessories.qty)} acc`,'#059669')}
                    ${kpiCard('Inventory Value',compactMoney(a.globalStats.totalValue),money(a.globalStats.totalValue),'#7c3aed')}
                    ${kpiCard('Device Share',`${num(vb.highValue.percentValue,1)}%`,compactMoney(vb.highValue.adjustedValue),'#ea580c')}
                    ${kpiCard('Avg Rate',compactMoney(a.globalStats.weightedAvgRate),`Top 5 suppliers ${num(a.supplierBreakdown.top5ConcentrationPercent,1)}%`,'#0891b2')}
                    ${kpiCard('Alerts',num(al.total),`${num(al.HIGH)} high · ${num(al.MEDIUM)} med`,al.HIGH>0?'#dc2626':'#059669')}
                  </div>

                  <div class="mx-grid-2">
                    <section class="mx-card">
                      <div class="mx-card-head"><h3 class="mx-card-title">Warehouse Value Mix</h3></div>
                      <div class="mx-chart-box"><canvas id="mxWhValueChart"></canvas></div>
                    </section>
                    <section class="mx-card">
                      <div class="mx-card-head"><h3 class="mx-card-title">Devices vs Accessories</h3></div>
                      <div class="mx-chart-box"><canvas id="mxVatSplitChart"></canvas></div>
                    </section>
                  </div>

                  <div class="mx-grid-3">
                    <section class="mx-card">
                      <div class="mx-card-head"><h3 class="mx-card-title">Branch Unit Share</h3></div>
                      <div class="mx-chart-box is-short"><canvas id="mxWhQtyChart"></canvas></div>
                    </section>
                    <section class="mx-card">
                      <div class="mx-card-head"><h3 class="mx-card-title">Batch Vintage</h3></div>
                      <div class="mx-chart-box is-short"><canvas id="mxVintageChart"></canvas></div>
                    </section>
                    <section class="mx-card">
                      <div class="mx-card-head"><h3 class="mx-card-title">Batch Depth</h3></div>
                      <div class="mx-chart-box is-short"><canvas id="mxBatchDepthChart"></canvas></div>
                    </section>
                  </div>

                  <section class="mx-card">
                    <div class="mx-card-head"><h3 class="mx-card-title">Pareto — Top 20 SKUs</h3></div>
                    <div class="mx-chart-box is-tall"><canvas id="mxParetoChart"></canvas></div>
                  </section>

                  <div class="mx-grid-2">
                    <section class="mx-card">
                      <div class="mx-card-head"><h3 class="mx-card-title">Top 10 Categories</h3></div>
                      <div class="mx-chart-box is-tall"><canvas id="mxCategoryChart"></canvas></div>
                    </section>
                    <section class="mx-card">
                      <div class="mx-card-head"><h3 class="mx-card-title">Top 10 Brands</h3></div>
                      <div class="mx-chart-box is-tall"><canvas id="mxBrandChart"></canvas></div>
                    </section>
                  </div>

                  <div class="mx-grid-2">
                    <section class="mx-card">
                      <div class="mx-card-head"><h3 class="mx-card-title">Price Tiers</h3></div>
                      <div class="mx-chart-box"><canvas id="mxPriceTierChart"></canvas></div>
                    </section>
                    <section class="mx-card">
                      <div class="mx-card-head"><h3 class="mx-card-title">Health Alerts</h3></div>
                      <div class="mx-chart-box"><canvas id="mxAlertsChart"></canvas></div>
                    </section>
                  </div>

                  <div class="mx-grid-2">
                    <section class="mx-card">
                      <div class="mx-card-head"><h3 class="mx-card-title">Top 10 Main Groups</h3></div>
                      <div class="mx-chart-box"><canvas id="mxGroupChart"></canvas></div>
                    </section>
                    <section class="mx-card">
                      <div class="mx-card-head"><h3 class="mx-card-title">Top Suppliers</h3><span class="ds-badge ds-badge-default">Top 5: ${num(a.supplierBreakdown.top5ConcentrationPercent,1)}%</span></div>
                      <div class="mx-bar-list">
                        ${list(a.supplierBreakdown.slice(0,10),x=>`<div class="mx-bar-row"><div class="mx-bar-meta"><span class="font-semibold truncate">${esc(x.supplier)}</span><span class="font-mono whitespace-nowrap">${compactMoney(x.totalValue)} · ${num(x.percentValue,1)}%</span></div><div class="mx-bar-track"><div class="mx-bar-fill" style="width:${Math.max(2,(x.totalValue/topSupMax)*100).toFixed(1)}%"></div></div></div>`)}
                      </div>
                    </section>
                  </div>

                  <section class="mx-card">
                    <div class="mx-card-head"><h3 class="mx-card-title">Category × Branch Heatmap</h3></div>
                    <div class="mx-heatmap-wrap">
                      <table class="mx-heatmap">
                        <thead><tr><th>Category</th><th>City Center</th><th>Apple Store JWL</th><th>LMC</th><th>New Road</th><th>Total Qty</th><th>Value</th></tr></thead>
                        <tbody>
                          ${heatmapRows.map(r=>`<tr><td title="${esc(r.category)}">${esc(r.category)}</td>${heatCell(r.CityCenter)}${heatCell(r.JwlA)}${heatCell(r.JwlB)}${heatCell(r.NewRoad)}<td class="font-bold">${num(r.totalQty)}</td><td class="font-mono">${compactMoney(r.totalValue)}</td></tr>`).join('')}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  <div class="mx-grid-2">
                    <section class="mx-card">
                      <div class="mx-card-head"><h3 class="mx-card-title">Data Quality</h3><span class="ds-badge ${dqPct>=85?'ds-badge-success':'ds-badge-warning'}">${dqPct}%</span></div>
                      <div class="mx-bar-track" style="height:10px"><div class="mx-bar-fill" style="width:${dqPct}%;background:linear-gradient(90deg,#10b981,#059669)"></div></div>
                      <div class="space-y-1.5 text-xs">${dq.checks.map(c=>`<div class="flex justify-between gap-2 py-1 border-b border-gray-200"><span>${esc(c.name)}</span><span class="ds-badge ${c.status==='PASS'?'ds-badge-success':'ds-badge-warning'}">${c.status} · ${num(c.count)}</span></div>`).join('')}</div>
                    </section>
                    <section class="mx-card">
                      <div class="mx-card-head"><h3 class="mx-card-title">Branch Health</h3></div>
                      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        ${a.warehouseBreakdown.map(w=>`<article class="rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs space-y-1"><div class="flex justify-between items-center gap-1"><b>${esc(w.label)}</b><span class="ds-badge ${w.negativeCount?'ds-badge-danger':'ds-badge-success'}">${w.negativeCount?w.negativeCount+' neg':'Clean'}</span></div><div class="text-sm font-extrabold text-indigo-700">${compactMoney(w.totalValue)}</div><div class="text-[11px] text-gray-600">${num(w.totalQty)} units · ${num(w.skuCount)} SKUs</div><div class="text-[10.5px] text-gray-500">Avg rate: ${compactMoney(w.avgUnitRate)} · HV: ${num(w.highValueQty)}</div></article>`).join('')}
                      </div>
                    </section>
                  </div>
                </div>`;

                metrics.querySelectorAll('[data-mx-wh]').forEach(btn => {
                    btn.addEventListener('click', () => this.setMetricsWarehouse(btn.dataset.mxWh));
                });
                if(this.activeTab==='analytics') setTimeout(()=>this.renderCharts(),50);
            }
        },
        async renderCharts() {
            if (typeof Chart === 'undefined' && window.AppCore?.loadScript) {
                try { await window.AppCore.loadScript('https://cdn.jsdelivr.net/npm/chart.js'); } catch (_) { return; }
            }
            if(typeof Chart==='undefined'||!this.inventoryAnalytics)return;
            try {
                metricsCharts.forEach(chart => { try { chart?.destroy(); } catch (_) {} });
                metricsCharts = [];

                const styles = getComputedStyle(document.documentElement);
                const textColor = styles.getPropertyValue('--ds-chart-text').trim() || '#334155';
                const gridColor = styles.getPropertyValue('--ds-chart-grid').trim() || 'rgba(148,163,184,0.25)';
                const tipBg = styles.getPropertyValue('--ds-chart-tooltip-bg').trim() || '#0f172a';
                const tipTx = styles.getPropertyValue('--ds-chart-tooltip-tx').trim() || '#f8fafc';
                const palette = ['#2563eb','#10b981','#f59e0b','#8b5cf6','#ec4899','#06b6d4','#ea580c','#6366f1','#14b8a6','#ef4444'];
                const compact = v => {
                    const n = Math.abs(Number(v) || 0);
                    if (n >= 1e7) return `${(v/1e7).toFixed(1)}Cr`;
                    if (n >= 1e5) return `${(v/1e5).toFixed(1)}L`;
                    if (n >= 1e3) return `${(v/1e3).toFixed(0)}k`;
                    return String(Math.round(v));
                };
                const baseOpts = {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { labels: { color: textColor, font: { size: 11, weight: '600' } } },
                        tooltip: { backgroundColor: tipBg, titleColor: tipTx, bodyColor: tipTx, padding: 10, cornerRadius: 8 }
                    },
                    scales: {
                        x: { ticks: { color: textColor, font: { size: 10 } }, grid: { color: gridColor } },
                        y: { ticks: { color: textColor, font: { size: 10 } }, grid: { color: gridColor } }
                    }
                };
                const reg = (id, config) => {
                    const el = document.getElementById(id);
                    if (!el) return;
                    metricsCharts.push(new Chart(el.getContext('2d'), config));
                };

                const a = this.inventoryAnalytics;
                const vb = a.vatBreakdown;

                // 1. Stacked Warehouse Value (High-Value x1.13 vs Accessories x1.00)
                reg('mxWhValueChart', {
                    type: 'bar',
                    data: {
                        labels: a.warehouseBreakdown.map(w => w.short),
                        datasets: [
                            { label: 'Devices', data: a.warehouseBreakdown.map(w => w.highValueValue), backgroundColor: '#4f46e5', borderRadius: 6 },
                            { label: 'Accessories', data: a.warehouseBreakdown.map(w => w.accessoryValue), backgroundColor: '#10b981', borderRadius: 6 }
                        ]
                    },
                    options: { ...baseOpts, scales: { x: { ...baseOpts.scales.x, stacked: true }, y: { ...baseOpts.scales.y, stacked: true, ticks: { ...baseOpts.scales.y.ticks, callback: compact } } } }
                });

                // 2. High-Value vs Accessories Doughnut
                reg('mxVatSplitChart', {
                    type: 'doughnut',
                    data: {
                        labels: [`Devices (${vb.highValue.percentValue.toFixed(1)}%)`, `Accessories (${vb.accessories.percentValue.toFixed(1)}%)`],
                        datasets: [{ data: [vb.highValue.adjustedValue, vb.accessories.adjustedValue], backgroundColor: ['#4f46e5', '#10b981'], borderWidth: 0, hoverOffset: 6 }]
                    },
                    options: { responsive: true, maintainAspectRatio: false, cutout: '62%', plugins: { legend: { position: 'bottom', labels: { color: textColor, font: { size: 11, weight: '600' } } }, tooltip: baseOpts.plugins.tooltip } }
                });

                // 3. Warehouse Quantity Share Doughnut
                reg('mxWhQtyChart', {
                    type: 'doughnut',
                    data: {
                        labels: a.warehouseBreakdown.map(w => w.short),
                        datasets: [{ data: a.warehouseBreakdown.map(w => Math.max(0, w.totalQty)), backgroundColor: ['#2563eb','#10b981','#f59e0b','#8b5cf6'], borderWidth: 0 }]
                    },
                    options: { responsive: true, maintainAspectRatio: false, cutout: '58%', plugins: { legend: { position: 'bottom', labels: { color: textColor, font: { size: 10.5 } } }, tooltip: baseOpts.plugins.tooltip } }
                });

                // 4. Batch Vintage Polar Area
                const vKeys = ['OP','PI','PERI','OTHER'];
                reg('mxVintageChart', {
                    type: 'doughnut',
                    data: {
                        labels: vKeys.map(k => `${k} (${a.batchVintage[k].percentQty.toFixed(0)}%)`),
                        datasets: [{ data: vKeys.map(k => Math.max(0, a.batchVintage[k].qty)), backgroundColor: ['#f59e0b','#2563eb','#10b981','#94a3b8'], borderWidth: 0 }]
                    },
                    options: { responsive: true, maintainAspectRatio: false, cutout: '55%', plugins: { legend: { position: 'bottom', labels: { color: textColor, font: { size: 10.5 } } }, tooltip: baseOpts.plugins.tooltip } }
                });

                // 5. SKU Batch Depth Histogram
                const histKeys = Object.keys(a.batchVintage.batchCountHistogram);
                reg('mxBatchDepthChart', {
                    type: 'bar',
                    data: {
                        labels: histKeys.map(k => `${k} batch`),
                        datasets: [{ label: 'SKUs', data: histKeys.map(k => a.batchVintage.batchCountHistogram[k]), backgroundColor: '#06b6d4', borderRadius: 6 }]
                    },
                    options: { ...baseOpts, plugins: { ...baseOpts.plugins, legend: { display: false } } }
                });

                // 6. Pareto Combo Chart (Top 20 SKUs Bar + Cumulative % Line)
                const pareto = a.topItemsPareto || [];
                reg('mxParetoChart', {
                    type: 'bar',
                    data: {
                        labels: pareto.map(x => (x.itemName || x.itemCode || '').slice(0, 18)),
                        datasets: [
                            { label: 'SKU Value', data: pareto.map(x => x.totalValue), backgroundColor: pareto.map(x => x.isHighValue ? '#2563eb' : '#10b981'), borderRadius: 4, yAxisID: 'y' },
                            { label: 'Cumulative %', data: pareto.map(x => x.cumulativePercent), type: 'line', borderColor: '#f59e0b', backgroundColor: '#f59e0b', tension: 0.3, pointRadius: 3, borderWidth: 2.5, yAxisID: 'y1' }
                        ]
                    },
                    options: {
                        responsive: true, maintainAspectRatio: false,
                        plugins: baseOpts.plugins,
                        scales: {
                            x: { ticks: { color: textColor, font: { size: 9 }, maxRotation: 45, minRotation: 30 }, grid: { color: gridColor } },
                            y: { position: 'left', ticks: { color: textColor, font: { size: 10 }, callback: compact }, grid: { color: gridColor } },
                            y1: { position: 'right', min: 0, max: 100, ticks: { color: '#f59e0b', font: { size: 10 }, callback: v => `${v}%` }, grid: { drawOnChartArea: false } }
                        }
                    }
                });

                // 7. Top 10 Categories by Value
                const cats = a.categoryBreakdown.slice(0, 10);
                reg('mxCategoryChart', {
                    type: 'bar',
                    data: { labels: cats.map(c => c.category.slice(0, 22)), datasets: [{ label: 'Value', data: cats.map(c => c.totalValue), backgroundColor: palette, borderRadius: 6 }] },
                    options: { ...baseOpts, indexAxis: 'y', plugins: { ...baseOpts.plugins, legend: { display: false } }, scales: { x: { ...baseOpts.scales.x, ticks: { ...baseOpts.scales.x.ticks, callback: compact } }, y: baseOpts.scales.y } }
                });

                // 8. Top 10 Brands by Value
                const brands = a.brandBreakdown.slice(0, 10);
                reg('mxBrandChart', {
                    type: 'bar',
                    data: { labels: brands.map(b => b.brand), datasets: [{ label: 'Value', data: brands.map(b => b.totalValue), backgroundColor: '#8b5cf6', borderRadius: 6 }] },
                    options: { ...baseOpts, indexAxis: 'y', plugins: { ...baseOpts.plugins, legend: { display: false } }, scales: { x: { ...baseOpts.scales.x, ticks: { ...baseOpts.scales.x.ticks, callback: compact } }, y: baseOpts.scales.y } }
                });

                // 9. Price Tier Distribution
                const tiers = a.priceTierBreakdown || [];
                reg('mxPriceTierChart', {
                    type: 'bar',
                    data: {
                        labels: tiers.map(t => t.label),
                        datasets: [
                            { label: 'Total Value', data: tiers.map(t => t.totalValue), backgroundColor: '#2563eb', borderRadius: 6, yAxisID: 'y' },
                            { label: 'Units', data: tiers.map(t => t.totalQty), type: 'line', borderColor: '#ec4899', backgroundColor: '#ec4899', tension: 0.35, pointRadius: 4, borderWidth: 2, yAxisID: 'y1' }
                        ]
                    },
                    options: {
                        responsive: true, maintainAspectRatio: false,
                        plugins: baseOpts.plugins,
                        scales: {
                            x: baseOpts.scales.x,
                            y: { position: 'left', ticks: { color: textColor, font: { size: 10 }, callback: compact }, grid: { color: gridColor } },
                            y1: { position: 'right', ticks: { color: '#ec4899', font: { size: 10 } }, grid: { drawOnChartArea: false } }
                        }
                    }
                });

                // 10. Stock Health Alerts by Type
                const alertTypes = Object.entries(a.alertSeveritySummary.byType || {}).sort((x, y) => y[1] - x[1]);
                reg('mxAlertsChart', {
                    type: 'bar',
                    data: {
                        labels: alertTypes.map(([k]) => k.replace(/_/g, ' ')),
                        datasets: [{ label: 'Count', data: alertTypes.map(([, v]) => v), backgroundColor: alertTypes.map(([k]) => k === 'NEGATIVE' || k === 'PRICE_GAP' ? '#ef4444' : k === 'OUT_OF_STOCK' || k === 'LOW_STOCK' || k === 'CONCENTRATION' ? '#f59e0b' : '#64748b'), borderRadius: 6 }]
                    },
                    options: { ...baseOpts, indexAxis: 'y', plugins: { ...baseOpts.plugins, legend: { display: false } } }
                });

                // 11. Top 10 Main Groups by Value
                const groups = a.mainGroupBreakdown.slice(0, 10);
                reg('mxGroupChart', {
                    type: 'bar',
                    data: { labels: groups.map(g => g.mainGroup.slice(0, 22)), datasets: [{ label: 'Value', data: groups.map(g => g.totalValue), backgroundColor: '#0d9488', borderRadius: 6 }] },
                    options: { ...baseOpts, indexAxis: 'y', plugins: { ...baseOpts.plugins, legend: { display: false } }, scales: { x: { ...baseOpts.scales.x, ticks: { ...baseOpts.scales.x.ticks, callback: compact } }, y: baseOpts.scales.y } }
                });
            } catch(error) { console.error('Error rendering stock charts:',error); }
        }
    };
}
