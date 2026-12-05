/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

const CACHE_NAME = 'gruuv-cache-v1';
const ASSETS_TO_CACHE = [
  '/',
  '/index.html',
  '/gruuv_logo.png',
  '/gruuv_pwa_icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS_TO_CACHE);
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cache) => {
          if (cache !== CACHE_NAME) {
            return caches.delete(cache);
          }
        })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Bypass WebSocket connections (Nostr relays)
  if (event.request.url.startsWith('ws:') || event.request.url.startsWith('wss:')) {
    return;
  }

  // Bypass audio/video files (Blossom servers, CDN URLs, or destination hints) to prevent filling cache and breaking range requests
  if (
    event.request.destination === 'audio' ||
    event.request.destination === 'video' ||
    event.request.url.includes('.mp3') || 
    event.request.url.includes('.wav') || 
    event.request.url.includes('.flac') ||
    event.request.url.includes('.ogg') ||
    event.request.url.includes('.m4a') ||
    event.request.url.includes('.opus')
  ) {
    return;
  }

  // Bypass external APIs and development server HMR requests
  if (
    (url.hostname === 'localhost' && url.port === '3000' && event.request.url.includes('@vite')) ||
    event.request.url.includes('hot-update')
  ) {
    return;
  }

  // Network-first for other requests, falling back to cache if offline
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        // Cache successful static asset responses of local origin
        if (
          response.status === 200 && 
          (event.request.method === 'GET') && 
          (url.origin === self.location.origin)
        ) {
          const responseClone = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseClone);
          });
        }
        return response;
      })
      .catch(() => {
        return caches.match(event.request).then((cachedResponse) => {
          if (cachedResponse) {
            return cachedResponse;
          }
          // If navigating to page, fallback to root/index.html
          if (event.request.mode === 'navigate') {
            return caches.match('/');
          }
        });
      })
  );
});
