(function (global) {
  'use strict';

  function isMobileDevice() {
    const ua = navigator.userAgent || '';
    return /iPad|iPhone|iPod|Android/i.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  function showToast(message, isError) {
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
        borderRadius: '8px',
        fontSize: '13px',
        fontWeight: '600',
        color: '#fff',
        background: '#111827',
        boxShadow: '0 8px 24px rgba(0,0,0,0.28)',
        maxWidth: '90vw',
        textAlign: 'center',
        transition: 'opacity 0.2s',
        pointerEvents: 'none'
      });
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.style.background = isError ? '#b91c1c' : '#111827';
    el.style.opacity = '1';
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => { el.style.opacity = '0'; }, 3000);
  }

  async function printA4Pages(options) {
    const {
      sourceEl,
      pageSelector,
      filename = 'report.pdf',
      desktopPrint,
      button
    } = options || {};

    if (!isMobileDevice() || typeof global.html2pdf !== 'function') {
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

    const host = document.createElement('div');
    Object.assign(host.style, {
      position: 'fixed',
      left: '0',
      top: '0',
      width: '210mm',
      background: '#ffffff',
      zIndex: '10000',
      pointerEvents: 'none',
      zoom: '1',
      transform: 'none'
    });

    const cloneWrap = document.createElement('div');
    cloneWrap.style.width = '210mm';
    cloneWrap.style.display = 'block';
    cloneWrap.style.margin = '0';
    cloneWrap.style.padding = '0';
    pages.forEach((pg, idx) => {
      const copy = pg.cloneNode(true);
      copy.style.margin = '0';
      copy.style.boxShadow = 'none';
      copy.style.zoom = '1';
      copy.style.transform = 'none';
      if (idx < pages.length - 1) {
        copy.style.pageBreakAfter = 'always';
        copy.style.breakAfter = 'page';
      } else {
        copy.style.pageBreakAfter = 'auto';
        copy.style.breakAfter = 'auto';
      }
      cloneWrap.appendChild(copy);
    });
    host.appendChild(cloneWrap);
    document.body.appendChild(host);

    if (button) button.disabled = true;
    showToast('Preparing PDF…');

    try {
      await Promise.race([
        document.fonts && document.fonts.ready,
        new Promise(resolve => setTimeout(resolve, 1500))
      ]);
      await new Promise(resolve => setTimeout(resolve, 120));

      const pdf = await global.html2pdf()
        .set({
          margin: 0,
          filename,
          image: { type: 'jpeg', quality: 0.98 },
          html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff', scrollX: 0, scrollY: 0 },
          jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
          pagebreak: { mode: ['css'] }
        })
        .from(cloneWrap)
        .toPdf()
        .get('pdf');

      // Keep exact page count matching rendered A4 sheets (avoid trailing blank page from subpixel rounding).
      while (pdf.getNumberOfPages() > pages.length) {
        pdf.deletePage(pdf.getNumberOfPages());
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
      if (button) button.disabled = false;
    }
  }

  global.MobilePdfPrint = { isMobileDevice, printA4Pages, showToast };
})(window);
