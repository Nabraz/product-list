/**
 * Pranish Store — Direct Vector PDF Engine (jsPDF + jspdf-autotable)
 * Generates crisp, selectable, ultra-compact vector PDFs (~25–120 KB) directly
 * from data with zero html2canvas screenshots and zero iOS/Android blank pages.
 */
(function (global) {
  'use strict';

  const JSPDF_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.2/jspdf.umd.min.js';
  const AUTOTABLE_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.4/jspdf.plugin.autotable.min.js';
  const PAGE_W = 210;
  const PAGE_H = 297;
  const MARGIN_X = 12.5;
  const CONTENT_W = PAGE_W - MARGIN_X * 2;
  const FOOTER_Y = PAGE_H - 9;
  const SAFE_BOTTOM = PAGE_H - 16;

  /* ---------- Utilities ---------- */
  function toast(msg, isError) {
    if (global.AppUI && typeof global.AppUI.toast === 'function') {
      global.AppUI.toast(msg, isError ? 'error' : 'info', isError ? 4200 : 2800);
    } else if (global.MobilePdfPrint && typeof global.MobilePdfPrint.showToast === 'function') {
      global.MobilePdfPrint.showToast(msg, isError);
    }
  }

  function hexToRgb(hex) {
    const clean = String(hex || '#000000').replace('#', '');
    const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean;
    const n = parseInt(full, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  // Built-in jsPDF Helvetica uses WinAnsi encoding; normalize tricky Unicode punctuation safely.
  function pdfText(val) {
    return String(val ?? '')
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/\u2212/g, '-')
      .replace(/\u2013|\u2014/g, '-')
      .replace(/\u2026/g, '...')
      .replace(/\u00D7/g, 'x')
      .replace(/\u2022/g, '|')
      .replace(/\u00A0/g, ' ')
      .replace(/\u20B9/g, 'Rs. ');
  }

  function fmtNum(val, maxDec = 2) {
    const n = Number(val) || 0;
    return n.toLocaleString('en-IN', { maximumFractionDigits: maxDec });
  }

  function fmtMoney(val, dec = 2) {
    const n = Number(val) || 0;
    return n.toLocaleString('en-IN', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }

  function fmtMoney0(val) {
    return Math.round(Number(val) || 0).toLocaleString('en-IN');
  }

  /* ---------- Lazy Loaders ---------- */
  function loadScript(src) {
    if (global.AppCore && typeof global.AppCore.loadScript === 'function') {
      return global.AppCore.loadScript(src);
    }
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing && existing.dataset.loaded === 'true') return resolve(src);
      const s = existing || document.createElement('script');
      if (!existing) {
        s.src = src;
        s.async = true;
      }
      s.addEventListener('load', () => { s.dataset.loaded = 'true'; resolve(src); }, { once: true });
      s.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)), { once: true });
      if (!existing) document.head.appendChild(s);
    });
  }

  async function ensureJsPdf() {
    if (!(global.jspdf && typeof global.jspdf.jsPDF === 'function')) {
      await loadScript(JSPDF_CDN);
    }
    const probe = new global.jspdf.jsPDF();
    if (typeof probe.autoTable !== 'function') {
      await loadScript(AUTOTABLE_CDN);
    }
    return global.jspdf.jsPDF;
  }

  async function loadImageDataUrl(src) {
    if (!src) return null;
    try {
      const res = await fetch(src, { cache: 'force-cache' });
      if (!res.ok) return null;
      const blob = await res.blob();
      return await new Promise(resolve => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    } catch (_) {
      return null;
    }
  }

  function isMobileDevice() {
    const ua = navigator.userAgent || '';
    return /iPad|iPhone|iPod|Android/i.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  /* ---------- Shared PDF Delivery ---------- */
  async function deliverPdf(doc, filename, button, mode = 'auto') {
    const blob = doc.output('blob');
    const kb = Math.round(blob.size / 1024);

    if (mode === 'blob') {
      return { blob, sizeBytes: blob.size, kb, filename };
    }

    const shouldShare = mode !== 'download' && isMobileDevice();
    if (shouldShare) {
      const file = new File([blob], filename, { type: 'application/pdf' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: filename });
          toast(`PDF ready (${kb} KB)`, false);
          return { sizeBytes: blob.size, shared: true };
        } catch (err) {
          if (err && err.name === 'AbortError') return { sizeBytes: blob.size, aborted: true };
        }
      }
    }

    const a = document.createElement('a');
    const url = URL.createObjectURL(blob);
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    toast(`PDF downloaded (${kb} KB)`, false);
    return { sizeBytes: blob.size, downloaded: true };
  }

  function newDoc() {
    const JsPDF = global.jspdf.jsPDF;
    return new JsPDF({
      unit: 'mm',
      format: 'a4',
      orientation: 'portrait',
      compress: true,
      putOnlyUsedFonts: true
    });
  }

  function stampFooters(doc, { leftText, rightText, centerOnly }) {
    const total = doc.getNumberOfPages();
    for (let i = 1; i <= total; i++) {
      doc.setPage(i);
      if (!centerOnly) {
        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.25);
        doc.line(MARGIN_X, PAGE_H - 13, PAGE_W - MARGIN_X, PAGE_H - 13);
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(centerOnly ? 0 : 71, centerOnly ? 0 : 85, centerOnly ? 0 : 105);
      const mid = `Page ${i} of ${total}`;
      if (centerOnly) {
        doc.text(mid, PAGE_W / 2, FOOTER_Y, { align: 'center' });
      } else {
        if (leftText) doc.text(pdfText(leftText), MARGIN_X, FOOTER_Y);
        doc.text(mid, PAGE_W / 2, FOOTER_Y, { align: 'center' });
        if (rightText) doc.text(pdfText(rightText), PAGE_W - MARGIN_X, FOOTER_Y, { align: 'right' });
      }
    }
  }

  function withBusyButton(button, fn) {
    return (async () => {
      if (button) {
        button.disabled = true;
        button.setAttribute('aria-busy', 'true');
      }
      try {
        toast('Generating vector PDF...');
        await ensureJsPdf();
        return await fn();
      } catch (err) {
        console.error('Vector PDF failed:', err);
        toast('PDF generator unavailable. Opening browser print...', true);
        throw err;
      } finally {
        if (button) {
          button.disabled = false;
          button.removeAttribute('aria-busy');
        }
      }
    })();
  }

  /* ========================================================================
     1. MOBILE STOCK REPORT (All Stock Report tab in index.html / mobileTab.js)
     ======================================================================== */
  async function exportMobileStockReport(opts) {
    const {
      tree = [],
      columns = [],
      includeColors = false,
      theme = 'executive',
      reportDate = '',
      filename = 'mobile-stock-report.pdf',
      button
    } = opts || {};

    return withBusyButton(button, async () => {
      const doc = newDoc();
      const isClassic = theme === 'classic';
      const navy = [27, 54, 93];
      const primary = isClassic ? [0, 0, 0] : navy;
      const borderRgb = isClassic ? [0, 0, 0] : [203, 213, 225];
      const headBg = isClassic ? [0, 0, 0] : [230, 238, 247];
      const headTx = isClassic ? [255, 255, 255] : navy;
      const totalBg = isClassic ? [243, 244, 246] : [233, 239, 246];
      const totalTx = isClassic ? [0, 0, 0] : navy;
      const grandBg = isClassic ? [243, 244, 246] : navy;
      const grandTx = isClassic ? [0, 0, 0] : [255, 255, 255];

      const subtitle = includeColors
        ? 'MOBILE STOCK REPORT - COLORS INCLUDED'
        : 'MOBILE STOCK REPORT - BY MODEL/STORAGE';

      const drawHeader = (isFirst) => {
        if (isClassic) {
          let y = 11;
          if (isFirst) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(18);
            doc.setTextColor(0, 0, 0);
            doc.text('PRANISH STORE', PAGE_W / 2, y + 4, { align: 'center' });
            doc.setFontSize(11);
            doc.text('MOBILE STOCK REPORT', PAGE_W / 2, y + 9.5, { align: 'center' });
            y += 14;
          }
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8.5);
          doc.text('Branches: AS | CC | BB | NR', MARGIN_X, y);
          doc.text(pdfText(`Date: ${reportDate}`), PAGE_W - MARGIN_X, y, { align: 'right' });
          doc.setDrawColor(0, 0, 0);
          doc.setLineWidth(0.3);
          doc.line(MARGIN_X, y + 2, PAGE_W - MARGIN_X, y + 2);
          return y + 5.5;
        }
        // Executive Navy
        if (!isFirst) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(7.8);
          doc.setTextColor(...navy);
          doc.text('PRANISH STORE - MOBILE STOCK REPORT', MARGIN_X, 13);
          doc.text(pdfText(`${includeColors ? 'Colors Included' : 'By Model/Storage'}  |  Date: ${reportDate}`), PAGE_W - MARGIN_X, 13, { align: 'right' });
          doc.setDrawColor(...navy);
          doc.setLineWidth(0.45);
          doc.line(MARGIN_X, 15, PAGE_W - MARGIN_X, 15);
          return 19;
        }
        doc.setFillColor(...navy);
        doc.rect(MARGIN_X, 10, 1.8, 12.5, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(17);
        doc.setTextColor(...navy);
        doc.text('PRANISH STORE', MARGIN_X + 4.5, 16);
        doc.setFontSize(7.5);
        doc.setTextColor(71, 85, 105);
        doc.text(subtitle, MARGIN_X + 4.5, 21);

        // Right meta box
        const bx = PAGE_W - MARGIN_X - 62;
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.25);
        doc.roundedRect(bx, 10, 62, 12.5, 1.2, 1.2, 'FD');
        doc.setFontSize(6.6);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(...navy);
        doc.text('LOCATIONS', bx + 3, 14.5);
        doc.text('DATE', bx + 3, 19.8);
        doc.setTextColor(15, 23, 42);
        doc.setFontSize(7.6);
        doc.text('4 Active Branches', bx + 22, 14.5);
        doc.text(pdfText(reportDate), bx + 22, 19.8);

        doc.setDrawColor(...navy);
        doc.setLineWidth(0.65);
        doc.line(MARGIN_X, 25, PAGE_W - MARGIN_X, 25);
        return 29;
      };

      // Build sections identically to mobileTab.js
      const sections = [];
      let secNum = 0;
      tree.forEach(group => {
        const isAndroid = group.key === 'android';
        const hasSub = group.subGroups.some(s => Boolean(s.label));
        if (hasSub) {
          group.subGroups.forEach(sub => {
            secNum++;
            const totals = Object.fromEntries(columns.map(c => [c.key, 0]));
            const items = sub.items.map((item, idx) => {
              columns.forEach(c => { totals[c.key] += item.quantities[c.key] || 0; });
              return { sn: idx + 1, item };
            });
            const label = sub.label || group.label;
            sections.push({ secNum, isAndroid, label: isAndroid ? label : `${group.label} | ${label}`, totalLabel: `${label} TOTAL`, items, totals });
          });
        } else {
          secNum++;
          const totals = Object.fromEntries(columns.map(c => [c.key, 0]));
          const items = [];
          let sn = 0;
          group.subGroups.forEach(sub => sub.items.forEach(item => {
            sn++;
            columns.forEach(c => { totals[c.key] += item.quantities[c.key] || 0; });
            items.push({ sn, item });
          }));
          sections.push({ secNum, isAndroid, label: `${group.label} STOCK`, totalLabel: `${group.label} TOTAL`, items, totals });
        }
      });

      let y = drawHeader(true);
      const colWidths = includeColors
        ? [11, 19.5, 65.5, ...columns.map(() => 22.25)]
        : [11, 85, ...columns.map(() => 22.25)];
      const columnStyles = includeColors
        ? {
            0: { cellWidth: colWidths[0], halign: 'center', fontStyle: 'bold' },
            1: { cellWidth: colWidths[1], halign: 'center', font: 'courier', fontSize: 6.8, textColor: [71, 85, 105] },
            2: { cellWidth: colWidths[2], halign: 'left' }
          }
        : {
            0: { cellWidth: colWidths[0], halign: 'center', fontStyle: 'bold' },
            1: { cellWidth: colWidths[1], halign: 'left' }
          };
      const offsetCol = includeColors ? 3 : 2;
      columns.forEach((_, idx) => { columnStyles[offsetCol + idx] = { cellWidth: colWidths[offsetCol + idx], halign: 'center' }; });

      const grandTotals = Object.fromEntries(columns.map(c => [c.key, 0]));
      let grandCount = 0;

      if (!sections.length) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        doc.setTextColor(100, 116, 139);
        doc.text('No stocked mobile, tablet, or computer products found.', PAGE_W / 2, y + 40, { align: 'center' });
      } else {
        sections.forEach(sec => {
          grandCount += sec.items.length;
          columns.forEach(c => { grandTotals[c.key] += sec.totals[c.key]; });

          // Keep small sections together on the next page if there isn't room for header + 2 rows
          if (y + 24 > SAFE_BOTTOM) {
            doc.addPage('a4', 'portrait');
            y = drawHeader(false);
          }

          const head = sec.isAndroid
            ? [[
                { content: pdfText(`${sec.secNum}. ${sec.label.toUpperCase()}${isClassic ? '' : `   (${sec.items.length} SKUs)`}`), colSpan: offsetCol, styles: { halign: 'left', fillColor: primary, textColor: [255, 255, 255], fontSize: 7.8 } },
                ...columns.map(c => ({ content: pdfText(c.label), styles: { halign: 'center', fillColor: primary, textColor: [255, 255, 255], fontSize: 7.3 } }))
              ]]
            : [[
                'S.N.',
                ...(includeColors ? ['CODE'] : []),
                { content: 'MODEL', styles: { halign: 'left' } },
                ...columns.map(c => pdfText(c.label))
              ]];

          if (!sec.isAndroid) {
            doc.setFillColor(...primary);
            doc.rect(MARGIN_X, y, CONTENT_W, 5.2, 'F');
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(7.6);
            doc.setTextColor(255, 255, 255);
            doc.text(pdfText(`${sec.secNum}. ${sec.label.toUpperCase()}`), MARGIN_X + 2.5, y + 3.6);
            if (!isClassic) {
              doc.setFontSize(6.6);
              doc.text(`${sec.items.length} SKUs`, PAGE_W - MARGIN_X - 2.5, y + 3.6, { align: 'right' });
            }
            y += 5.2;
          }

          const body = sec.items.map(({ sn, item }) => [
            String(sn),
            ...(includeColors ? [pdfText(item.itemCode)] : []),
            pdfText(item.itemName),
            ...columns.map(c => {
              const q = item.quantities[c.key] || 0;
              return q ? fmtNum(q) : '-';
            })
          ]);
          body.push([
            { content: pdfText(sec.totalLabel.toUpperCase()), colSpan: offsetCol, styles: { halign: 'left', fontStyle: 'bold', fillColor: totalBg, textColor: totalTx } },
            ...columns.map(c => ({ content: fmtNum(sec.totals[c.key]), styles: { halign: 'center', fontStyle: 'bold', fillColor: totalBg, textColor: totalTx } }))
          ]);

          doc.autoTable({
            startY: y,
            margin: { left: MARGIN_X, right: MARGIN_X, top: isClassic ? 18 : 20, bottom: 16 },
            head,
            body,
            theme: 'grid',
            columnStyles,
            styles: {
              font: 'helvetica',
              fontSize: 7.4,
              cellPadding: { top: 1.0, right: 1.2, bottom: 1.0, left: 1.4 },
              lineColor: borderRgb,
              lineWidth: 0.2,
              textColor: [15, 23, 42],
              valign: 'middle',
              overflow: 'linebreak'
            },
            headStyles: {
              fillColor: headBg,
              textColor: headTx,
              fontStyle: 'bold',
              fontSize: 7.1,
              lineColor: isClassic ? [0, 0, 0] : [148, 163, 184],
              lineWidth: 0.22
            },
            alternateRowStyles: isClassic ? {} : { fillColor: [248, 250, 252] },
            didDrawPage: data => {
              if (data.pageNumber > 1) {
                drawHeader(false);
              }
            }
          });
          y = doc.lastAutoTable.finalY + 4;
        });

        // Grand total bar
        if (grandCount > 0) {
          if (y + 10 > SAFE_BOTTOM) {
            doc.addPage('a4', 'portrait');
            y = drawHeader(false);
          }
          doc.autoTable({
            startY: y,
            margin: { left: MARGIN_X, right: MARGIN_X, bottom: 16 },
            body: [[
              { content: `GRAND TOTAL (${grandCount} MODELS)`, colSpan: offsetCol, styles: { halign: 'left', fontStyle: 'bold', fillColor: grandBg, textColor: grandTx } },
              ...columns.map(c => ({ content: fmtNum(grandTotals[c.key]), styles: { halign: 'center', fontStyle: 'bold', fillColor: grandBg, textColor: grandTx } }))
            ]],
            columnStyles,
            theme: 'grid',
            styles: { font: 'helvetica', fontSize: 7.8, cellPadding: 1.6, lineColor: primary, lineWidth: 0.3 }
          });
        }
      }

      stampFooters(doc, {
        leftText: isClassic ? '' : 'PRANISH STORE | Mobile Stock Report',
        rightText: isClassic ? '' : (isClassic ? 'Classic Excel' : 'Executive Navy'),
        centerOnly: isClassic
      });

      return deliverPdf(doc, filename, button);
    });
  }

  /* ========================================================================
     2. STOCK VERIFICATION STUDIO (stockverification.html)
     ======================================================================== */
  async function exportStockVerification(opts) {
    const {
      state,
      dept,
      groups = [],
      getVisibleItems,
      getStockRecord,
      computeClosing,
      hasVal,
      filename = 'stock-verification.pdf',
      button,
      mode = 'auto'
    } = opts || {};

    return withBusyButton(button, async () => {
      const doc = newDoc();
      const tpl = state.designTemplate || 'executive';
      const density = state.density || 'compact';
      const palettes = {
        classic:   { accent: [0, 0, 0],       headBg: [0, 0, 0],       headTx: [255, 255, 255], border: [0, 0, 0],       totalBg: [243, 244, 246], totalTx: [0, 0, 0],       zebra: null,             name: 'Classic Excel' },
        executive: { accent: [27, 54, 93],    headBg: [230, 238, 247], headTx: [27, 54, 93],    border: [203, 213, 225], totalBg: [233, 239, 246], totalTx: [27, 54, 93],    zebra: [248, 250, 252],  name: 'Executive Navy' },
        minimal:   { accent: [17, 24, 39],    headBg: [241, 245, 249], headTx: [17, 24, 39],    border: [209, 213, 219], totalBg: [243, 244, 246], totalTx: [17, 24, 39],    zebra: null,             name: 'Minimalist Modern' },
        emerald:   { accent: [6, 95, 70],     headBg: [236, 253, 245], headTx: [6, 95, 70],     border: [167, 196, 181], totalBg: [209, 250, 229], totalTx: [6, 95, 70],     zebra: [244, 251, 248],  name: 'Emerald Audit' }
      };
      const pal = palettes[tpl] || palettes.executive;
      // Match HTML preview DENSITY_CONFIG (1px = 0.2646mm at 96dpi) so PDF page count & breaks match preview.
      const densitySpec = density === 'roomy'
        ? { padV: 1.1, fSize: 8.1, minRowH: 6.1, headH: 6.2, bannerH: 6.2, secGap: 3.1 }
        : density === 'standard'
          ? { padV: 0.85, fSize: 7.7, minRowH: 5.3, headH: 5.5, bannerH: 5.8, secGap: 2.8 }
          : { padV: 0.55, fSize: 7.3, minRowH: 4.35, headH: 4.75, bannerH: 5.4, secGap: 2.3 };
      const { padV, fSize, minRowH, headH, bannerH, secGap } = densitySpec;

      const drawHeader = (isFirst) => {
        const br = pdfText((dept && (dept.branch || dept.name)) || '');
        const dt = pdfText((dept && dept.date) || '');
        if (!isFirst) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(7.6);
          doc.setTextColor(...pal.accent);
          doc.text(pdfText(`${state.storeName} - ${state.docTitle}`), MARGIN_X, 11.5);
          doc.text(pdfText(`Branch: ${br}  |  Date: ${dt}`), PAGE_W - MARGIN_X, 11.5, { align: 'right' });
          doc.setDrawColor(...pal.accent);
          doc.setLineWidth(0.4);
          doc.line(MARGIN_X, 13.5, PAGE_W - MARGIN_X, 13.5);
          return 17;
        }
        if (tpl === 'classic') {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(17);
          doc.setTextColor(0, 0, 0);
          doc.text(pdfText(state.storeName), PAGE_W / 2, 13.5, { align: 'center' });
          doc.setFontSize(10.5);
          doc.text(pdfText(state.docTitle), PAGE_W / 2, 19, { align: 'center' });
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8.8);
          doc.text(pdfText(`Branch: ${br || '________________'}`), MARGIN_X, 24.5);
          doc.text(pdfText(`Date: ${dt || '____________'}`), PAGE_W - MARGIN_X, 24.5, { align: 'right' });
          return 27.5;
        }
        doc.setFillColor(...pal.accent);
        doc.rect(MARGIN_X, 8.5, 1.8, 12, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(16);
        doc.setTextColor(...pal.accent);
        doc.text(pdfText(state.storeName), MARGIN_X + 4.5, 14.2);
        doc.setFontSize(7.4);
        doc.setTextColor(71, 85, 105);
        doc.text(pdfText(state.docTitle), MARGIN_X + 4.5, 19);

        const bx = PAGE_W - MARGIN_X - 66;
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(...pal.border);
        doc.setLineWidth(0.25);
        doc.roundedRect(bx, 8.5, 66, 12, 1.2, 1.2, 'FD');
        doc.setFontSize(6.6);
        doc.setTextColor(...pal.accent);
        doc.text('BRANCH', bx + 3, 13);
        doc.text('DATE', bx + 3, 18.2);
        doc.setTextColor(15, 23, 42);
        doc.setFontSize(7.8);
        doc.text(br || '____________', bx + 18, 13);
        doc.text(dt || '____________', bx + 18, 18.2);

        doc.setDrawColor(...pal.accent);
        doc.setLineWidth(0.6);
        doc.line(MARGIN_X, 22.8, PAGE_W - MARGIN_X, 22.8);
        return 26;
      };

      let y = drawHeader(true);
      const colWidths = [10, 81, 14, 14, 14, 14, 38]; // Total 185mm = CONTENT_W
      const contTopY = 17;
      const maxPageContentH = SAFE_BOTTOM - contTopY;
      const approxRowH = minRowH;
      const activeGroups = groups.filter(g => g && getVisibleItems(g, dept.id).length > 0);

      if (!activeGroups.length) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        doc.setTextColor(100, 116, 139);
        doc.text('No visible items in this department.', PAGE_W / 2, y + 40, { align: 'center' });
      } else {
        activeGroups.forEach((grp, gIdx) => {
          const items = getVisibleItems(grp, dept.id);
          // Estimate wrapped lines conservatively so sections never orphan their TOTAL row.
          let estRowsH = 0;
          items.forEach(it => {
            const labelLen = String(it.model || '').length + (it.status === 'discontinued' ? 8 : 0);
            const lines = Math.max(1, Math.ceil(labelLen / 52));
            estRowsH += lines > 1 ? approxRowH + (lines - 1) * 3.1 : approxRowH;
          });
          const estTotalH = bannerH + headH + estRowsH + approxRowH + 1.5;
          const availH = SAFE_BOTTOM - y;
          // Move whole group to next page if it fits cleanly there instead of splitting / orphaning TOTAL.
          if ((estTotalH > availH && estTotalH <= maxPageContentH) || y + bannerH + headH + approxRowH * 2 > SAFE_BOTTOM) {
            doc.addPage('a4', 'portrait');
            y = drawHeader(false);
          }

          // Section banner
          doc.setFillColor(...pal.accent);
          doc.rect(MARGIN_X, y, CONTENT_W, bannerH, 'F');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(7.6);
          doc.setTextColor(255, 255, 255);
          doc.text(pdfText(`${gIdx + 1}. ${String(grp.title || '').toUpperCase()}`), MARGIN_X + 2.5, y + 3.6);
          if (tpl !== 'classic') {
            doc.setFontSize(6.6);
            doc.text(`${items.length} SKUs`, PAGE_W - MARGIN_X - 2.5, y + 3.6, { align: 'right' });
          }
          y += bannerH;

          let sumOp = 0, sumIn = 0, sumOut = 0, sumCl = 0;
          let anyOp = false, anyIn = false, anyOut = false, anyCl = false;

          const body = items.map((it, idx) => {
            const rec = getStockRecord(dept.id, it.id);
            const cl = computeClosing(rec);
            if (hasVal(rec.op)) { sumOp += Number(rec.op); anyOp = true; }
            if (hasVal(rec.inQty)) { sumIn += Number(rec.inQty); anyIn = true; }
            if (hasVal(rec.outQty)) { sumOut += Number(rec.outQty); anyOut = true; }
            if (cl !== '') { sumCl += cl; anyCl = true; }
            const disc = it.status === 'discontinued' ? ' [DISC.]' : '';
            return [
              String(idx + 1),
              pdfText(it.model + disc),
              pdfText(rec.op),
              pdfText(rec.inQty),
              pdfText(rec.outQty),
              cl === '' ? '' : String(cl),
              pdfText(it.mrp || '')
            ];
          });

          body.push([
            { content: '', styles: { fillColor: pal.totalBg } },
            { content: 'TOTAL', styles: { fontStyle: 'bold', halign: 'left', fillColor: pal.totalBg, textColor: pal.totalTx } },
            { content: anyOp ? String(sumOp) : '', styles: { fontStyle: 'bold', halign: 'center', fillColor: pal.totalBg, textColor: pal.totalTx } },
            { content: anyIn ? String(sumIn) : '', styles: { fontStyle: 'bold', halign: 'center', fillColor: pal.totalBg, textColor: pal.totalTx } },
            { content: anyOut ? String(sumOut) : '', styles: { fontStyle: 'bold', halign: 'center', fillColor: pal.totalBg, textColor: pal.totalTx } },
            { content: anyCl ? String(sumCl) : '', styles: { fontStyle: 'bold', halign: 'center', fillColor: pal.totalBg, textColor: pal.totalTx } },
            { content: '', styles: { fillColor: pal.totalBg } }
          ]);

          doc.autoTable({
            startY: y,
            margin: { left: MARGIN_X, right: MARGIN_X, top: 17, bottom: 15 },
            head: [['S.N.', { content: 'MODEL', styles: { halign: 'left' } }, 'OP.', 'IN', 'OUT', 'CL.', 'MRP']],
            body,
            theme: 'grid',
            rowPageBreak: 'avoid',
            showHead: 'everyPage',
            columnStyles: {
              0: { cellWidth: colWidths[0], halign: 'center', fontStyle: 'bold' },
              1: { cellWidth: colWidths[1], halign: 'left' },
              2: { cellWidth: colWidths[2], halign: 'center' },
              3: { cellWidth: colWidths[3], halign: 'center' },
              4: { cellWidth: colWidths[4], halign: 'center' },
              5: { cellWidth: colWidths[5], halign: 'center', fontStyle: 'bold' },
              6: { cellWidth: colWidths[6], halign: 'center' }
            },
            styles: {
              font: 'helvetica',
              fontSize: fSize,
              minCellHeight: minRowH,
              cellPadding: { top: padV, right: 1.1, bottom: padV, left: 1.3 },
              lineColor: pal.border,
              lineWidth: 0.2,
              textColor: [15, 23, 42],
              valign: 'middle',
              overflow: 'linebreak'
            },
            headStyles: {
              fillColor: pal.headBg,
              textColor: pal.headTx,
              fontStyle: 'bold',
              fontSize: fSize - 0.2,
              minCellHeight: headH,
              cellPadding: { top: padV, right: 1.0, bottom: padV, left: 1.2 },
              halign: 'center',
              lineColor: pal.border,
              lineWidth: 0.2
            },
            alternateRowStyles: pal.zebra ? { fillColor: pal.zebra } : {},
            didDrawCell: data => {
              const { cell, section, row } = data;
              // Crisp horizontal rule under header row & above/below TOTAL row; clean light outer edges.
              if (section === 'head') {
                doc.setDrawColor(...pal.accent);
                doc.setLineWidth(0.32);
                doc.line(cell.x, cell.y + cell.height, cell.x + cell.width, cell.y + cell.height);
              }
              if (section === 'body' && row.index === body.length - 1) {
                doc.setDrawColor(...pal.accent);
                doc.setLineWidth(0.28);
                doc.line(cell.x, cell.y, cell.x + cell.width, cell.y);
                doc.line(cell.x, cell.y + cell.height, cell.x + cell.width, cell.y + cell.height);
              }
            },
            didDrawPage: data => {
              if (data.pageNumber > 1) drawHeader(false);
            }
          });
          y = doc.lastAutoTable.finalY + secGap;
        });
      }

      if (state.showSignatures) {
        if (y + 20 > SAFE_BOTTOM) {
          doc.addPage('a4', 'portrait');
          y = drawHeader(false);
        }
        const sy = Math.max(y + 12, PAGE_H - 30);
        const labels = ['Counted By', 'Verified By', 'Store Manager'];
        const step = CONTENT_W / 3;
        doc.setDrawColor(51, 65, 85);
        doc.setLineWidth(0.3);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(71, 85, 105);
        labels.forEach((lbl, idx) => {
          const cx = MARGIN_X + step * idx + step / 2;
          doc.line(cx - 22, sy, cx + 22, sy);
          doc.text(lbl, cx, sy + 4, { align: 'center' });
        });
      }

      stampFooters(doc, {
        leftText: tpl === 'classic' ? '' : `${state.storeName} | ${state.docTitle}`,
        rightText: tpl === 'classic' ? '' : pal.name,
        centerOnly: tpl === 'classic'
      });

      return deliverPdf(doc, filename, button, mode);
    });
  }

  /* ========================================================================
     3. DOCUMENT GENERATOR (Receipt, Quotation, Samsung EMI)
     ======================================================================== */
  async function exportDocument(opts) {
    const {
      tab,
      data = {},
      branch = 'City Center',
      prefs = {},
      quoteCalc,
      emiCalc,
      fdate = x => x || '-',
      addDaysDate = () => '',
      words = x => String(x || ''),
      formatStorage = x => x || '-',
      filename = 'document.pdf',
      button
    } = opts || {};

    return withBusyButton(button, async () => {
      const doc = newDoc();
      const themes = {
        navy:  { acc: [22, 45, 80],  soft: [239, 244, 251], border: [197, 212, 232], ink: [15, 31, 56] },
        royal: { acc: [29, 78, 216], soft: [239, 246, 255], border: [191, 219, 254], ink: [30, 58, 138] },
        mono:  { acc: [17, 24, 39],  soft: [243, 244, 246], border: [209, 213, 219], ink: [17, 24, 39] }
      };
      const th = themes[prefs.theme] || themes.navy;
      const logoData = prefs.showLogo ? await loadImageDataUrl('Pranishicon-192.png') : null;

      const drawExecHeader = (badge, isCont = false) => {
        // Top accent strip
        doc.setFillColor(...th.acc);
        doc.rect(0, 0, PAGE_W, 3.2, 'F');

        let lx = MARGIN_X;
        if (logoData) {
          try {
            doc.addImage(logoData, 'PNG', MARGIN_X, 9.5, 13, 13);
            lx += 16;
          } catch (_) {}
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(15);
        doc.setTextColor(...th.acc);
        doc.text('Pranish Apple Store', lx, 14.5);
        doc.setFontSize(8.3);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(71, 85, 105);
        doc.text('and Service Centre Pvt. Ltd.', lx, 18.8);
        doc.setFontSize(7.4);
        doc.text(pdfText(`${branch} | Phone: 9708080830 | Pranishstorejawalakhel@gmail.com`), lx, 22.5);

        // Badge pill on right
        doc.setFillColor(...th.acc);
        doc.roundedRect(PAGE_W - MARGIN_X - 48, 9.5, 48, 7.2, 1.4, 1.4, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(255, 255, 255);
        doc.text(pdfText(badge), PAGE_W - MARGIN_X - 24, 14.4, { align: 'center' });

        doc.setFontSize(7.5);
        doc.setTextColor(15, 23, 42);
        doc.text(pdfText(`No: ${data.voucher || '-'}`), PAGE_W - MARGIN_X, 20.5, { align: 'right' });
        doc.setFont('helvetica', 'normal');
        doc.text(pdfText(`Date: ${fdate(data.date)}`), PAGE_W - MARGIN_X, 24.2, { align: 'right' });
        const validUntil = !isCont && data.validity ? addDaysDate(data.date, data.validity) : '';
        if (validUntil) {
          doc.text(pdfText(`Valid Until: ${validUntil}`), PAGE_W - MARGIN_X, 27.9, { align: 'right' });
        }

        const lineY = validUntil ? 30.5 : 27.5;
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.35);
        doc.line(MARGIN_X, lineY, PAGE_W - MARGIN_X, lineY);
        return lineY + 4;
      };

      const drawCustomerCard = (y) => {
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(219, 228, 238);
        doc.setLineWidth(0.25);
        doc.roundedRect(MARGIN_X, y, CONTENT_W, 18.5, 1.8, 1.8, 'FD');
        doc.setFillColor(...th.acc);
        doc.rect(MARGIN_X, y, 1.4, 18.5, 'F');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.6);
        doc.setTextColor(...th.acc);
        doc.text('BILL / PREPARED FOR', MARGIN_X + 4.5, y + 4.5);
        doc.text('PAN / VAT: 619884275', PAGE_W - MARGIN_X - 4, y + 4.5, { align: 'right' });

        doc.setFontSize(9.5);
        doc.setTextColor(15, 23, 42);
        doc.text(pdfText(data.name || '-'), MARGIN_X + 4.5, y + 10);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.8);
        doc.setTextColor(71, 85, 105);
        const addrLine = [data.address, data.contact ? `Ph: ${data.contact}` : '', data.pan ? `PAN: ${data.pan}` : ''].filter(Boolean).join('  |  ');
        doc.text(pdfText(addrLine || '-'), MARGIN_X + 4.5, y + 15);
        return y + 23;
      };

      const drawWordsBox = (y, label, amtVal, width = CONTENT_W, x = MARGIN_X) => {
        const wText = pdfText(words(amtVal));
        const wrapped = doc.splitTextToSize(wText, width - 8);
        const h = Math.max(12, 7.5 + wrapped.length * 3.8);
        doc.setFillColor(...th.soft);
        doc.setDrawColor(...th.border);
        doc.setLineWidth(0.25);
        doc.roundedRect(x, y, width, h, 1.6, 1.6, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.5);
        doc.setTextColor(100, 116, 139);
        doc.text(label.toUpperCase(), x + 4, y + 4.4);
        doc.setFontSize(8.1);
        doc.setTextColor(...th.ink);
        doc.text(wrapped, x + 4, y + 8.6);
        return h;
      };

      const drawFooterBlock = (y, termsText, roleLabel) => {
        const blockY = Math.max(y, PAGE_H - 44);
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.3);
        doc.line(MARGIN_X, blockY, PAGE_W - MARGIN_X, blockY);

        const termsLines = String(termsText || '').split('\n').map(s => s.trim()).filter(Boolean);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        doc.setTextColor(...th.acc);
        doc.text('TERMS & CONDITIONS', MARGIN_X, blockY + 4.8);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.1);
        doc.setTextColor(71, 85, 105);
        let ty = blockY + 8.6;
        termsLines.slice(0, 5).forEach(line => {
          const wrapped = doc.splitTextToSize(pdfText(`- ${line}`), 102);
          doc.text(wrapped, MARGIN_X, ty);
          ty += wrapped.length * 3.4;
        });

        // Signatures
        const sigY = blockY + 20;
        doc.setDrawColor(51, 65, 85);
        doc.setLineWidth(0.3);
        doc.line(PAGE_W - MARGIN_X - 72, sigY, PAGE_W - MARGIN_X - 39, sigY);
        doc.line(PAGE_W - MARGIN_X - 33, sigY, PAGE_W - MARGIN_X, sigY);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.6);
        doc.setTextColor(100, 116, 139);
        doc.text('CUSTOMER', PAGE_W - MARGIN_X - 55.5, sigY + 3.5, { align: 'center' });
        doc.text(roleLabel.toUpperCase(), PAGE_W - MARGIN_X - 16.5, sigY + 3.5, { align: 'center' });
        doc.setFontSize(7.9);
        doc.setTextColor(15, 23, 42);
        doc.text(pdfText(data.staff || '-'), PAGE_W - MARGIN_X - 16.5, sigY + 7.4, { align: 'center' });
      };

      /* ----- PAYMENT RECEIPT ----- */
      if (tab === 'receipt') {
        let y = drawExecHeader('PAYMENT RECEIPT');
        y = drawCustomerCard(y);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.4);
        doc.setTextColor(51, 65, 85);
        doc.text(pdfText(`Received with thanks from ${data.name || '-'} the payment detailed below at ${branch} branch:`), MARGIN_X, y + 2);
        y += 8;

        // Description box + Amount card
        const descW = 109;
        const amtW = CONTENT_W - descW - 6;
        doc.setFillColor(...th.acc);
        doc.rect(MARGIN_X, y, descW, 6.5, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.2);
        doc.setTextColor(255, 255, 255);
        doc.text('PAYMENT DESCRIPTION', MARGIN_X + 3.5, y + 4.4);
        doc.setDrawColor(219, 228, 238);
        doc.setLineWidth(0.25);
        doc.rect(MARGIN_X, y + 6.5, descW, 25.5);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.2);
        doc.setTextColor(15, 23, 42);
        doc.text(doc.splitTextToSize(pdfText(data.receiptfor || '-'), descW - 7), MARGIN_X + 3.5, y + 12.5);

        const ax = MARGIN_X + descW + 6;
        doc.setFillColor(...th.soft);
        doc.setDrawColor(...th.acc);
        doc.setLineWidth(0.45);
        doc.roundedRect(ax, y, amtW, 32, 1.8, 1.8, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        doc.setTextColor(...th.acc);
        doc.text('AMOUNT RECEIVED (NPR)', ax + amtW / 2, y + 9.5, { align: 'center' });
        doc.setFontSize(17);
        doc.setTextColor(15, 23, 42);
        doc.text(`Rs. ${fmtMoney(data.amount)}/-`, ax + amtW / 2, y + 19, { align: 'center' });
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(71, 85, 105);
        doc.text('Inclusive of applicable taxes', ax + amtW / 2, y + 25.5, { align: 'center' });
        y += 38;

        doc.autoTable({
          startY: y,
          margin: { left: MARGIN_X, right: MARGIN_X },
          body: [
            ['Receipt Number', pdfText(data.voucher || '-')],
            ['Branch Location', pdfText(branch)],
            ['Date Issued', pdfText(fdate(data.date))],
            ['Received By', pdfText(data.staff || '-')]
          ],
          theme: 'grid',
          columnStyles: {
            0: { cellWidth: 68, fontStyle: 'bold', fillColor: [248, 250, 252], textColor: [71, 85, 105] },
            1: { cellWidth: CONTENT_W - 68, textColor: [15, 23, 42] }
          },
          styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 2.8, lineColor: [219, 228, 238], lineWidth: 0.25 }
        });
        y = doc.lastAutoTable.finalY + 6;
        y += drawWordsBox(y, 'Amount in Words', data.amount) + 6;

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.4);
        doc.setTextColor(100, 116, 139);
        doc.text('This is an official payment acknowledgement issued by Pranish Apple Store and Service Centre Pvt. Ltd.', PAGE_W / 2, y + 3, { align: 'center' });

        drawFooterBlock(y + 12, data.terms || 'Please retain this receipt for future warranty or settlement reference.', 'Received By');
        stampFooters(doc, { leftText: `Pranish Apple Store | ${branch} | 9708080830`, rightText: 'Official Payment Receipt' });
        return deliverPdf(doc, filename, button);
      }

      /* ----- QUOTATION (Full-height invoice frame, NO horizontal row borders!) ----- */
      if (tab === 'quotation') {
        const items = Array.isArray(data.items) ? data.items : [];
        const calc = quoteCalc ? quoteCalc(data) : { subtotal: 0, discount: 0, taxable: 0, vat: 0, grand: 0 };
        let y = drawExecHeader('QUOTATION');
        y = drawCustomerCard(y);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.2);
        doc.setTextColor(51, 65, 85);
        const subj = data.subject
          ? `Subject: ${data.subject} - Please find our detailed quotation below.`
          : 'Thank you for your inquiry. We are pleased to submit our quotation for the following items:';
        doc.text(pdfText(subj), MARGIN_X, y + 2);
        const tableStartY = y + 6;

        const body = items.map((it, i) => {
          const amt = (Number(it.qty) || 0) * (Number(it.rate) || 0);
          return [String(i + 1), pdfText(it.description || '-'), fmtNum(it.qty), fmtMoney(it.rate), fmtMoney(amt)];
        });

        // Draw crisp invoice-style table with vertical borders only and generous row padding
        const colW = [12, 95, 16, 29, 33]; // sum 185mm
        const totalsReserveY = PAGE_H - 76;

        doc.autoTable({
          startY: tableStartY,
          margin: { left: MARGIN_X, right: MARGIN_X, top: 34, bottom: 74 },
          head: [['S.N.', { content: 'ITEM DESCRIPTION', styles: { halign: 'left' } }, 'QTY', { content: 'RATE (RS.)', styles: { halign: 'right' } }, { content: 'AMOUNT (RS.)', styles: { halign: 'right' } }]],
          body,
          theme: 'plain',
          columnStyles: {
            0: { cellWidth: colW[0], halign: 'center' },
            1: { cellWidth: colW[1], halign: 'left' },
            2: { cellWidth: colW[2], halign: 'center' },
            3: { cellWidth: colW[3], halign: 'right' },
            4: { cellWidth: colW[4], halign: 'right', fontStyle: 'bold' }
          },
          styles: {
            font: 'helvetica',
            fontSize: 8.6,
            cellPadding: { top: 3.4, right: 2.8, bottom: 3.0, left: 2.8 },
            textColor: [15, 23, 42],
            valign: 'top',
            overflow: 'linebreak'
          },
          headStyles: {
            fillColor: th.acc,
            textColor: [255, 255, 255],
            fontStyle: 'bold',
            fontSize: 7.4,
            halign: 'center',
            cellPadding: { top: 2.6, right: 2.6, bottom: 2.6, left: 2.6 }
          },
          didDrawPage: d => {
            if (d.pageNumber > 1) {
              drawExecHeader('QUOTATION (CONT.)', true);
            }
          }
        });

        // Draw continuous vertical invoice borders from header down to totalsReserveY on EVERY page
        const totalPages = doc.getNumberOfPages();
        for (let p = 1; p <= totalPages; p++) {
          doc.setPage(p);
          const topY = p === 1 ? tableStartY : 34;
          const bottomY = p === totalPages ? Math.max(doc.lastAutoTable.finalY + 4, totalsReserveY) : PAGE_H - 18;
          doc.setDrawColor(219, 228, 238);
          doc.setLineWidth(0.28);
          doc.rect(MARGIN_X, topY, CONTENT_W, bottomY - topY);
          let vx = MARGIN_X;
          for (let ci = 0; ci < colW.length - 1; ci++) {
            vx += colW[ci];
            doc.line(vx, topY + 7.2, vx, bottomY);
          }
        }

        // Totals + Words on last page (push cleanly to a new page if rows nearly filled the sheet)
        doc.setPage(totalPages);
        let totY = Math.max(doc.lastAutoTable.finalY + 6, totalsReserveY + 3);
        if (totY + 46 > PAGE_H - 12) {
          doc.addPage('a4', 'portrait');
          drawExecHeader('QUOTATION (CONT.)', true);
          totY = 38;
        }
        const totBoxW = 72;
        const wordsW = CONTENT_W - totBoxW - 6;
        drawWordsBox(totY, 'Amount in Words', calc.grand, wordsW, MARGIN_X);

        const tx = MARGIN_X + wordsW + 6;
        const lines = [];
        if (calc.discount > 0 || prefs.showVatBreakdown) lines.push(['Subtotal', `Rs. ${fmtMoney(calc.subtotal)}`, false]);
        if (calc.discount > 0) lines.push(['Discount', `- Rs. ${fmtMoney(calc.discount)}`, false]);
        if (prefs.showVatBreakdown) {
          lines.push(['Taxable Amount', `Rs. ${fmtMoney(calc.taxable)}`, false]);
          lines.push(['VAT (13%)', `Rs. ${fmtMoney(calc.vat)}`, false]);
        }
        lines.push(['TOTAL (NPR)', `Rs. ${fmtMoney(calc.grand)}/-`, true]);

        doc.autoTable({
          startY: totY,
          margin: { left: tx, right: MARGIN_X },
          tableWidth: totBoxW,
          body: lines.map(([k, v, bold]) => bold
            ? [{ content: k, styles: { fontStyle: 'bold', fillColor: th.acc, textColor: [255, 255, 255], fontSize: 8.6 } }, { content: v, styles: { halign: 'right', fontStyle: 'bold', fillColor: th.acc, textColor: [255, 255, 255], fontSize: 8.6 } }]
            : [{ content: k, styles: { textColor: [71, 85, 105] } }, { content: v, styles: { halign: 'right', fontStyle: 'bold', textColor: [15, 23, 42] } }]),
          theme: 'grid',
          styles: { font: 'helvetica', fontSize: 8, cellPadding: 2.2, lineColor: [219, 228, 238], lineWidth: 0.25 }
        });

        drawFooterBlock(Math.max(totY + 28, doc.lastAutoTable.finalY + 5), data.terms, 'Prepared By');
        stampFooters(doc, { leftText: `Pranish Apple Store | ${branch} | 9708080830`, rightText: 'Thank you for your business' });
        return deliverPdf(doc, filename, button);
      }

      /* ----- SAMSUNG EMI QUOTATION ----- */
      const c = emiCalc ? emiCalc(data) : { cost: 0, discount: 0, total: 0, dpPct: 0, dp: 0, loan: 0, tenure: 0, annualRate: 0, monthly: 0 };
      const brandLbl = String(data.brand || '').trim() || 'Samsung Mobile';
      const lenderLbl = String(data.lender || '').trim() || 'Hulas Finserv Hire Purchase Ltd.';
      let y = drawExecHeader('EMI QUOTATION');
      y = drawCustomerCard(y);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(51, 65, 85);
      doc.text(pdfText(`Dear Sir/Madam, we are pleased to provide the ${brandLbl} EMI financing quotation below:`), MARGIN_X, y + 2);
      y += 6.5;

      // Device spec card
      doc.setFillColor(...th.acc);
      doc.rect(MARGIN_X, y, CONTENT_W, 6.2, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(255, 255, 255);
      doc.text('DEVICE SPECIFICATION', MARGIN_X + 3.5, y + 4.3);
      doc.text(pdfText(brandLbl.toUpperCase()), PAGE_W - MARGIN_X - 3.5, y + 4.3, { align: 'right' });
      doc.setDrawColor(219, 228, 238);
      doc.setLineWidth(0.25);
      doc.rect(MARGIN_X, y + 6.2, CONTENT_W, 14);
      const cellW = CONTENT_W / 3;
      const specItems = [
        ['MODEL NAME', data.model || '-'],
        ['STORAGE', formatStorage(data.storage) || '-'],
        ['IMEI NUMBER', data.imei || '-']
      ];
      specItems.forEach(([k, v], idx) => {
        const sx = MARGIN_X + cellW * idx;
        if (idx > 0) doc.line(sx, y + 6.2, sx, y + 20.2);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.2);
        doc.setTextColor(100, 116, 139);
        doc.text(k, sx + 3.5, y + 10.6);
        doc.setFont(idx === 2 ? 'courier' : 'helvetica', 'bold');
        doc.setFontSize(8.6);
        doc.setTextColor(15, 23, 42);
        doc.text(pdfText(v), sx + 3.5, y + 16);
      });
      y += 24.5;

      // 4-KPI financing strip
      const gap = 3;
      const kw = (CONTENT_W - gap * 3) / 4;
      const kpis = [
        { k: 'NET PRICE', v: `Rs. ${fmtMoney0(c.total)}`, s: 'Incl. 13% VAT', hero: false },
        { k: 'DOWN PAYMENT', v: `Rs. ${fmtMoney0(c.dp)}`, s: `${c.dpPct}% upfront`, hero: false },
        { k: 'LOAN AMOUNT', v: `Rs. ${fmtMoney0(c.loan)}`, s: 'Financed principal', hero: true },
        { k: prefs.showMonthlyEst && c.tenure > 0 ? 'EST. MONTHLY' : 'TENURE', v: prefs.showMonthlyEst && c.tenure > 0 ? `Rs. ${fmtMoney0(c.monthly)}` : (c.tenure ? `${c.tenure} Mo.` : '-'), s: c.tenure ? `${c.tenure} Months${c.annualRate > 0 ? ` @ ${c.annualRate}%` : ' | 0%'}` : 'Not specified', hero: false }
      ];
      kpis.forEach((kp, idx) => {
        const kx = MARGIN_X + (kw + gap) * idx;
        doc.setFillColor(...(kp.hero ? th.acc : [248, 250, 252]));
        doc.setDrawColor(...(kp.hero ? th.acc : [219, 228, 238]));
        doc.setLineWidth(0.28);
        doc.roundedRect(kx, y, kw, 19, 1.6, 1.6, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.2);
        doc.setTextColor(...(kp.hero ? [219, 234, 254] : [100, 116, 139]));
        doc.text(kp.k, kx + 3.2, y + 5.2);
        doc.setFontSize(10.8);
        doc.setTextColor(...(kp.hero ? [255, 255, 255] : [15, 23, 42]));
        doc.text(pdfText(kp.v), kx + 3.2, y + 11.8);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.6);
        doc.setTextColor(...(kp.hero ? [226, 232, 240] : [71, 85, 105]));
        doc.text(pdfText(kp.s), kx + 3.2, y + 16.2);
      });
      y += 24;

      // Financing breakdown table
      doc.setFillColor(...th.acc);
      doc.rect(MARGIN_X, y, CONTENT_W, 6.2, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(255, 255, 255);
      doc.text('FINANCING BREAKDOWN', MARGIN_X + 3.5, y + 4.3);
      doc.text('NPR (INCLUSIVE OF VAT)', PAGE_W - MARGIN_X - 3.5, y + 4.3, { align: 'right' });

      const emiRows = [
        ['MRP / Cost Price', `Rs. ${fmtMoney(c.cost)}`],
        ['Discount', c.discount > 0 ? `- Rs. ${fmtMoney(c.discount)}` : 'Rs. 0.00'],
        [{ content: 'Net Total Amount (Incl. 13% VAT)', styles: { fontStyle: 'bold', fillColor: [248, 250, 252] } }, { content: `Rs. ${fmtMoney(c.total)}`, styles: { fontStyle: 'bold', halign: 'right', fillColor: [248, 250, 252] } }],
        [`Down Payment (${c.dpPct}%)`, `Rs. ${fmtMoney(c.dp)}`],
        [{ content: 'Total Loan / Financed Amount', styles: { fontStyle: 'bold', fillColor: th.soft, textColor: th.ink } }, { content: `Rs. ${fmtMoney(c.loan)}/-`, styles: { fontStyle: 'bold', halign: 'right', fillColor: th.soft, textColor: th.ink } }],
        ['Financing Tenure', c.tenure ? `${c.tenure} Months` : '-']
      ];
      if (prefs.showMonthlyEst && c.tenure > 0) {
        emiRows.push([`Estimated Monthly Installment${c.annualRate > 0 ? ` (${c.annualRate}% p.a.)` : ' (Zero-Cost)'}`, `Rs. ${fmtMoney(c.monthly)} / mo`]);
      }
      emiRows.push(['Financier / Lender', pdfText(lenderLbl)]);

      doc.autoTable({
        startY: y + 6.2,
        margin: { left: MARGIN_X, right: MARGIN_X },
        body: emiRows,
        theme: 'grid',
        columnStyles: { 0: { cellWidth: 112 }, 1: { cellWidth: CONTENT_W - 112, halign: 'right', fontStyle: 'bold' } },
        styles: { font: 'helvetica', fontSize: 8.6, cellPadding: 2.8, lineColor: [219, 228, 238], lineWidth: 0.25, textColor: [15, 23, 42] }
      });

      y = doc.lastAutoTable.finalY + 6;
      y += drawWordsBox(y, 'Loan Amount in Words', c.loan) + 6;

      drawFooterBlock(y, data.terms, 'Prepared By');
      stampFooters(doc, { leftText: `Pranish Apple Store | ${branch} | 9708080830`, rightText: `${brandLbl} EMI Quotation` });
      return deliverPdf(doc, filename, button);
    });
  }

  global.VectorPdf = {
    ensureJsPdf,
    exportMobileStockReport,
    exportStockVerification,
    exportDocument
  };
})(window);
