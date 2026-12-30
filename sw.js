/* Pranish Store — Service Worker (App Shell & Static Asset Cache) */
'use strict';

const CACHE_VERSION = 'pranish-inventory-v13';
const APP_SHELL = [
  './',
  './index.html',
  './DocumentGenerator.html',
  './stockverification.html',
  './productscan.html',
  './design-system.css',
  './style.css',
  './appCore.js',
  './script.js',
  './mobileTab.js',
  './inventoryAnalytics.js',
  './physicalStockSync.js',
  './secondHandCloud.js',
  './documentsCloud.js',
  './stockStudioCloud.js',
  './vectorPdf.js',
  './mobilePdfPrint.js',
  './manifest.json',
  './Pranishicon-192.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then(cache => Promise.allSettled(APP_SHELL.map(url => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key => key !== CACHE_VERSION).map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Only cache same-origin app shell assets; never cache Supabase or Google Sheets APIs.
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/rest/v1') || url.pathname.includes('/realtime/')) return;

  // Network-first for HTML navigations so users get updates promptly with offline fallback.
  if (req.mode === 'navigate' || url.pathname.endsWith('.html')) {
    event.respondWith(
      fetch(req)
        .then(res => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_VERSION).then(cache => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req).then(cached => cached || caches.match('./index.html')))
    );
    return;
  }

  // Stale-while-revalidate for JS/CSS/JSON/icon assets.
  event.respondWith(
    caches.match(req).then(cached => {
      const network = fetch(req)
        .then(res => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_VERSION).then(cache => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
