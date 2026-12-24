const CACHE_NAME = 'kaokhet-v1-20261224';
const ASSETS_TO_CACHE = [
    './',
    './index.html',
    './install.html',
    './style.css',
    './manifest.json',
    './icon-192.png',
    './icon-512.png',
    './splash-logo.png',
    './background-login.jpg'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS_TO_CACHE))
    );
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(
                keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
            )
        )
    );
    self.clients.claim();
});

self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') return;

    const url = new URL(event.request.url);
    const isSameOrigin = url.origin === self.location.origin;

    // ไม่ดักแคชคำขอข้าม origin (เช่น Supabase REST/Auth/Tiles)
    if (!isSameOrigin) return;

    // Navigation / HTML: Network-First เพื่อลดปัญหาติดหน้าเก่าหลัง deploy
    if (event.request.mode === 'navigate' || event.request.destination === 'document') {
        event.respondWith(
            fetch(event.request)
                .then((response) => {
                    if (response && response.ok) {
                        const copy = response.clone();
                        void caches
                            .open(CACHE_NAME)
                            .then((cache) => cache.put(event.request, copy))
                            .catch(() => { });
                    }
                    return response;
                })
                .catch(() => caches.match(event.request).then((cached) => cached || caches.match('./index.html')))
        );
        return;
    }

    // Static assets (same-origin): Stale-While-Revalidate แบบปลอดภัย
    event.respondWith(
        caches.match(event.request).then((cached) => {
            const networkFetch = fetch(event.request)
                .then((response) => {
                    if (response && response.ok) {
                        const copy = response.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
                    }
                    return response;
                })
                .catch(() => cached);

            return cached || networkFetch;
        })
    );
});