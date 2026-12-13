/// <reference lib="webworker" />
// App-shell cache only. Financial pages and API responses are never cached,
// so nothing sensitive is left on a device; offline navigations get a small notice.
import { self } from '$app/service-worker';
import { immutable, assets } from '$app/manifest';
import { version } from '$app/env';

const CACHE = `freshcraft-${version}`;
const SHELL = [...immutable.map((f) => f.path), ...assets.map((f) => f.path)];

const OFFLINE_HTML = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Offline · FreshCraft</title>
<body style="font-family:system-ui;display:grid;place-items:center;min-height:100vh;margin:0;color:#0D2149;background:#F5F7FA">
<div style="text-align:center;padding:24px"><img src="/logo-mark.svg" width="64" height="64" alt="">
<h1 style="font-size:20px">You're offline</h1><p>FreshCraft needs a connection to your server. Try again when you're back online.</p>
<button onclick="location.reload()" style="font:inherit;padding:10px 18px;border:0;border-radius:8px;background:#3A8A2E;color:#fff">Retry</button></div>`;

self.addEventListener('install', (event) => {
	event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
			.then(() => self.clients.claim())
	);
});

self.addEventListener('fetch', (event) => {
	const req = event.request;
	if (req.method !== 'GET') return;
	const url = new URL(req.url);
	if (url.origin !== self.location.origin) return;

	if (SHELL.includes(url.pathname)) {
		event.respondWith(caches.match(url.pathname).then((hit) => hit ?? fetch(req)));
		return;
	}
	if (req.mode === 'navigate') {
		event.respondWith(
			fetch(req).catch(
				() => new Response(OFFLINE_HTML, { headers: { 'content-type': 'text/html; charset=utf-8' } })
			)
		);
	}
});
