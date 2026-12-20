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
    document.body.appendChild(host);

    if (button) button.disabled = true;
    showToast('Preparing PDF…');

    try {
      await Promise.race([
        document.fonts && document.fonts.ready,
        new Promise(resolve => setTimeout(resolve, 1500))
      ]);
      await new Promise(resolve => setTimeout(resolve, 100));

      // Render each A4 sheet individually into its own canvas and place it at exact
      // A4 coordinates (0, 0, 210, 297mm). This eliminates iOS Safari subpixel overflow
      // that creates blank even pages (2, 4, ...) and keeps canvas size safely below
      // Safari's maximum canvas memory limit on multi-page reports.
      let pdf = null;
      const baseCanvasOpts = {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff',
        scrollX: 0,
        scrollY: 0,
        windowWidth: 794
      };

      for (let idx = 0; idx < pages.length; idx++) {
        showToast(`Preparing PDF… (${idx + 1}/${pages.length})`);
        const copy = pages[idx].cloneNode(true);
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
          height: '297mm',
          overflow: 'hidden'
        });
        host.replaceChildren(copy);
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

        const worker = global.html2pdf().set({
          margin: 0,
          filename,
          image: { type: 'jpeg', quality: 0.96 },
          html2canvas: baseCanvasOpts,
          jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
        }).from(copy);

        const canvas = await worker.toCanvas().get('canvas');
        const imgData = canvas.toDataURL('image/jpeg', 0.96);

        if (!pdf) {
          if (global.jspdf && typeof global.jspdf.jsPDF === 'function') {
            pdf = new global.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
            pdf.addImage(imgData, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
          } else {
            pdf = await worker.toPdf().get('pdf');
            while (pdf.getNumberOfPages() > 1) {
              pdf.deletePage(pdf.getNumberOfPages());
            }
          }
        } else {
          pdf.addPage('a4', 'portrait');
          pdf.addImage(imgData, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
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
      if (button) button.disabled = false;
    }
  }

  global.MobilePdfPrint = { isMobileDevice, printA4Pages, showToast };
})(window);
