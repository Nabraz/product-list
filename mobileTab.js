/* Installs the mobile-device stock view. */

// ─── Category definitions — ITEM CODE prefix is the source of truth ──────────
const MOBILE_GROUPS = [
  { key: 'android', label: 'Android', codes: ['111.'] },
  { key: 'iphone',  label: 'iPhone',  codes: ['106.'] },
  { key: 'ipad',    label: 'iPad',    codes: ['13.']  },
  { key: 'macbook', label: 'MacBook', codes: ['18.']  },
  { key: 'laptop',  label: 'Laptop',  codes: ['110.'] }
];

const MAIN_GROUP_LABELS = Object.fromEntries(
  MOBILE_GROUPS.map(g => [g.key, g.label])
);

// Fallback only when ITEM CODE doesn't match any prefix.
// EXACT match, not substring — prevents "LAPTOP STAND" matching "laptop".
const MAIN_GROUP_EXACT = {
  'android': 'android',
  'andorid': 'android',      // typo present in source data
  'iphone':  'iphone',
  'ipad':    'ipad',
  'macbook': 'macbook',
  'laptop':  'laptop'
};

// Only these groups get sub-grouped by the first word of the product name
const SUBGROUPED_MAIN_GROUPS = new Set(['android', 'laptop']);

// 4 active warehouse columns
const MOBILE_COLUMNS = [
  { key: 'Jawalakhel B',          label: 'LM', full: 'LMC',         cls: 'ms-br-lm' },
  { key: 'Jawalakhel A',          label: 'AS', full: 'Apple Store', cls: 'ms-br-as' },
  { key: 'CITY CENTER WAREHOUSE', label: 'CC', full: 'City Center', cls: 'ms-br-cc' },
  { key: 'NEW ROAD WAREHOUSE',    label: 'NW', full: 'New Road',    cls: 'ms-br-nw' }
];
let mobileBranchFilter = 'ALL';

const MOBILE_REPORT_COLUMNS = [
  { key: 'Jawalakhel A', label: 'Apple Store' },
  { key: 'CITY CENTER WAREHOUSE', label: 'City Center' },
  { key: 'Jawalakhel B', label: 'LMC' },
  { key: 'NEW ROAD WAREHOUSE', label: 'New Road' }
];
let mobileReportIncludesColors = false;
let mobileReportTheme = 'executive';

const MOBILE_REPORT_METRICS = {
  usableH: 1000,
  rowH: 16.5,
  headerH: 18,
  totalH: 18,
  bannerH: 22,
  sectionGap: 16.5,
  brandHeaderH: 20,
  summaryH: 24,
  executive: { name: 'Executive Navy', firstHeaderH: 74, contHeaderH: 28 },
  classic:   { name: 'Classic Excel',  firstHeaderH: 86, contHeaderH: 30 }
};

