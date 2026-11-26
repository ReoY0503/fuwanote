/* Daybook：オフラインで開けるようにする */
var VERSION = "daybook-v0.1.1";
var CORE = ["./", "index.html", "styles.css", "store.js", "core.js", "notes.js", "dash.js", "drive.js", "app.js",
  "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png",
  "lib/marked.min.js", "lib/purify.min.js", "lib/highlight.min.js", "lib/jszip.min.js"];
self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(CORE); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== VERSION && k !== VERSION + "-fonts" && (k.indexOf("fuwanote-") === 0 || k.indexOf("daybook-") === 0); }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  /* Google の API・ログインは素通し */
  if (/googleapis\.com$|accounts\.google\.com$/.test(url.hostname) && !/fonts\.googleapis\.com$/.test(url.hostname)) return;
  if (url.origin === location.origin) {
    /* 自分のファイル：ネット優先、だめならキャッシュ */
    e.respondWith(fetch(req).then(function (res) {
      if (res.ok) { var copy = res.clone(); caches.open(VERSION).then(function (c) { c.put(req, copy); }); }
      return res;
    }).catch(function () {
      return caches.match(req, { ignoreSearch: true }).then(function (r) { return r || caches.match("index.html"); });
    }));
    return;
  }
  if (/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
    /* フォント：キャッシュ優先 */
    e.respondWith(caches.match(req).then(function (r) {
      return r || fetch(req).then(function (res) { var copy = res.clone(); caches.open(VERSION + "-fonts").then(function (c) { c.put(req, copy); }); return res; });
    }));
  }
});
