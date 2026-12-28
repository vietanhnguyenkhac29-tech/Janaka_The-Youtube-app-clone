const CACHE_NAME = "janaka-shell-v5";
const APP_SHELL = [
	"./",
	"./index.html",
	"./resources.html",
	"./css/style.css",
	"./js/youtube-api.js",
	"./js/app.js",
	"./mobile/manifest.json"
];

self.addEventListener("install", (event) => {
	event.waitUntil(
		caches.open(CACHE_NAME)
			.then((cache) => cache.addAll(APP_SHELL))
			.then(() => self.skipWaiting())
	);
});

self.addEventListener("activate", (event) => {
	event.waitUntil(
		caches.keys()
			.then((keys) => Promise.all(
				keys
					.filter((key) => key !== CACHE_NAME)
					.map((key) => caches.delete(key))
			))
			.then(() => self.clients.claim())
	);
});

self.addEventListener("fetch", (event) => {
	const requestUrl = new URL(event.request.url);

	if (event.request.method !== "GET" || requestUrl.origin !== self.location.origin) {
		return;
	}

	if (event.request.mode === "navigate") {
		event.respondWith(
			fetch(event.request)
				.then((response) => {
					const copy = response.clone();
					caches.open(CACHE_NAME).then((cache) => cache.put("./index.html", copy));
					return response;
				})
				.catch(() => caches.match("./index.html"))
		);
		return;
	}

	const isAppAsset = /\.(?:html|css|js|json|png|svg|ico)$/i.test(requestUrl.pathname);
	if (!isAppAsset) return;

	// Network-first for app assets so updates apply immediately while staying offline-ready
	event.respondWith(
		fetch(event.request)
			.then((response) => {
				if (response.ok) {
					const copy = response.clone();
					caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
				}
				return response;
			})
			.catch(() => caches.match(event.request).then((res) => res || new Response("", { status: 503 })))
	);
});
