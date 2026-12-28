# Pranish Store — Inventory & Document Management Suite

Production-oriented static PWA for multi-branch retail inventory, second-hand device tracking, document generation, A4 stock verification sheets, and barcode/QR stock inspection.

## Modules

| File | Purpose |
| :--- | :--- |
| `index.html` + `script.js` | Inventory Manager: Second Hand DB CRUD, Mobile Stock tab, Metrics & Summary dashboards |
| `DocumentGenerator.html` | Receipts, Quotations, and Samsung EMI Quotes with branch-scoped numbering, Nepali BS dates, Excel import, and A4 PDF output |
| `stockverification.html` | Physical Stock Verification Studio with multi-department templates, 4 print themes, Auto-Fit pagination, and Supabase Realtime sync |
| `productscan.html` | Camera Barcode/QR Stock Inspector with smart rear camera selection, zoom/AF, and manual code/description search |
| `design-system.css` | Shared design tokens (`--ds-*`), 4px spacing scale, WCAG-compliant focus rings, `16px` mobile inputs, `prefers-reduced-motion`, and component state variants |
| `appCore.js` | Shared Supabase client factory, `withTimeout`/`withRetry`, safe `localStorage` wrapper, accessible `AppUI` (`toast`, `confirm`, `setButtonLoading`, offline banner), lazy script loader, and Service Worker registration |
| `sw.js` | App-shell Service Worker (network-first HTML, stale-while-revalidate local assets; bypasses Supabase & Google Sheets) |
| `physicalStockSync.js` | Google Sheets JSONP sync with single canonical `localStorage` cache key, quota recovery, timeout, and retry |
| `secondHandCloud.js` | Supabase CRUD + Realtime for `second_hand_devices` with bounds validation |
| `documentsCloud.js` | Supabase CRUD + Realtime for `generated_documents` |
| `stockStudioCloud.js` | Supabase sync for `stock_studio_state` with `flushPending()` and conflict protection |
| `mobilePdfPrint.js` | Lazy-loads `html2pdf.bundle.min.js` on demand for mobile A4 PDF export (prevents ~900 KB initial load cost) |
| `inventoryAnalytics.js` | Pure analytics engine computing KPIs, warehouse breakdown, alerts, data quality checks, and O(N) category×warehouse heatmap |
| `supabase-schema.sql` | Idempotent SQL schema with CHECK constraints, indexes, hardened trigger `search_path`, and Auth RLS migration template |

## Production Security Checklist

1. Run [`supabase-schema.sql`](supabase-schema.sql) in Supabase Dashboard → SQL Editor to apply CHECK constraints, indexes, and trigger hardening.
2. Before exposing the app publicly, enable **Supabase Auth** and apply the commented Auth-locked RLS migration template at the bottom of `supabase-schema.sql` so anonymous users cannot read or mutate store data.
3. Optional asset optimization: compress `Pranishicon-512.png` (currently ~883 KB) to <60 KB WebP/PNG for faster PWA installation.

## Local Verification

Serve locally (required for ES modules & Service Worker):

```bash
npx serve .
```

Then verify syntax across all JS modules:

```bash
node --check appCore.js
node --check documentsCloud.js
node --check secondHandCloud.js
node --check stockStudioCloud.js
node --check physicalStockSync.js
node --check mobilePdfPrint.js
node --check script.js
node --check mobileTab.js
node --check sw.js
```
