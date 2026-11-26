/* Daybook：端末内の保存（IndexedDB）
   notes: {id,title,body,tags,links,folder,pinned,daily,by,created_at,updated_at,deleted,synced_upd,file_id}
   hist:  {id,note_id,title,body,at}
   files: {id,name,type,blob,created_at,file_id}
   kv:    {k,v} */
(function () {
  "use strict";
  var DB_NAME = "fuwanote", DB_VER = 1;
  var dbp = null, cache = {}, ready = null, listeners = [];
  var chan = null;
  try { chan = new BroadcastChannel("fuwanote"); } catch (e) {}

  function open() {
    if (dbp) return dbp;
    dbp = new Promise(function (res, rej) {
      var r = indexedDB.open(DB_NAME, DB_VER);
      r.onupgradeneeded = function () {
        var db = r.result;
        if (!db.objectStoreNames.contains("notes")) db.createObjectStore("notes", { keyPath: "id" });
        if (!db.objectStoreNames.contains("hist")) db.createObjectStore("hist", { keyPath: "id" }).createIndex("note_id", "note_id");
        if (!db.objectStoreNames.contains("files")) db.createObjectStore("files", { keyPath: "id" });
        if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv", { keyPath: "k" });
      };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
    return dbp;
  }
  function tx(store, mode, fn) {
    return open().then(function (db) {
      return new Promise(function (res, rej) {
        var t = db.transaction(store, mode), s = t.objectStore(store), out;
        out = fn(s);
        t.oncomplete = function () { res(out && out.result !== undefined ? out.result : out); };
        t.onerror = function () { rej(t.error); };
        t.onabort = function () { rej(t.error); };
      });
    });
  }
  function getAll(store) {
    return open().then(function (db) {
      return new Promise(function (res, rej) {
        var r = db.transaction(store).objectStore(store).getAll();
        r.onsuccess = function () { res(r.result || []); };
        r.onerror = function () { rej(r.error); };
      });
    });
  }
  function emit(ids, source) {
    listeners.forEach(function (fn) { try { fn(ids, source); } catch (e) { console.error(e); } });
  }
  function reload() {
    return getAll("notes").then(function (rows) {
      cache = {};
      rows.forEach(function (n) { cache[n.id] = n; });
    });
  }
  if (chan) chan.onmessage = function (ev) {
    var d = ev.data || {};
    if (d.type === "notes") reload().then(function () { emit(d.ids || [], "other"); });
    if (d.type === "kv") emit([], "kv:" + d.k);
  };

  var Store = {
    init: function () {
      if (!ready) ready = reload().then(function () {
        if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
      });
      return ready;
    },
    on: function (fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (f) { return f !== fn; }); }; },
    /* 削除済みを除いたノート */
    notes: function () { return Object.keys(cache).map(function (k) { return cache[k]; }).filter(function (n) { return !n.deleted; }); },
    rawNotes: function () { return Object.keys(cache).map(function (k) { return cache[k]; }); },
    get: function (id) { var n = cache[id]; return n && !n.deleted ? n : null; },
    raw: function (id) { return cache[id] || null; },
    /* 保存（source: "me" | "sync"） */
    put: function (note, source) {
      var n = Object.assign({}, note);
      cache[n.id] = n;
      return tx("notes", "readwrite", function (s) { s.put(n); }).then(function () {
        emit([n.id], source || "me");
        if (chan) chan.postMessage({ type: "notes", ids: [n.id] });
        return n;
      });
    },
    putMany: function (list, source) {
      if (!list.length) return Promise.resolve();
      list.forEach(function (n) { cache[n.id] = Object.assign({}, n); });
      return tx("notes", "readwrite", function (s) { list.forEach(function (n) { s.put(cache[n.id]); }); }).then(function () {
        var ids = list.map(function (n) { return n.id; });
        emit(ids, source || "me");
        if (chan) chan.postMessage({ type: "notes", ids: ids });
      });
    },
    /* 完全に消す（同期済みの削除印を片付けるとき） */
    purge: function (id) {
      delete cache[id];
      return tx("notes", "readwrite", function (s) { s.delete(id); }).then(function () {
        emit([id], "sync");
        if (chan) chan.postMessage({ type: "notes", ids: [id] });
      });
    },
    addHist: function (note) {
      var row = { id: note.id + "__" + Date.now().toString(36), note_id: note.id, title: note.title || "", body: note.body || "", at: new Date().toISOString() };
      return tx("hist", "readwrite", function (s) { s.put(row); });
    },
    hist: function (noteId) {
      return open().then(function (db) {
        return new Promise(function (res, rej) {
          var r = db.transaction("hist").objectStore("hist").index("note_id").getAll(noteId);
          r.onsuccess = function () { res((r.result || []).sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); }).slice(0, 60)); };
          r.onerror = function () { rej(r.error); };
        });
      });
    },
    /* 添付（画像） */
    putFile: function (row) { return tx("files", "readwrite", function (s) { s.put(row); }).then(function () { return row; }); },
    getFile: function (id) { return tx("files", "readonly", function (s) { return s.get(id); }); },
    files: function () { return getAll("files"); },
    /* 設定など */
    kvGet: function (k, dflt) {
      return tx("kv", "readonly", function (s) { return s.get(k); }).then(function (r) { return r ? r.v : dflt; });
    },
    kvSet: function (k, v) {
      return tx("kv", "readwrite", function (s) { s.put({ k: k, v: v }); }).then(function () {
        if (chan) chan.postMessage({ type: "kv", k: k });
      });
    },
    /* すべて消す（設定画面から） */
    wipe: function () {
      return open().then(function (db) {
        return new Promise(function (res, rej) {
          var t = db.transaction(["notes", "hist", "files", "kv"], "readwrite");
          ["notes", "hist", "files", "kv"].forEach(function (n) { t.objectStore(n).clear(); });
          t.oncomplete = function () { cache = {}; emit([], "me"); if (chan) chan.postMessage({ type: "notes", ids: [] }); res(); };
          t.onerror = function () { rej(t.error); };
        });
      });
    }
  };
  window.Store = Store;
})();
