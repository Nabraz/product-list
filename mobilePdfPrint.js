/**
 * Pranish Store — Mobile A4 PDF Export
 * Optimized for crisp text/borders and compact file size (~400–650 KB vs 2.7 MB):
 * - Lazy-loads html2pdf.bundle.min.js (~900 KB) on demand
 * - Uses balanced 1.5x scale + JPEG 0.72 + jsPDF flate compression
 * - Forces light-mode styling and consistent fonts inside the capture host
 */
(function (global) {
  'use strict';

  const HTML2PDF_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.3/html2pdf.bundle.min.js';
  const REPORT_FONT = '"Inter", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif';

  function isMobileDevice() {
    const ua = navigator.userAgent || '';
    return /iPad|iPhone|iPod|Android/i.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  function showToast(message, isError) {
    if (global.AppUI && typeof global.AppUI.toast === 'function') {
      global.AppUI.toast(message, isError ? 'error' : 'info', isError ? 4200 : 2800);
      return;
    }
    let el = document.getElementById('mobile-pdf-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'mobile-pdf-toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      Object.assign(el.style, {
        position: 'fixed',
        left: '50%',
        bottom: '28px',
        transform: 'translateX(-50%)',
        zIndex: '100000',
        padding: '10px 16px',
        borderRadius: '10px',
        fontSize: '13px',
        fontWeight: '600',
        color: '#fff',
        background: '#0f172a',
        boxShadow: '0 8px 24px rgba(0,0,0,0.28)',
        maxWidth: '90vw',
        textAlign: 'center',
        transition: 'opacity 0.2s',
        pointerEvents: 'none'
      });
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.style.background = isError ? '#b91c1c' : '#0f172a';
    el.style.opacity = '1';
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => { el.style.opacity = '0'; }, 3000);
  }

  async function ensureHtml2Pdf() {
    if (typeof global.html2pdf === 'function') return true;
    try {
      if (global.AppCore && typeof global.AppCore.loadScript === 'function') {
        await global.AppCore.loadScript(HTML2PDF_CDN);
      } else {
        await new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = HTML2PDF_CDN;
          s.async = true;
          s.onload = resolve;
          s.onerror = reject;
          document.head.appendChild(s);
        });
      }
      return typeof global.html2pdf === 'function';
    } catch (error) {
      console.warn('Unable to lazy-load html2pdf:', error);
      return false;
    }
  }

  function sanitizeCloneForCanvas(copy) {
    Object.assign(copy.style, {
      margin: '0',
      boxShadow: 'none',
      zoom: '1',
      transform: 'none',
      pageBreakAfter: 'auto',
      breakAfter: 'auto',
      pageBreakBefore: 'auto',
      breakBefore: 'auto',
      width: '210mm',
      minHeight: '297mm',
      height: '297mm',
      overflow: 'hidden',
      background: '#ffffff',
      color: '#0f172a',
      colorScheme: 'light',
      fontFamily: REPORT_FONT,
      webkitFontSmoothing: 'antialiased'
    });

    // Prevent html2canvas clipping/border shifting on long model names & subpixel borders
    copy.querySelectorAll('td, th').forEach(cell => {
      const cs = global.getComputedStyle(cell);
      cell.style.fontFamily = cs.fontFamily && /mono/i.test(cs.fontFamily)
        ? 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
        : REPORT_FONT;
      if (cell.classList.contains('mr-td-model') || cell.classList.contains('col-model')) {
        cell.style.whiteSpace = 'normal';
        cell.style.overflow = 'visible';
        cell.style.textOverflow = 'clip';
        cell.style.wordBreak = 'break-word';
        cell.style.height = 'auto';
        cell.style.paddingTop = '2px';
        cell.style.paddingBottom = '2px';
      }
      // Normalize fractional borders to integer pixels so lines stay uniform
      ['Top', 'Right', 'Bottom', 'Left'].forEach(side => {
        const w = parseFloat(cs[`border${side}Width`]);
        if (w > 0 && w < 1) cell.style[`border${side}Width`] = '1px';
      });
    });
  }

  async function printA4Pages(options) {
    const {
      sourceEl,
      pageSelector,
      filename = 'report.pdf',
      desktopPrint,
      button
    } = options || {};

    if (!isMobileDevice()) {
      if (typeof desktopPrint === 'function') desktopPrint();
      else global.print();
      return;
    }

    if (!sourceEl) {
      showToast('Nothing to print yet.', true);
      return;
    }

    const pages = pageSelector ? [...sourceEl.querySelectorAll(pageSelector)] : [sourceEl];
    if (!pages.length) {
      showToast('Nothing to print yet.', true);
      return;
    }

    if (button) {
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
    }
    showToast('Loading PDF engine…');

    const ready = await ensureHtml2Pdf();
    if (!ready) {
      if (button) {
        button.disabled = false;
        button.removeAttribute('aria-busy');
      }
      showToast('PDF generator unavailable offline. Opening browser print…', true);
      if (typeof desktopPrint === 'function') desktopPrint();
      else global.print();
      return;
    }

    const host = document.createElement('div');
    host.setAttribute('data-theme', 'light');
    Object.assign(host.style, {
      position: 'fixed',
      left: '0',
      top: '0',
      width: '210mm',
      background: '#ffffff',
      color: '#0f172a',
      colorScheme: 'light',
      fontFamily: REPORT_FONT,
      zIndex: '10000',
      pointerEvents: 'none',
      zoom: '1',
      transform: 'none'
    });
    document.body.appendChild(host);

    try {
      await Promise.race([
        document.fonts && document.fonts.ready,
        new Promise(resolve => setTimeout(resolve, 1500))
      ]);
      await new Promise(resolve => setTimeout(resolve, 80));

      let pdf = null;
      // Balanced resolution & JPEG compression: sharp text at ~4x smaller file size than scale:2/q:0.96
      const scale = pages.length > 6 ? 1.35 : 1.5;
      const jpegQuality = pages.length > 6 ? 0.68 : 0.72;
      const baseCanvasOpts = {
        scale,
        useCORS: true,
        backgroundColor: '#ffffff',
        scrollX: 0,
        scrollY: 0,
        windowWidth: 794,
        logging: false
      };

      for (let idx = 0; idx < pages.length; idx++) {
        showToast(`Preparing PDF… (${idx + 1}/${pages.length})`);
        const copy = pages[idx].cloneNode(true);
        host.replaceChildren(copy);
        sanitizeCloneForCanvas(copy);
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

        const worker = global.html2pdf().set({
          margin: 0,
          filename,
          image: { type: 'jpeg', quality: jpegQuality },
          html2canvas: baseCanvasOpts,
          jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait', compress: true, putOnlyUsedFonts: true }
        }).from(copy);

        const canvas = await worker.toCanvas().get('canvas');
        const imgData = canvas.toDataURL('image/jpeg', jpegQuality);

        if (!pdf) {
          if (global.jspdf && typeof global.jspdf.jsPDF === 'function') {
            pdf = new global.jspdf.jsPDF({
              unit: 'mm',
              format: 'a4',
              orientation: 'portrait',
              compress: true,
              putOnlyUsedFonts: true
            });
            pdf.addImage(imgData, 'JPEG', 0, 0, 210, 297, undefined, 'MEDIUM');
          } else {
            pdf = await worker.toPdf().get('pdf');
            while (pdf.getNumberOfPages() > 1) {
              pdf.deletePage(pdf.getNumberOfPages());
            }
          }
        } else {
          pdf.addPage('a4', 'portrait');
          pdf.addImage(imgData, 'JPEG', 0, 0, 210, 297, undefined, 'MEDIUM');
        }
      }

      const blob = pdf.output('blob');
      const file = new File([blob], filename, { type: 'application/pdf' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: filename });
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }

      const a = document.createElement('a');
      const url = URL.createObjectURL(blob);
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('PDF downloaded. Open it from your downloads to print.');
    } catch (error) {
      console.error('Mobile PDF export failed:', error);
      showToast('PDF export failed. Try Share → Print in your browser.', true);
    } finally {
      host.remove();
      if (button) {
        button.disabled = false;
        button.removeAttribute('aria-busy');
      }
    }
  }

  global.MobilePdfPrint = { isMobileDevice, printA4Pages, showToast, ensureHtml2Pdf };
})(window);
