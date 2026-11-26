/* Daybook：Google ドライブ同期と Google カレンダー（任意）
   - ログインは Google Identity Services（トークン方式）
   - 権限は drive.file（このアプリが作ったファイルだけ）と、任意で calendar.readonly
   - ドライブの「Daybook」フォルダに、ノート 1 件 = .md 1 ファイルで保存
   - appProperties: nid（ノート ID）, upd（更新日時）, del（削除済みなら "1"）, aid（画像の ID） */
(function () {
  "use strict";
  var C = window.C, Store = window.Store, $ = C.$;
  var API = "https://www.googleapis.com/drive/v3";
  var UP = "https://www.googleapis.com/upload/drive/v3";
  var CAL = "https://www.googleapis.com/calendar/v3";
  var S_DRIVE = "https://www.googleapis.com/auth/drive.file";
  var S_CAL = "https://www.googleapis.com/auth/calendar.readonly";
  var FOLDER_NAME = "Daybook";

  var G = {
    clientId: "", wantCal: false, connected: false,
    token: null, exp: 0, scope: "",
    folderId: null, syncing: false, again: false, timer: null, calTimer: null,
    lastSync: null, state: "local", remoteAtt: {}, tokenClient: null, pending: null
  };

  function ls(k, v) {
    try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; }
  }
  function loadToken() {
    try {
      var t = JSON.parse(ls("fn-g-token") || "null");
      if (t && t.exp > Date.now() + 60000) { G.token = t.t; G.exp = t.exp; G.scope = t.scope || ""; }
    } catch (e) {}
  }
  function saveToken() { ls("fn-g-token", G.token ? JSON.stringify({ t: G.token, exp: G.exp, scope: G.scope }) : null); }
  function tokenOK() { return !!G.token && G.exp > Date.now() + 30000; }
  function hasCalScope() { return G.scope.indexOf(S_CAL) >= 0; }

  /* ---------- 状態表示 ---------- */
  function setState(state, detail) {
    G.state = state;
    var chip = $("sync-chip"), label;
    var t = G.lastSync ? C.fTime.format(G.lastSync) : "";
    switch (state) {
      case "local": label = "端末内に保存"; break;
      case "syncing": label = "同期中…"; break;
      case "ok": label = "同期済み " + t; break;
      case "offline": label = "オフライン（あとで同期）"; break;
      case "auth": label = "再接続が必要"; break;
      case "error": label = "同期エラー"; break;
      default: label = state;
    }
    chip.textContent = label;
    chip.className = "sync-chip st-" + state;
    chip.title = detail || label;
    var ss = $("sync-state"); if (ss) ss.textContent = G.connected ? label : "未接続";
    var sd = $("sync-detail"); if (sd) sd.textContent = detail || (G.connected ? (G.lastSync ? "最後の同期：" + C.fShort.format(G.lastSync) + " " + t : "") : "接続すると、この端末のノートがドライブにも保存されます。");
    $("btn-connect").textContent = G.connected ? (state === "auth" ? "再接続" : "接続し直す") : "Google に接続";
    $("btn-sync-now").hidden = !G.connected;
    $("btn-disconnect").hidden = !G.connected;
  }

  /* ---------- ログイン ---------- */
  function loadGIS() {
    if (window.google && window.google.accounts && window.google.accounts.oauth2) return Promise.resolve();
    return C.loadScript("https://accounts.google.com/gsi/client");
  }
  function scopes() { return S_DRIVE + (G.wantCal ? " " + S_CAL : ""); }
  /* ボタンなどユーザー操作から呼ぶ（ポップアップが出るため） */
  function signIn(forceConsent) {
    if (!G.clientId) { C.toast("先にクライアント ID を入れてください"); return Promise.reject(new Error("no client")); }
    return loadGIS().then(function () {
      return new Promise(function (res, rej) {
        G.tokenClient = window.google.accounts.oauth2.initTokenClient({
          client_id: G.clientId,
          scope: scopes(),
          callback: function (r) {
            if (r && r.access_token) {
              if (!window.google.accounts.oauth2.hasGrantedAllScopes(r, S_DRIVE)) { rej(new Error("ドライブの許可がありませんでした")); return; }
              G.token = r.access_token; G.exp = Date.now() + (Number(r.expires_in) || 3600) * 1000; G.scope = r.scope || "";
              saveToken(); res();
            } else rej(new Error((r && r.error) || "ログインできませんでした"));
          },
          error_callback: function (e) { rej(new Error((e && (e.message || e.type)) || "ログインがキャンセルされました")); }
        });
        G.tokenClient.requestAccessToken({ prompt: forceConsent ? "consent" : "" });
      });
    });
  }

  /* ---------- 通信 ---------- */
  function http(method, url, body, headers, as) {
    if (!tokenOK()) return Promise.reject({ code: "auth" });
    var h = Object.assign({ Authorization: "Bearer " + G.token }, headers || {});
    return fetch(url, { method: method, headers: h, body: body }).then(function (r) {
      if (r.status === 401) { G.token = null; saveToken(); throw { code: "auth" }; }
      if (r.status === 403 || r.status === 429) return r.text().then(function (t) { throw { code: /rate|quota/i.test(t) ? "rate" : "forbidden", status: r.status, text: t }; });
      if (!r.ok) return r.text().then(function (t) { throw { code: "http", status: r.status, text: t }; });
      if (as === "blob") return r.blob();
      if (as === "text") return r.text();
      if (r.status === 204) return null;
      return r.json();
    }, function () { throw { code: "offline" }; });
  }
  function qs(o) { return Object.keys(o).map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(o[k]); }).join("&"); }
  function multipart(meta, content, type) {
    var b = "fn" + Math.random().toString(36).slice(2);
    var blob = new Blob([
      "--" + b + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + JSON.stringify(meta) + "\r\n",
      "--" + b + "\r\nContent-Type: " + (type || "text/markdown; charset=UTF-8") + "\r\n\r\n",
      content,
      "\r\n--" + b + "--"
    ]);
    return { body: blob, type: "multipart/related; boundary=" + b };
  }
  function createFile(meta, content, type) {
    var m = multipart(meta, content, type);
    return http("POST", UP + "/files?uploadType=multipart&fields=id,appProperties", m.body, { "Content-Type": m.type });
  }
  function updateFile(id, meta, content, type) {
    var m = multipart(meta, content, type);
    return http("PATCH", UP + "/files/" + id + "?uploadType=multipart&fields=id,appProperties", m.body, { "Content-Type": m.type });
  }

  function ensureFolder() {
    if (G.folderId) return Promise.resolve(G.folderId);
    var saved = ls("fn-g-folder");
    var check = saved ? http("GET", API + "/files/" + saved + "?fields=id,trashed").then(function (f) { return f && !f.trashed ? f.id : null; }, function (e) { if (e.code === "http" && e.status === 404) return null; throw e; }) : Promise.resolve(null);
    return check.then(function (id) {
      if (id) return id;
      var q = "mimeType='application/vnd.google-apps.folder' and appProperties has { key='fuwanote' and value='root' } and trashed=false";
      return http("GET", API + "/files?" + qs({ q: q, fields: "files(id,name)", spaces: "drive" })).then(function (r) {
        if (r.files && r.files.length) return r.files[0].id;
        return http("POST", API + "/files?fields=id", JSON.stringify({ name: FOLDER_NAME, mimeType: "application/vnd.google-apps.folder", appProperties: { fuwanote: "root" } }), { "Content-Type": "application/json" }).then(function (f) { return f.id; });
      });
    }).then(function (id) { G.folderId = id; ls("fn-g-folder", id); return id; });
  }
  function listAll(folderId) {
    var out = [];
    function page(token) {
      var p = { q: "'" + folderId + "' in parents and trashed=false", fields: "nextPageToken,files(id,name,modifiedTime,appProperties)", pageSize: 1000, spaces: "drive" };
      if (token) p.pageToken = token;
      return http("GET", API + "/files?" + qs(p)).then(function (r) {
        out = out.concat(r.files || []);
        return r.nextPageToken ? page(r.nextPageToken) : out;
      });
    }
    return page(null);
  }

  /* ---------- 同期の本体 ---------- */
  function fileName(n) { return n.deleted ? "_削除済み_" + n.id + ".md" : C.safeName(C.titleOf(n)) + ".md"; }
  function push(n, remote) {
    var meta = { name: fileName(n), mimeType: "text/markdown", appProperties: { nid: n.id, upd: n.updated_at, del: n.deleted ? "1" : "0" } };
    var content = n.deleted ? "---\nid: " + n.id + "\ndeleted: true\n---\n" : C.toFile(n);
    var p = remote ? updateFile(remote.id, meta, content) : createFile(Object.assign({ parents: [G.folderId] }, meta), content);
    return p.then(function (f) {
      var cur = Store.raw(n.id);
      /* 送っている間に書き換わっていたら、印だけ付けて次回また送る */
      var row = Object.assign({}, cur || n, { file_id: f.id, synced_upd: n.updated_at });
      return Store.put(row, "sync");
    });
  }
  function rowFromRemote(id, meta, remote, upd) {
    return {
      id: id, title: meta.title || remote.name.replace(/\.md$/, ""), body: meta.body || "",
      tags: C.tagsOf(meta.body), links: C.linksOf(meta.body),
      folder: meta.folder || "", pinned: meta.pinned === true, daily: meta.daily || null, by: meta.by || "me",
      created_at: meta.created || upd, updated_at: upd, deleted: false,
      file_id: remote.id, synced_upd: upd
    };
  }
  function pull(local, remote) {
    var upd = remote.appProperties.upd;
    if (remote.appProperties.del === "1") {
      if (!local) return Promise.resolve();
      return Store.put(Object.assign({}, local, { deleted: true, updated_at: upd, synced_upd: upd, file_id: remote.id }), "sync");
    }
    return http("GET", API + "/files/" + remote.id + "?alt=media", null, null, "text").then(function (text) {
      var meta = C.fromFile(text);
      var cur = local ? Store.raw(local.id) : null;
      if (cur && local && cur.updated_at !== local.updated_at) return; /* 取ってくる間に手元で編集された：次回に回す */
      if (local && !local.deleted && (local.body !== (meta.body || "") || local.title !== meta.title)) Store.addHist(local).catch(function () {});
      return Store.put(rowFromRemote(remote.appProperties.nid, meta, remote, upd), "sync");
    });
  }
  function conflict(local, remote) {
    var rupd = remote.appProperties.upd;
    if (remote.appProperties.del === "1" && local.deleted) return Store.put(Object.assign({}, local, { synced_upd: rupd, file_id: remote.id }), "sync");
    if (remote.appProperties.del === "1") return push(local, remote);
    if (local.deleted) return pull(null, remote).then(function () {}); /* 相手が編集していたら復活させる */
    return http("GET", API + "/files/" + remote.id + "?alt=media", null, null, "text").then(function (text) {
      var meta = C.fromFile(text);
      if ((meta.body || "") === (local.body || "") && (meta.title || "") === (local.title || "")) {
        return Store.put(Object.assign({}, local, { synced_upd: rupd, file_id: remote.id }), "sync").then(function () { return push(Object.assign({}, local, { synced_upd: rupd }), remote); });
      }
      var remoteRow = rowFromRemote(local.id, meta, remote, rupd);
      var copyId = C.newId("c");
      if (String(rupd) > String(local.updated_at)) {
        /* ドライブ側が新しい：ドライブ側を正にして、手元の版を競合コピーとして残す */
        var mine = Object.assign({}, local, { id: copyId, title: "（競合）" + C.titleOf(local), pinned: false, daily: null, file_id: null, synced_upd: null, updated_at: new Date().toISOString() });
        return Store.put(remoteRow, "sync").then(function () { return Store.put(mine, "sync"); });
      }
      var theirs = Object.assign({}, remoteRow, { id: copyId, title: "（競合）" + C.titleOf(remoteRow), pinned: false, daily: null, file_id: null, synced_upd: null, updated_at: new Date().toISOString() });
      return Store.put(theirs, "sync").then(function () { return push(local, remote); });
    });
  }

  function syncOnce() {
    if (window.Notes) window.Notes.flush();
    return ensureFolder().then(listAll).then(function (files) {
      var remoteNotes = {}; G.remoteAtt = {};
      files.forEach(function (f) {
        var ap = f.appProperties || {};
        if (ap.nid) {
          var prev = remoteNotes[ap.nid];
          if (!prev || String(ap.upd) > String(prev.appProperties.upd)) remoteNotes[ap.nid] = f;
        } else if (ap.aid) G.remoteAtt[ap.aid] = f;
      });
      var jobs = [];
      Store.rawNotes().forEach(function (L) {
        var R = remoteNotes[L.id];
        delete remoteNotes[L.id];
        var localChanged = L.updated_at !== L.synced_upd;
        if (!R) {
          if (L.deleted) { jobs.push(function () { return Store.purge(L.id); }); return; }
          jobs.push(function () { return push(L, null); });
          return;
        }
        var remoteChanged = R.appProperties.upd !== L.synced_upd;
        if (!localChanged && !remoteChanged) {
          if (L.file_id !== R.id) jobs.push(function () { return Store.put(Object.assign({}, L, { file_id: R.id }), "sync"); });
          return;
        }
        if (localChanged && !remoteChanged) jobs.push(function () { return push(L, R); });
        else if (!localChanged && remoteChanged) jobs.push(function () { return pull(L, R); });
        else jobs.push(function () { return conflict(L, R); });
      });
      Object.keys(remoteNotes).forEach(function (nid) {
        var R = remoteNotes[nid];
        if (R.appProperties.del === "1") return;
        jobs.push(function () { return pull(null, R); });
      });
      /* 画像：まだ送っていないものを送る */
      jobs.push(function () {
        return Store.files().then(function (rows) {
          var chain = Promise.resolve();
          rows.forEach(function (r) {
            if (G.remoteAtt[r.id]) { if (!r.file_id) chain = chain.then(function () { return Store.putFile(Object.assign({}, r, { file_id: G.remoteAtt[r.id].id })); }); return; }
            if (!r.blob) return;
            chain = chain.then(function () {
              return createFile({ name: "_img_" + r.id + "_" + C.safeName(r.name), parents: [G.folderId], appProperties: { aid: r.id } }, r.blob, r.type || "application/octet-stream")
                .then(function (f) { G.remoteAtt[r.id] = f; return Store.putFile(Object.assign({}, r, { file_id: f.id })); });
            });
          });
          return chain;
        });
      });
      /* 順番に実行（同時に投げすぎない） */
      var chain = Promise.resolve();
      jobs.forEach(function (j) { chain = chain.then(j); });
      return chain;
    });
  }
  function sync(reason) {
    if (!G.connected) return Promise.resolve();
    if (!navigator.onLine) { setState("offline"); return Promise.resolve(); }
    if (!tokenOK()) { setState("auth", "ログインの有効期限が切れました。「再接続が必要」を押すと続けて同期します。"); return Promise.resolve(); }
    if (G.syncing) { G.again = true; return G.pending; }
    G.syncing = true; setState("syncing");
    var run = navigator.locks && navigator.locks.request ? navigator.locks.request("fuwanote-sync", function () { return syncOnce(); }) : syncOnce();
    G.pending = run.then(function () {
      G.lastSync = new Date(); ls("fn-g-last", G.lastSync.toISOString());
      setState("ok");
      /* 競合コピーなど、同期中に生まれた変更があればもう一周（1 回だけ） */
      if (reason !== "followup" && Store.rawNotes().some(function (n) { return n.updated_at !== n.synced_upd; })) G.followup = true;
    }, function (e) {
      console.warn("sync", e);
      if (e && e.code === "auth") setState("auth", "ログインの有効期限が切れました。「再接続が必要」を押すと続けて同期します。");
      else if (e && e.code === "offline") setState("offline");
      else if (e && e.code === "rate") setState("error", "混み合っています。少し待つと自動でやり直します。");
      else setState("error", "同期できませんでした" + (e && e.status ? "（" + e.status + "）" : "") + "。少し待つと自動でやり直します。");
    }).then(function () {
      G.syncing = false;
      if (G.again) { G.again = false; return sync("again"); }
      if (G.followup) { G.followup = false; return sync("followup"); }
    });
    return G.pending;
  }
  var soonTimer = null;
  function syncSoon() { clearTimeout(soonTimer); soonTimer = setTimeout(function () { sync("change"); }, 3000); }

  /* 手元にない画像をドライブから取る */
  C.fetchMissingAttach = function (id) {
    var f = G.remoteAtt[id];
    if (!f || !tokenOK()) return Promise.resolve(null);
    return http("GET", API + "/files/" + f.id + "?alt=media", null, null, "blob").then(function (blob) {
      return Store.putFile({ id: id, name: f.name, type: blob.type, blob: blob, created_at: new Date().toISOString(), file_id: f.id }).then(function () { return blob; });
    }, function () { return null; });
  };

  /* ---------- カレンダー ---------- */
  function loadEvents() {
    if (!G.connected || !G.wantCal) { window.Dash.setEvents("off", null); return; }
    if (!tokenOK() || !hasCalScope()) { window.Dash.setEvents("error"); return; }
    window.Dash.setEvents("loading");
    var start = new Date(); start.setHours(0, 0, 0, 0);
    var end = new Date(start.getTime() + C.DAY);
    var p = { timeMin: start.toISOString(), timeMax: end.toISOString(), singleEvents: "true", orderBy: "startTime", maxResults: 50 };
    http("GET", CAL + "/calendars/primary/events?" + qs(p)).then(function (r) {
      var ev = (r.items || []).filter(function (e) { return e.status !== "cancelled"; }).map(function (e) {
        var allDay = !!(e.start && e.start.date);
        return { title: e.summary, allDay: allDay, start: allDay ? e.start.date : e.start.dateTime, end: allDay ? e.end.date : e.end.dateTime };
      });
      window.Dash.setEvents("ok", ev);
    }, function () { window.Dash.setEvents("error"); });
  }

  /* ---------- 設定画面 ---------- */
  function connect() {
    var id = $("client-id").value.trim();
    if (!/\.apps\.googleusercontent\.com$/.test(id)) { C.toast("クライアント ID の形が違うようです（…apps.googleusercontent.com）"); return; }
    G.clientId = id; ls("fn-g-client", id);
    G.wantCal = $("want-cal").checked; ls("fn-g-cal", G.wantCal ? "1" : null);
    setState("syncing", "Google の画面でログインしてください…");
    signIn(!G.connected).then(function () {
      G.connected = true; ls("fn-g-on", "1");
      C.toast("Google ドライブに接続しました");
      startTimers();
    }).catch(function (e) {
      setState(G.connected ? "auth" : "local", e && e.message ? e.message : "接続できませんでした");
    });
  }
  function disconnect() {
    try { if (G.token && window.google && window.google.accounts) window.google.accounts.oauth2.revoke(G.token, function () {}); } catch (e) {}
    G.connected = false; G.token = null; G.folderId = null;
    ls("fn-g-on", null); ls("fn-g-token", null); ls("fn-g-folder", null);
    /* 次に接続したとき全部を送り直せるよう、同期の印を外す */
    var rows = Store.rawNotes().filter(function (n) { return !n.deleted; }).map(function (n) { return Object.assign({}, n, { synced_upd: null, file_id: null }); });
    Store.rawNotes().filter(function (n) { return n.deleted; }).forEach(function (n) { Store.purge(n.id); });
    Store.putMany(rows, "sync");
    window.Dash.setEvents("off", null);
    setState("local");
    C.toast("接続を解除しました。ノートはこの端末に残っています。");
  }
  $("btn-connect").addEventListener("click", connect);
  $("btn-sync-now").addEventListener("click", function () { sync("button"); });
  $("btn-disconnect").addEventListener("click", disconnect);
  $("sync-chip").addEventListener("click", function () {
    if (!G.connected) { location.hash = "#settings"; setTimeout(function () { $("sync-card").scrollIntoView({ behavior: "smooth" }); }, 50); return; }
    if (G.state === "auth") {
      signIn(false).then(function () { return sync("reauth"); }).then(loadEvents).catch(function (e) { setState("auth", e && e.message); });
      return;
    }
    sync("chip");
  });
  $("want-cal").addEventListener("change", function () {
    G.wantCal = $("want-cal").checked; ls("fn-g-cal", G.wantCal ? "1" : null);
    if (G.connected && G.wantCal && !hasCalScope()) C.toast("「接続し直す」を押すと、カレンダーの許可を追加します");
    loadEvents();
  });

  function startTimers() {
    sync("start").then(loadEvents);
    if (G.timer) return;
    G.timer = setInterval(function () { if (!document.hidden) sync("timer"); }, 60000);
    G.calTimer = setInterval(function () { if (!document.hidden) loadEvents(); }, 10 * 60000);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) sync("visible"); });
    window.addEventListener("online", function () { sync("online"); });
  }

  /* ---------- 起動 ---------- */
  G.clientId = ls("fn-g-client") || "";
  G.wantCal = ls("fn-g-cal") === "1";
  G.connected = ls("fn-g-on") === "1";
  var last = ls("fn-g-last"); if (last) G.lastSync = new Date(last);
  loadToken();
  $("client-id").value = G.clientId;
  $("want-cal").checked = G.wantCal;

  window.Drive = {
    /* passive: 付箋など、表示だけで同期はしない画面 */
    start: function (passive) {
      G.passive = !!passive;
      setState(G.connected ? (tokenOK() ? "ok" : "auth") : "local");
      if (passive) return;
      if (!G.connected) { window.Dash.setEvents("off", null); return; }
      startTimers();
    },
    sync: sync,
    state: function () { return G.state; },
    _G: G
  };
  Store.on(function (ids, source) { if ((source === "me" || source === "other") && G.connected && !G.passive) syncSoon(); });
})();
