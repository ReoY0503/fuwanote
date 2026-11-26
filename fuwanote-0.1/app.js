/* Daybook：画面の切り替え・設定・起動 */
(function () {
  "use strict";
  var C = window.C, Store = window.Store, $ = C.$;
  var VIEWS = ["dash", "notes", "settings", "sticky"];
  var isSticky = location.hash.indexOf("#sticky") === 0;
  var FONTS = {
    pastel: "family=M+PLUS+Rounded+1c:wght@400;500;700;800",
    simple: "family=Noto+Sans+JP:wght@400;500;700",
    board: "family=Zen+Maru+Gothic:wght@400;500;700;900&family=Klee+One:wght@400;600",
    quest: "family=DotGothic16&family=M+PLUS+1p:wght@400;500;700"
  };
  var THEME_BG = { pastel: "#FFF6EF", simple: "#F7F7F8", board: "#EADFCB", quest: "#1E2246" };

  /* ---------- テーマ ---------- */
  function applyTheme(t) {
    if (!FONTS[t]) t = "pastel";
    document.documentElement.setAttribute("data-theme", t);
    $("font-link").href = "https://fonts.googleapis.com/css2?" + FONTS[t] + "&display=swap";
    try { localStorage.setItem("fn-theme", t); } catch (e) {}
    document.querySelectorAll("[data-theme-pick]").forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-theme-pick") === t); b.setAttribute("aria-pressed", b.classList.contains("on") ? "true" : "false"); });
    var meta = document.querySelector('meta[name="theme-color"]');
    var dark = isDark();
    if (meta) meta.setAttribute("content", dark && (t === "pastel" || t === "simple") ? (t === "pastel" ? "#1F1B2E" : "#17181B") : THEME_BG[t]);
    $("dark-row").classList.toggle("disabled", t === "board" || t === "quest");
  }
  function isDark() {
    var d = document.documentElement.getAttribute("data-dark") || "";
    return d === "dark" || (d === "" && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  }
  function applyDark(d) {
    if (d) document.documentElement.setAttribute("data-dark", d); else document.documentElement.removeAttribute("data-dark");
    try { if (d) localStorage.setItem("fn-dark", d); else localStorage.removeItem("fn-dark"); } catch (e) {}
    document.querySelectorAll("#dark-seg button").forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-dark") === (d || "")); });
    applyTheme(document.documentElement.getAttribute("data-theme"));
  }
  document.querySelectorAll("[data-theme-pick]").forEach(function (b) { b.addEventListener("click", function () { applyTheme(b.getAttribute("data-theme-pick")); }); });
  document.querySelectorAll("#dark-seg button").forEach(function (b) { b.addEventListener("click", function () { applyDark(b.getAttribute("data-dark")); }); });
  /* 他のウィンドウ（付箋など）でテーマを変えたとき */
  window.addEventListener("storage", function (ev) {
    if (ev.key === "fn-theme" && ev.newValue) applyTheme(ev.newValue);
    if (ev.key === "fn-dark") applyDark(ev.newValue || "");
  });

  /* ---------- 画面の切り替え ---------- */
  function route() {
    var h = (location.hash || "#dash").replace(/^#/, "").split("/")[0];
    if (VIEWS.indexOf(h) < 0) h = "dash";
    if (isSticky && h !== "sticky") {
      /* 付箋ウィンドウの中で他の画面へ行こうとしたら、元の画面に頼む */
      isSticky = false; document.documentElement.classList.remove("is-sticky");
    }
    if (h === "sticky") { isSticky = true; document.documentElement.classList.add("is-sticky"); }
    VIEWS.forEach(function (v) { $("view-" + v).hidden = v !== h; });
    document.querySelectorAll(".tabs .tab").forEach(function (a) { a.classList.toggle("on", a.getAttribute("data-view") === h); a.setAttribute("aria-current", a.getAttribute("data-view") === h ? "page" : "false"); });
    window.Notes.show(h === "notes");
    window.Dash.show(h === "dash");
    window.Dash.showSticky(h === "sticky");
    if (h === "settings") updateStorageInfo();
  }
  window.addEventListener("hashchange", route);

  /* 付箋から「アプリで開く」と頼まれたとき */
  try {
    var ui = new BroadcastChannel("fuwanote-ui");
    ui.onmessage = function (ev) {
      var d = ev.data || {};
      if (d.type === "open" && !isSticky) {
        try { window.focus(); } catch (e) {}
        if (d.id) { location.hash = "#notes"; setTimeout(function () { window.Notes.open(d.id); }, 0); }
        else if (location.hash === "#sticky") location.hash = "#dash";
      }
    };
  } catch (e) {}

  /* ---------- 付箋を開く ---------- */
  var pipWin = null;
  function stickyTop() { try { return localStorage.getItem("fn-sticky-top") !== "0"; } catch (e) { return true; } }
  function openSticky() {
    var url = location.pathname + "#sticky";
    var narrow = window.matchMedia("(max-width: 760px)").matches || ("ontouchstart" in window && !window.matchMedia("(pointer: fine)").matches);
    if (narrow) { location.hash = "#sticky"; return; }
    if (stickyTop() && window.documentPictureInPicture) {
      if (pipWin && !pipWin.closed) { pipWin.focus(); return; }
      window.documentPictureInPicture.requestWindow({ width: 340, height: 520 }).then(function (w) {
        pipWin = w;
        var st = w.document.createElement("style");
        st.textContent = "html,body{margin:0;height:100%;background:" + getComputedStyle(document.body).backgroundColor + "}iframe{border:0;width:100%;height:100%;display:block}";
        w.document.head.appendChild(st);
        w.document.title = "Daybook 付箋";
        var f = w.document.createElement("iframe");
        f.src = url; f.title = "付箋";
        w.document.body.appendChild(f);
      }, function () { popup(url); });
      return;
    }
    if (stickyTop() && !window.documentPictureInPicture) C.toast("このブラウザでは手前固定ができないため、ふつうのウィンドウで開きます");
    popup(url);
  }
  function popup(url) {
    var w = window.open(url, "fuwanote-sticky", "popup,width=360,height=560");
    if (!w) { C.toast("ポップアップがブロックされました。この画面で付箋の表示に切り替えます"); location.hash = "#sticky"; }
  }
  $("btn-sticky").addEventListener("click", openSticky);
  $("sticky-top").addEventListener("change", function (ev) { try { localStorage.setItem("fn-sticky-top", ev.target.checked ? "1" : "0"); } catch (e) {} });
  $("sticky-top").checked = stickyTop();

  /* ---------- 設定 ---------- */
  $("name-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var n = $("name-input").value.trim();
    Store.kvSet("name", n).then(function () { window.Dash.setName(n); C.toast("保存しました"); });
  });
  $("btn-export").addEventListener("click", function () { window.Notes.exportAll(); });
  $("import-file").addEventListener("change", function (ev) {
    var files = [].slice.call(ev.target.files || []); ev.target.value = "";
    if (!files.length) return;
    C.toast("読み込んでいます…");
    window.Notes.importFiles(files).then(function (n) { C.toast(n + " 件のノートを読み込みました"); }, function (e) { console.error(e); C.toast("読み込めませんでした"); });
  });
  var wipeArmed = null;
  $("btn-wipe").addEventListener("click", function () {
    var b = $("btn-wipe");
    if (!wipeArmed) { b.textContent = "本当に消す（もう一度押す）"; b.classList.add("armed"); wipeArmed = setTimeout(function () { wipeArmed = null; b.textContent = "この端末のデータを消す"; b.classList.remove("armed"); }, 4000); return; }
    clearTimeout(wipeArmed); wipeArmed = null;
    Store.wipe().then(function () {
      ["fn-g-on", "fn-g-token", "fn-g-folder", "fn-g-last"].forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} });
      C.toast("この端末のデータを消しました（ドライブのファイルは残っています）");
      setTimeout(function () { location.reload(); }, 1200);
    });
  });
  function updateStorageInfo() {
    var p = $("storage-info");
    var count = Store.notes().length;
    if (navigator.storage && navigator.storage.estimate) {
      navigator.storage.estimate().then(function (e) {
        p.textContent = "ノート " + count + " 件 ・ 使用量 約 " + (e.usage / 1048576).toFixed(1) + " MB";
      });
    } else p.textContent = "ノート " + count + " 件";
  }

  /* インストール */
  var deferred = null;
  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); deferred = e; $("btn-install").hidden = false; });
  $("btn-install").addEventListener("click", function () {
    if (!deferred) return;
    deferred.prompt();
    deferred.userChoice.finally(function () { deferred = null; $("btn-install").hidden = true; });
  });
  window.addEventListener("appinstalled", function () { C.toast("インストールしました"); });

  /* claude.ai のプレビューで開いたとき（同期・書き出し・オフラインは使えない） */
  if (/claude/i.test(location.hostname)) {
    var note = document.createElement("p");
    note.className = "preview-note";
    note.textContent = "これは claude.ai 上の試用プレビューです。見た目とノート・やることは試せますが、Google 同期・ファイル書き出し・オフライン動作は、自分の URL に置いた本番版で使えます。";
    $("view-settings").querySelector(".settings").prepend(note);
  }

  /* ---------- 起動 ---------- */
  applyDark(document.documentElement.getAttribute("data-dark") || "");
  Store.init().then(function () {
    return Store.kvGet("name", "");
  }).then(function (name) {
    $("name-input").value = name || "";
    window.Dash.setName(name);
    route();
    window.Drive.start(isSticky);
    document.body.classList.add("ready");
  }).catch(function (e) {
    console.error(e);
    document.body.classList.add("ready");
    $("main").innerHTML = '<p class="fatal">この端末の保存場所を開けませんでした。プライベートブラウズでは使えないことがあります。</p>';
  });

  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").catch(function (e) { console.warn("sw", e); });
  }
})();