// ─── Helpers ──────────────────────────────────────────────────────────────────
const mobileText = v => String(v ?? '').trim();
const mobileQty = v => {
  if (v === null || v === undefined || v === '' || v === '-') return 0;
  const match = String(v).replace(/,/g, '').match(/-?(?:\d+(?:\.\d+)?|\.\d+)/);
  const n = match ? Number.parseFloat(match[0]) : NaN;
  return Number.isFinite(n) ? n : 0;
};
const mobileEscape = v => mobileText(v).replace(/[&<>"']/g, c =>
  ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const mobileFormat = v => mobileQty(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const firstWord = name => mobileText(name).split(/\s+/)[0] || 'Other';

// ─── Classifier — CODE PREFIX FIRST, MAIN GROUP EXACT FALLBACK ────────────────
function classifyItem(row) {
  const code = String(row['ITEM CODE'] || row.itemCode || '').trim();
  if (code) {
    for (const g of MOBILE_GROUPS) {
      if (g.codes.some(prefix => code.startsWith(prefix))) return g.key;
    }
  }
  const mg = String(row['MAIN GROUP'] || row.mainGroup || '').trim().toLowerCase();
  return MAIN_GROUP_EXACT[mg] || null;
}

// ─── Data builder ─────────────────────────────────────────────────────────────
function getMobileStock(raw) {
  const byCode = new Map();
  (Array.isArray(raw) ? raw : []).forEach(row => {
    const groupKey = classifyItem(row);
    if (!groupKey) return;

    const itemCode = mobileText(row['ITEM CODE'] || row.itemCode);
    const itemName = mobileText(row['ITEM NAME'] || row.productName);
    const identity = itemCode || itemName;
    if (!identity || !itemName) return;

    const quantities = Object.fromEntries(
      MOBILE_COLUMNS.map(c => [c.key, mobileQty(row[c.key])])
    );
    if (!Object.values(quantities).some(q => q !== 0)) return;

    if (!byCode.has(identity)) {
      byCode.set(identity, {
        itemCode:       itemCode || '—',
        itemName,
        mainGroupKey:   groupKey,
        mainGroupLabel: MAIN_GROUP_LABELS[groupKey],
        subGroupKey:    firstWord(itemName),
        quantities:     Object.fromEntries(MOBILE_COLUMNS.map(c => [c.key, 0]))
      });
    }
    const item = byCode.get(identity);
    MOBILE_COLUMNS.forEach(c => { item.quantities[c.key] += quantities[c.key]; });
  });
  return [...byCode.values()].filter(item => Object.values(item.quantities).some(q => q !== 0));
}

// ─── Nested tree: main group → (optional) sub-group → items[] ────────────────
function groupMobileStock(items) {
  const buckets = new Map(MOBILE_GROUPS.map(g => [g.key, new Map()]));

  items.forEach(item => {
    const subMap = buckets.get(item.mainGroupKey) || new Map();
    const subKey = SUBGROUPED_MAIN_GROUPS.has(item.mainGroupKey) ? item.subGroupKey : '__flat__';
    if (!subMap.has(subKey)) subMap.set(subKey, []);
    subMap.get(subKey).push(item);
    buckets.set(item.mainGroupKey, subMap);
  });

  const tree = [];
  MOBILE_GROUPS.forEach(g => {
    const subMap = buckets.get(g.key);
    if (!subMap || subMap.size === 0) return;

    const subGroups = [];
    let totalItems = 0;

    [...subMap.keys()]
      .sort((a, b) => (a === '__flat__' ? -1 : b === '__flat__' ? 1 : a.localeCompare(b)))
      .forEach(subKey => {
        const list = subMap.get(subKey).sort((a, b) => a.itemName.localeCompare(b.itemName));
        if (!list.length) return;
        subGroups.push({ key: subKey, label: subKey === '__flat__' ? null : subKey, items: list });
        totalItems += list.length;
      });

    if (subGroups.length) tree.push({ key: g.key, label: g.label, subGroups, totalItems });
  });
  return tree;
}

// ─── Rendering (Compact Dense Table, Branch Color-Coded) ──────────────────────
function renderMobileRow(item, cols) {
  const rowTotal = cols.reduce((sum, c) => sum + (item.quantities[c.key] || 0), 0);
  const qtyCells = cols.map(c => {
    const q = item.quantities[c.key] || 0;
    const cls = q < 0 ? 'is-neg' : q > 0 ? 'is-pos' : 'is-zero';
    return `<td class="ms-td-qty ${c.cls} ${cls}">${q === 0 ? '·' : mobileFormat(q)}</td>`;
  }).join('');
  return `<tr class="ms-item-row">
    <td class="ms-td-name">
      <span class="ms-item-title">${mobileEscape(item.itemName)}</span>
      <span class="ms-item-code">${mobileEscape(item.itemCode)}</span>
    </td>
    ${qtyCells}
    ${cols.length > 1 ? `<td class="ms-td-tot${rowTotal < 0 ? ' is-neg' : ''}">${mobileFormat(rowTotal)}</td>` : ''}
  </tr>`;
}

function renderMobileTree(tree) {
  if (!tree.length) {
    return `<p class="ms-empty">No stocked mobile products match your filters.</p>`;
  }
  const cols = mobileBranchFilter === 'ALL'
    ? MOBILE_COLUMNS
    : MOBILE_COLUMNS.filter(c => c.key === mobileBranchFilter);
  const showTot = cols.length > 1;
  const colSpan = 1 + cols.length + (showTot ? 1 : 0);
  const colGroup = `<colgroup>
    <col>
    ${cols.map(() => '<col class="ms-col-qty">').join('')}
    ${showTot ? '<col class="ms-col-tot">' : ''}
  </colgroup>`;
  const tableHead = `<thead><tr>
    <th class="ms-th-name">Product</th>
    ${cols.map(c => `<th class="ms-th-br ${c.cls}" title="${mobileEscape(c.full)}">${mobileEscape(c.label)}</th>`).join('')}
    ${showTot ? '<th class="ms-th-tot">Tot</th>' : ''}
  </tr></thead>`;

  return tree.map(mg => {
    const branchTotals = Object.fromEntries(cols.map(c => [c.key, 0]));
    mg.subGroups.forEach(sub => {
      sub.items.forEach(item => {
        cols.forEach(c => { branchTotals[c.key] += item.quantities[c.key] || 0; });
      });
    });
    const groupUnits = cols.reduce((sum, c) => sum + branchTotals[c.key], 0);
    const bodyRows = mg.subGroups.map(sub => `
      ${sub.label
        ? `<tr class="ms-sub-row"><td colspan="${colSpan}">${mobileEscape(sub.label)}<span class="ms-sub-count">(${sub.items.length})</span></td></tr>`
        : ''}
      ${sub.items.map(item => renderMobileRow(item, cols)).join('')}
    `).join('');

    const footRow = `<tfoot><tr class="ms-total-row">
      <td class="ms-total-label">Total (${mg.totalItems})</td>
      ${cols.map(c => `<td class="${c.cls}">${branchTotals[c.key] === 0 ? '·' : mobileFormat(branchTotals[c.key])}</td>`).join('')}
      ${showTot ? `<td class="ms-td-tot">${mobileFormat(groupUnits)}</td>` : ''}
    </tr></tfoot>`;

    return `<section class="ms-group">
      <div class="ms-group-head">
        <h3 class="ms-group-title">${mobileEscape(mg.label)}</h3>
        <span class="ms-group-meta">${mg.totalItems} SKU${mg.totalItems === 1 ? '' : 's'} · ${mobileFormat(groupUnits)} pcs</span>
      </div>
      <table class="ms-table">
        ${colGroup}
        ${tableHead}
        <tbody>${bodyRows}</tbody>
        ${footRow}
      </table>
    </section>`;
  }).join('');
}

function buildMobileReportHeader(isFirst, reportDate, includeColors) {
  const subtitle = includeColors
    ? 'Mobile Stock Report · Colors Included'
    : 'Mobile Stock Report · By Model/Storage';
  if (mobileReportTheme === 'classic') {
    let h = '';
    if (isFirst) {
      h += `
        <div class="mr-doc-header">
          <div class="mr-doc-store">PRANISH STORE</div>
          <div class="mr-doc-sub">MOBILE STOCK REPORT</div>
        </div>
      `;
    }
    h += `
      <div class="mr-meta-bar">
        <div>Branches:<span class="mr-meta-val">AS · CC · BB · NR</span></div>
        <div>Date:<span class="mr-meta-val">${mobileEscape(reportDate)}</span></div>
      </div>
    `;
    return h;
  }

  if (!isFirst) {
    return `
      <div class="mr-cont-meta-bar">
        <span>PRANISH STORE — MOBILE STOCK REPORT</span>
        <span>${mobileEscape(includeColors ? 'Colors Included' : 'By Model/Storage')} &nbsp;|&nbsp; Date: ${mobileEscape(reportDate)}</span>
      </div>
    `;
  }
  return `
    <div class="mr-doc-header-wrap">
      <div class="mr-brand-accent">
        <div class="mr-doc-store">PRANISH STORE</div>
        <div class="mr-doc-sub">${mobileEscape(subtitle)}</div>
      </div>
      <div class="mr-meta-box">
        <span class="mr-meta-k">Locations</span><span class="mr-meta-v">4 Active Branches</span>
        <span class="mr-meta-k">Date</span><span class="mr-meta-v">${mobileEscape(reportDate)}</span>
      </div>
    </div>
  `;
}

function buildMobileReportSections(tree) {
  const sections = [];
  let secNum = 0;
  tree.forEach(group => {
    const isAndroid = group.key === 'android';
    const hasSubGroups = group.subGroups.some(sub => Boolean(sub.label));
    if (hasSubGroups) {
      group.subGroups.forEach(sub => {
        secNum += 1;
        const totals = Object.fromEntries(MOBILE_REPORT_COLUMNS.map(col => [col.key, 0]));
        const items = sub.items.map((item, idx) => {
          MOBILE_REPORT_COLUMNS.forEach(col => { totals[col.key] += item.quantities[col.key] || 0; });
          return { sn: idx + 1, item };
        });
        const label = sub.label || group.label;
        sections.push({
          secNum,
          groupKey: group.key,
          isAndroid,
          label: isAndroid ? label : `${group.label} · ${label}`,
          totalLabel: `${label} TOTAL`,
          totalItems: items.length,
          items,
          totals
        });
      });
    } else {
      secNum += 1;
      const totals = Object.fromEntries(MOBILE_REPORT_COLUMNS.map(col => [col.key, 0]));
      const items = [];
      let sn = 0;
      group.subGroups.forEach(sub => {
        sub.items.forEach(item => {
          sn += 1;
          MOBILE_REPORT_COLUMNS.forEach(col => { totals[col.key] += item.quantities[col.key] || 0; });
          items.push({ sn, item });
        });
      });
      sections.push({
        secNum,
        groupKey: group.key,
        isAndroid,
        label: `${group.label} STOCK`,
        totalLabel: `${group.label} TOTAL`,
        totalItems: items.length,
        items,
        totals
      });
    }
  });
  return sections;
}

function paginateMobileReport(tree) {
  const m = MOBILE_REPORT_METRICS;
  const t = m[mobileReportTheme] || m.executive;
  const sections = buildMobileReportSections(tree);
  if (!sections.length) return [{ isFirst: true, blocks: [], isEmpty: true }];

  const pages = [];
  let currentBlocks = [];
  let usedH = t.firstHeaderH;

  const flushPage = () => {
    pages.push({ isFirst: pages.length === 0, blocks: currentBlocks });
    currentBlocks = [];
    usedH = t.contHeaderH;
  };

  sections.forEach(sec => {
    const chromeH = sec.isAndroid ? m.brandHeaderH : (m.bannerH + m.headerH);
    const fullH = chromeH + (sec.items.length * m.rowH) + m.totalH + m.sectionGap;
    const freshCap = m.usableH - t.contHeaderH;

    if (usedH + fullH <= m.usableH) {
      currentBlocks.push({ ...sec, showTotal: true, chromeH, blockItems: sec.items, displayLabel: sec.label });
      usedH += fullH;
      return;
    }

    if (currentBlocks.length > 0 && fullH <= freshCap) {
      flushPage();
      currentBlocks.push({ ...sec, showTotal: true, chromeH, blockItems: sec.items, displayLabel: sec.label });
      usedH += fullH;
      return;
    }

    let offset = 0;
    while (offset < sec.items.length) {
      const rem = sec.items.length - offset;
      const avail = m.usableH - usedH - chromeH - m.sectionGap;
      const maxMore = Math.floor(avail / m.rowH);
      const maxLast = Math.floor((avail - m.totalH) / m.rowH);

      if (maxLast < 3 && currentBlocks.length > 0) {
        flushPage();
        continue;
      }

      const isLast = rem <= maxLast;
      const take = isLast ? rem : Math.max(1, maxMore);
      const chunk = sec.items.slice(offset, offset + take);
      currentBlocks.push({
        ...sec,
        displayLabel: offset === 0 ? sec.label : `${sec.label} (CONT.)`,
        blockItems: chunk,
        showTotal: isLast,
        chromeH
      });
      usedH += chromeH + (chunk.length * m.rowH) + (isLast ? m.totalH : 0) + m.sectionGap;
      offset += take;
      if (offset < sec.items.length) flushPage();
    }
  });

  if (currentBlocks.length > 0) flushPage();

  const lastPg = pages[pages.length - 1];
  let lastUsed = lastPg.isFirst ? t.firstHeaderH : t.contHeaderH;
  lastPg.blocks.forEach(b => {
    lastUsed += b.chromeH + (b.blockItems.length * m.rowH) + (b.showTotal ? m.totalH : 0) + m.sectionGap;
  });
  if (lastUsed + m.summaryH > m.usableH) {
    pages.push({ isFirst: false, blocks: [], summaryOnly: true });
  }
  return pages;
}

function applyMobileReportScale() {
  const scroll = document.getElementById('mobile-stock-report-scroll');
  const stage = document.getElementById('mobile-stock-report-print');
  if (!scroll || !stage) return;
  if (document.body.classList.contains('mobile-stock-printing')) {
    stage.style.zoom = '';
    return;
  }
  const availW = scroll.clientWidth - 16;
  if (availW <= 0) return;
  // 210mm ~= 793.7px at 96dpi
  const scale = Math.min(1, Math.max(0.32, availW / 794));
  stage.style.zoom = scale.toFixed(3);
}

function renderMobileStockReport(app, includeColors = mobileReportIncludesColors) {
  const report = document.getElementById('mobile-stock-report-print');
  if (!report) return;

  const raw = app.physicalStockProducts || app.physicalStock || [];
  let items = getMobileStock(raw);
  if (!includeColors) {
    const models = new Map();
    items.forEach(item => {
      const modelName = item.itemName.replace(/^(.*?(?:GB|TB))\s*\(.*/i, '$1').trim();
      const identity = `${item.mainGroupKey}\u0000${modelName.toLowerCase()}`;
      if (!models.has(identity)) {
        models.set(identity, { ...item, itemCode: '', itemName: modelName, quantities: Object.fromEntries(MOBILE_REPORT_COLUMNS.map(column => [column.key, 0])) });
      }
      const model = models.get(identity);
      MOBILE_REPORT_COLUMNS.forEach(column => { model.quantities[column.key] += item.quantities[column.key] || 0; });
    });
    items = [...models.values()];
  }

  const tree = groupMobileStock(items);
  const pages = paginateMobileReport(tree);
  const totalPages = pages.length;
  const tplMeta = MOBILE_REPORT_METRICS[mobileReportTheme] || MOBILE_REPORT_METRICS.executive;
  const tplClass = mobileReportTheme === 'classic' ? 'tpl-classic' : 'tpl-executive';
  const reportDate = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const firstColumnSpan = includeColors ? 3 : 2;
  const groupColumnSpan = firstColumnSpan + MOBILE_REPORT_COLUMNS.length;
  const totals = Object.fromEntries(MOBILE_REPORT_COLUMNS.map(column => [column.key, 0]));
  let productCount = 0;

  tree.forEach(group => {
    group.subGroups.forEach(sub => {
      sub.items.forEach(item => {
        productCount += 1;
        MOBILE_REPORT_COLUMNS.forEach(col => { totals[col.key] += item.quantities[col.key] || 0; });
      });
    });
  });

  const colGroup = `<colgroup>
    <col class="mr-col-sn">
    ${includeColors ? '<col class="mr-col-code">' : ''}
    <col class="${includeColors ? 'mr-col-model-code' : 'mr-col-model'}">
    ${MOBILE_REPORT_COLUMNS.map(() => '<col class="mr-col-branch">').join('')}
  </colgroup>`;
  const tableHeader = `<thead><tr>
    <th>S.N.</th>
    ${includeColors ? '<th>CODE</th>' : ''}
    <th class="mr-col-model-h">MODEL</th>
    ${MOBILE_REPORT_COLUMNS.map(col => `<th>${mobileEscape(col.label)}</th>`).join('')}
  </tr></thead>`;

  const buildBlockHtml = block => {
    const rowsHtml = block.blockItems.map(({ sn, item }) => {
      const qtyCells = MOBILE_REPORT_COLUMNS.map(col => {
        const q = item.quantities[col.key] || 0;
        return `<td class="mr-td-num">${q ? mobileFormat(q) : '<span class="mr-empty-dash">-</span>'}</td>`;
      }).join('');
      return `<tr>
        <td class="mr-td-sn">${sn}</td>
        ${includeColors ? `<td class="mr-td-code">${mobileEscape(item.itemCode)}</td>` : ''}
        <td class="mr-td-model" title="${mobileEscape(item.itemName)}">${mobileEscape(item.itemName)}</td>
        ${qtyCells}
      </tr>`;
    }).join('');

    const totalRow = block.showTotal
      ? `<tr class="mr-total-row">
          <td colspan="${firstColumnSpan}" class="mr-td-model">${mobileEscape(block.totalLabel)}</td>
          ${MOBILE_REPORT_COLUMNS.map(col => `<td class="mr-td-num">${mobileFormat(block.totals[col.key])}</td>`).join('')}
        </tr>`
      : '';

    // For Android stock: omit separate S.N./MODEL/branch header row and place branch names directly in the brand row.
    if (block.isAndroid) {
      const brandHead = `<thead><tr class="mr-brand-header-row">
        <th colspan="${firstColumnSpan}" class="mr-brand-title-cell">
          <span>${block.secNum}. ${mobileEscape(block.displayLabel)}</span>
          <span class="mr-sec-badge">${block.totalItems} SKU${block.totalItems === 1 ? '' : 's'}</span>
        </th>
        ${MOBILE_REPORT_COLUMNS.map(col => `<th class="mr-brand-branch-cell">${mobileEscape(col.label)}</th>`).join('')}
      </tr></thead>`;
      return `<div class="mr-stock-section mr-android-section">
        <table class="mobile-report-table">${colGroup}${brandHead}<tbody>${rowsHtml}${totalRow}</tbody></table>
      </div>`;
    }

    return `<div class="mr-stock-section">
      <div class="mr-section-banner">
        <span>${block.secNum}. ${mobileEscape(block.displayLabel)}</span>
        <span class="mr-sec-badge">${block.totalItems} SKU${block.totalItems === 1 ? '' : 's'}</span>
      </div>
      <table class="mobile-report-table">${colGroup}${tableHeader}<tbody>${rowsHtml}${totalRow}</tbody></table>
    </div>`;
  };

  const grandTotalHtml = productCount
    ? `<div class="mr-stock-section mr-grand-total-wrap">
        <table class="mobile-report-table">${colGroup}<tbody>
          <tr class="mr-grand-total-row">
            <td colspan="${firstColumnSpan}" class="mr-td-model">GRAND TOTAL (${productCount} MODELS)</td>
            ${MOBILE_REPORT_COLUMNS.map(col => `<td class="mr-td-num">${mobileFormat(totals[col.key])}</td>`).join('')}
          </tr>
        </tbody></table>
      </div>`
    : '';

  report.innerHTML = pages.map((pg, idx) => {
    const isLast = idx === totalPages - 1;
    const bodyContent = pg.isEmpty
      ? `<div class="mr-empty-sheet-msg">No stocked mobile, tablet, or computer products found.</div>`
      : pg.blocks.map(buildBlockHtml).join('') + (isLast ? grandTotalHtml : '');

    return `<div class="mobile-report-page ${tplClass}">
      <div class="mr-page-body">
        ${buildMobileReportHeader(pg.isFirst, reportDate, includeColors)}
        ${bodyContent}
      </div>
      <div class="mr-page-footer">
        <span class="mr-pf-left">PRANISH STORE &bull; Mobile Stock Report</span>
        <span class="mr-pf-mid">Page ${idx + 1} of ${totalPages}</span>
        <span class="mr-pf-right">${mobileEscape(tplMeta.name)}</span>
      </div>
    </div>`;
  }).join('');

  applyMobileReportScale();
}

function renderMobileStock(app) {
  const panel = document.getElementById('mobile-stock-panel');
  if (!panel) return;

  const search      = panel.querySelector('#mobile-stock-search')?.value.trim().toLowerCase() || '';
  const mainSelect  = panel.querySelector('#mobile-stock-main-group');
  const subSelect   = panel.querySelector('#mobile-stock-subgroup');
  const subWrap     = panel.querySelector('#mobile-stock-subgroup-wrap');
  const currentMain = mainSelect?.value || '';
  const currentSub  = subSelect?.value || '';

  const raw      = app.physicalStockProducts || app.physicalStock || [];
  const allItems = getMobileStock(raw);

  // Main group dropdown — only groups that actually have stock
  if (!mainSelect || !subSelect) return;
  const presentMain = new Set(allItems.map(i => i.mainGroupKey));
  mainSelect.innerHTML = `<option value="">All main groups</option>` +
    MOBILE_GROUPS.filter(g => presentMain.has(g.key))
      .map(g => `<option value="${g.key}">${g.label}</option>`).join('');
  if (MOBILE_GROUPS.some(g => g.key === currentMain)) mainSelect.value = currentMain;

  // Sub-group dropdown — only for Android & Laptop
  const showSub = SUBGROUPED_MAIN_GROUPS.has(mainSelect.value);
  const filterRow = panel.querySelector('#mobile-stock-filter-row');
  if (filterRow) filterRow.classList.toggle('has-sub', showSub);
  if (subWrap) subWrap.classList.toggle('hidden', !showSub);
  if (showSub) {
    const subsPresent = [...new Set(
      allItems.filter(i => i.mainGroupKey === mainSelect.value).map(i => i.subGroupKey)
    )].sort((a, b) => a.localeCompare(b));
    subSelect.innerHTML = `<option value="">All ${MAIN_GROUP_LABELS[mainSelect.value]} brands</option>` +
      subsPresent.map(s => `<option value="${mobileEscape(s)}">${mobileEscape(s)}</option>`).join('');
    subSelect.value = subsPresent.includes(currentSub) ? currentSub : '';
  }

  // Apply filters
  const filtered = allItems.filter(item => {
    if (mobileBranchFilter !== 'ALL' && !(item.quantities[mobileBranchFilter] > 0 || item.quantities[mobileBranchFilter] < 0)) return false;
    if (mainSelect.value && item.mainGroupKey !== mainSelect.value) return false;
    if (showSub && subSelect.value && item.subGroupKey !== subSelect.value) return false;
    if (search) {
      const hay = `${item.itemName} ${item.itemCode} ${item.mainGroupLabel} ${item.subGroupKey}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  // Render
  const tree  = groupMobileStock(filtered);
  const total = tree.reduce((s, g) => s + g.totalItems, 0);
  panel.querySelector('#mobile-stock-count').textContent =
    `${mobileFormat(total)} stocked product${total === 1 ? '' : 's'}`;
  panel.querySelector('#mobile-stock-items').innerHTML = renderMobileTree(tree);
}

// ─── Install ──────────────────────────────────────────────────────────────────
let mobileTabRetryBound = false;
function installMobileTab() {
  const root = document.querySelector('[x-data]');
  const host = document.querySelector('#mobile-stock-host');
  if (!root || !host || host.dataset.mobileTabInstalled === 'true') return;
  if (!window.Alpine || !window.Alpine.$data || !window.Alpine.$data(root)) {
    if (!mobileTabRetryBound) {
      mobileTabRetryBound = true;
      document.addEventListener('alpine:initialized', installMobileTab, { once: true });
    }
    return;
  }
  host.dataset.mobileTabInstalled = 'true';

  host.innerHTML = `
    <section id="mobile-stock-panel" class="mobile-stock-layout min-w-0 space-y-2 p-2 sm:p-3">
      <div class="flex items-center justify-between gap-2">
        <h2 class="text-sm font-extrabold text-gray-900">Mobile Stock</h2>
        <span id="mobile-stock-count" role="status" aria-live="polite" class="ds-badge ds-badge-indigo shrink-0"></span>
      </div>

      <div class="mobile-stock-view-switch" role="group" aria-label="Mobile stock view">
        <button id="mobile-stock-list-toggle" type="button" class="active" aria-pressed="true">Stock list</button>
        <button id="mobile-stock-report-toggle" type="button" aria-pressed="false">All stock report</button>
      </div>

      <div id="mobile-stock-list-view" class="space-y-2">
        <div class="ms-toolbar">
          <div id="mobile-stock-branch-strip" class="ms-branch-strip" role="group" aria-label="Filter by branch">
            <button type="button" class="ms-branch-btn is-active" data-ms-branch="ALL">All 4</button>
            ${MOBILE_COLUMNS.map(c => `<button type="button" class="ms-branch-btn ${c.cls}" data-ms-branch="${mobileEscape(c.key)}" title="${mobileEscape(c.full)}"><span class="ms-dot"></span>${mobileEscape(c.label)}</button>`).join('')}
          </div>
          <div id="mobile-stock-filter-row" class="ms-filter-row">
            <select id="mobile-stock-main-group" class="ms-control" aria-label="Filter by main group">
              <option value="">All main groups</option>
            </select>
            <div id="mobile-stock-subgroup-wrap" class="hidden">
              <select id="mobile-stock-subgroup" class="ms-control" aria-label="Filter by brand">
                <option value="">All brands</option>
              </select>
            </div>
          </div>
          <input id="mobile-stock-search" type="search"
            class="ms-control"
            placeholder="Search brand, product, or code…" aria-label="Search mobile stock">
        </div>

        <div id="mobile-stock-items" class="ms-list-wrap"></div>
      </div>

      <section id="mobile-stock-report-view" class="hidden space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3">
          <div>
            <h3 class="text-xs font-bold text-slate-800">All mobile stock · four locations</h3>
            <p class="text-[10px] text-slate-500">Remove colors to group by model/storage, or include colors to list variants separately.</p>
          </div>
          <div class="mobile-report-actions">
            <button type="button" data-color-mode="strip" class="active" aria-pressed="true">Remove colors</button>
            <button type="button" data-color-mode="include" aria-pressed="false">Include colors</button>
            <button type="button" data-report-theme="executive" class="active" aria-pressed="true">Executive Navy</button>
            <button type="button" data-report-theme="classic" aria-pressed="false">Classic</button>
            <button type="button" id="mobile-stock-print" class="print-button">Print / Save PDF</button>
          </div>
        </div>
        <div id="mobile-stock-report-scroll" class="mobile-report-scroll">
          <div id="mobile-stock-report-print" class="mobile-report-stage" aria-label="All mobile stock report"></div>
        </div>
      </section>
    </section>
  `;

  const app   = window.Alpine.$data(root);
  const panel = host.querySelector('#mobile-stock-panel');
  window.Alpine.initTree(panel);

  const listView = panel.querySelector('#mobile-stock-list-view');
  const reportView = panel.querySelector('#mobile-stock-report-view');
  const showView = view => {
    const showingReport = view === 'report';
    listView.classList.toggle('hidden', showingReport);
    reportView.classList.toggle('hidden', !showingReport);
    panel.querySelector('#mobile-stock-list-toggle').classList.toggle('active', !showingReport);
    panel.querySelector('#mobile-stock-list-toggle').setAttribute('aria-pressed', String(!showingReport));
    panel.querySelector('#mobile-stock-report-toggle').classList.toggle('active', showingReport);
    panel.querySelector('#mobile-stock-report-toggle').setAttribute('aria-pressed', String(showingReport));
    if (showingReport) requestAnimationFrame(applyMobileReportScale);
  };

  const debounce = (fn, wait = 150) => {
    let t = null;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), wait); };
  };
  panel.querySelector('#mobile-stock-list-toggle').addEventListener('click', () => showView('list'));
  panel.querySelector('#mobile-stock-report-toggle').addEventListener('click', () => showView('report'));
  panel.querySelectorAll('[data-ms-branch]').forEach(button => {
    button.addEventListener('click', () => {
      mobileBranchFilter = button.dataset.msBranch || 'ALL';
      panel.querySelectorAll('[data-ms-branch]').forEach(b => b.classList.toggle('is-active', b === button));
      renderMobileStock(app);
    });
  });
  panel.querySelector('#mobile-stock-main-group').addEventListener('change', () => renderMobileStock(app));
  panel.querySelector('#mobile-stock-subgroup').addEventListener('change',  () => renderMobileStock(app));
  panel.querySelector('#mobile-stock-search').addEventListener('input', debounce(() => renderMobileStock(app), 150));
  panel.querySelectorAll('[data-color-mode]').forEach(button => {
    button.addEventListener('click', () => {
      mobileReportIncludesColors = button.dataset.colorMode === 'include';
      panel.querySelectorAll('[data-color-mode]').forEach(option => {
        const selected = option === button;
        option.classList.toggle('active', selected);
        option.setAttribute('aria-pressed', String(selected));
      });
      renderMobileStockReport(app);
    });
  });
  panel.querySelectorAll('[data-report-theme]').forEach(button => {
    button.addEventListener('click', () => {
      mobileReportTheme = button.dataset.reportTheme === 'classic' ? 'classic' : 'executive';
      panel.querySelectorAll('[data-report-theme]').forEach(option => {
        const selected = option === button;
        option.classList.toggle('active', selected);
        option.setAttribute('aria-pressed', String(selected));
      });
      renderMobileStockReport(app);
    });
  });
  panel.querySelector('#mobile-stock-print').addEventListener('click', event => {
    const button = event.currentTarget;
    const reportEl = panel.querySelector('#mobile-stock-report-print');
    const dateStamp = new Date().toISOString().slice(0, 10);
    const filename = `mobile-stock-report-${dateStamp}.pdf`;
    const desktopPrint = () => {
      document.body.classList.add('mobile-stock-printing');
      applyMobileReportScale();
      const cleanup = () => {
        document.body.classList.remove('mobile-stock-printing');
        applyMobileReportScale();
      };
      window.addEventListener('afterprint', cleanup, { once: true });
      try {
        window.print();
      } catch (error) {
        cleanup();
        window.removeEventListener('afterprint', cleanup);
        console.error('Unable to print the mobile stock report:', error);
      }
    };
    const isMobile = window.MobilePdfPrint ? window.MobilePdfPrint.isMobileDevice() : /iPad|iPhone|iPod|Android/i.test(navigator.userAgent || '');
    if (isMobile && window.VectorPdf && typeof window.VectorPdf.exportMobileStockReport === 'function') {
      const raw = app.physicalStockProducts || app.physicalStock || [];
      let items = getMobileStock(raw);
      if (!mobileReportIncludesColors) {
        const models = new Map();
        items.forEach(item => {
          const modelName = item.itemName.replace(/^(.*?(?:GB|TB))\s*\(.*/i, '$1').trim();
          const identity = `${item.mainGroupKey}\u0000${modelName.toLowerCase()}`;
          if (!models.has(identity)) {
            models.set(identity, { ...item, itemCode: '', itemName: modelName, quantities: Object.fromEntries(MOBILE_REPORT_COLUMNS.map(column => [column.key, 0])) });
          }
          const model = models.get(identity);
          MOBILE_REPORT_COLUMNS.forEach(column => { model.quantities[column.key] += item.quantities[column.key] || 0; });
        });
        items = [...models.values()];
      }
      const tree = groupMobileStock(items);
      const reportDate = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
      window.VectorPdf.exportMobileStockReport({
        tree,
        columns: MOBILE_REPORT_COLUMNS,
        includeColors: mobileReportIncludesColors,
        theme: mobileReportTheme,
        reportDate,
        filename,
        button
      }).catch(() => desktopPrint());
      return;
    }
    if (window.MobilePdfPrint) {
      window.MobilePdfPrint.printA4Pages({
        sourceEl: reportEl,
        pageSelector: '.mobile-report-page',
        filename,
        desktopPrint,
        button
      });
    } else {
      desktopPrint();
    }
  });
  window.addEventListener('resize', debounce(applyMobileReportScale, 120));

  renderMobileStockReport(app);
  app.$watch('physicalStockProducts', () => {
    renderMobileStock(app);
    renderMobileStockReport(app);
  });
  app.$watch('activeTab', tab => {
    if (tab === 'list') {
      renderMobileStock(app);
      requestAnimationFrame(applyMobileReportScale);
    }
  });
  renderMobileStock(app);
}

if (document.readyState === 'loading')
  document.addEventListener('DOMContentLoaded', installMobileTab, { once: true });
else
  installMobileTab();
