"use strict";

const CACHE_NAME = "wird-shell-v4";
const APP_FILES = [
    "./",
    "./index.html",
    "./account.html",
    "./adhkar.html",
    "./tasmee.html",
    "./style.css",
    "./account.css",
    "./logo.svg",
    "./icon-192.png",
    "./icon-512.png",
    "./app.webmanifest",
    "./quran.js",
    "./progress-sync.js",
    "./supabase-config.js",
    "./account.js",
    "./adhkar.js",
    "./tasmee.js",
    "./data/quran.js",
    "./data/tafsir-ar.muyassar.js"
];

self.addEventListener("install", (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => cache.addAll(APP_FILES))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches.keys()
            .then((cacheNames) => Promise.all(
                cacheNames
                    .filter((cacheName) => cacheName.startsWith("wird-shell-") && cacheName !== CACHE_NAME)
                    .map((cacheName) => caches.delete(cacheName))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener("fetch", (event) => {
    const request = event.request;
    if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) {
        return;
    }

    if (request.mode === "navigate") {
        event.respondWith(
            fetch(request).catch(async () => {
                const cachedPage = await caches.match(request, { ignoreSearch: true });
                if (cachedPage) {
                    return cachedPage;
                }

                return new Response(
                    "<!doctype html><html lang=\"ar\" dir=\"rtl\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>الصفحة غير متاحة</title><body><main><h1>تعذر تحميل هذه الصفحة</h1><p>تحقق من اتصال الإنترنت ثم أعد المحاولة.</p></main></body></html>",
                    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }
                );
            })
        );
        return;
    }

    event.respondWith(
        caches.match(request, { ignoreSearch: true })
            .then((cachedResponse) => {
                if (cachedResponse) {
                    return cachedResponse;
                }

                return fetch(request);
            })
    );
});
