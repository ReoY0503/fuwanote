/* Daybook：ホーム（ダッシュボード）と付箋 */
(function () {
  "use strict";
  var C = window.C, Store = window.Store, $ = C.$, el = C.el, btn = C.btn;
  var D = { active: false, sticky: false, stTab: "todo", events: null, calState: "off", name: "" };
  try { D.stTab = localStorage.getItem("fn-st-tab") || "todo"; } catch (e) {}

  function todayId() { return "d-" + C.todayKey(); }
  function scratchId() { return "s-" + C.todayKey(); }
  function isTpl(n) { var f = C.folderOf(n); return f === C.TPL_FOLDER || f.indexOf(C.TPL_FOLDER + "/") === 0; }

  /* ---------- 共通の部品 ---------- */
  function taskItem(t, opts) {
    opts = opts || {};
    var li = el("li", "task" + (t.done ? " done" : ""));
    var cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = t.done;
    cb.setAttribute("aria-label", t.text);
    cb.addEventListener("change", function () { li.classList.toggle("done", cb.checked); C.toggleTask(t.note.id, t.line); });
    var label = el("span", "task-text"); label.innerHTML = inlineMD(t.text);
    li.append(cb, label);
    if (opts.from) {
      var from = btn("task-from", C.titleOf(t.note), function () { go(t.note.id); });
      li.appendChild(from);
    }
    return li;
  }
  /* 1 行ぶんの Markdown（太字・コード・リンク程度） */
  function inlineMD(s) {
    var html = C.esc(s)
      .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/~~([^~]+)~~/g, "<s>$1</s>")
      .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, function (_, a, b) { return '<span class="wl">' + (b || a) + "</span>"; });
    return html;
  }
  function go(id) {
    if (D.sticky) { openInMain(id); return; }
    location.hash = "#notes";
    setTimeout(function () { window.Notes.open(id); }, 0);
  }
  function openInMain(id) {
    try { var ch = new BroadcastChannel("fuwanote-ui"); ch.postMessage({ type: "open", id: id }); ch.close(); } catch (e) {}
  }
  function miniItem(n) {
    var li = el("li");
    var b = btn(null, null, function () { go(n.id); });
    b.append(el("span", "mi-title", (n.pinned ? "★ " : "") + C.titleOf(n)), el("span", "mi-meta", n.updated_at ? C.fShort.format(new Date(n.updated_at)) : ""));
    li.appendChild(b);
    return li;
  }

  /* ---------- ホーム ---------- */
  function greeting() {
    var h = new Date().getHours();
    var g = h < 4 ? "こんばんは" : h < 11 ? "おはよう" : h < 18 ? "こんにちは" : "こんばんは";
    return g + (D.name ? "、" + D.name + "さん" : "");
  }
  function openTaskGroups() {
    var tid = todayId(), groups = [];
    Store.notes().forEach(function (n) {
      if (n.id === tid || isTpl(n)) return;
      var ts = C.tasksOf(n).filter(function (t) { return !t.done; });
      if (ts.length) groups.push({ note: n, tasks: ts });
    });
    groups.sort(function (a, b) {
      if (!!b.note.pinned !== !!a.note.pinned) return b.note.pinned ? 1 : -1;
      return String(b.note.updated_at || "").localeCompare(String(a.note.updated_at || ""));
    });
    return groups;
  }
  function renderDash() {
    if (!D.active) return;
    var today = Store.get(todayId());
    var tTasks = today ? C.tasksOf(today) : [];
    var left = tTasks.filter(function (t) { return !t.done; }).length;
    var groups = openTaskGroups();
    var openTotal = groups.reduce(function (s, g) { return s + g.tasks.length; }, 0);
    var pins = Store.notes().filter(function (n) { return n.pinned; }).sort(function (a, b) { return String(b.updated_at).localeCompare(String(a.updated_at)); });

    $("greet").textContent = greeting() + "　" + C.fLong.format(new Date());
    $("headline").textContent = !tTasks.length ? "今日のやることを書いておこう" : left === 0 ? "今日のやることは、ぜんぶ終わり！" : "今日のやることは、あと " + left + " 件";

    var stats = [
      { n: tTasks.length ? left + "/" + tTasks.length : "0", l: "今日のやること", c: "s1" },
      { n: openTotal, l: "未完了", c: "s2" },
      { n: D.events ? D.events.length : pins.length, l: D.events ? "今日の予定" : "ピン留め", c: "s3" },
      { n: Store.notes().length, l: "ノート", c: "s4" }
    ];
    var st = $("stats");
    st.replaceChildren.apply(st, stats.map(function (s) {
      var d = el("div", "stat " + s.c); d.append(el("strong", null, s.n), el("span", null, s.l)); return d;
    }));

    var ul = $("today-tasks");
    ul.replaceChildren.apply(ul, tTasks.length ? tTasks.map(function (t) { return taskItem(t); }) : [el("li", "empty", "まだありません。下の欄から追加できます。")]);

    var box = $("open-tasks");
    $("open-count").textContent = openTotal ? openTotal + " 件" : "";
    box.replaceChildren.apply(box, groups.length ? groups.slice(0, 30).map(function (g) {
      var sec = el("div", "open-group");
      var h = btn("og-title", (g.note.pinned ? "★ " : "") + C.titleOf(g.note), function () { go(g.note.id); });
      var list = el("ul", "tasks");
      g.tasks.slice(0, 8).forEach(function (t) { list.appendChild(taskItem(t)); });
      if (g.tasks.length > 8) list.appendChild(el("li", "empty", "ほか " + (g.tasks.length - 8) + " 件"));
      sec.append(h, list);
      return sec;
    }) : [el("p", "empty", "ほかのノートに未完了のやることはありません。")]);

    var pl = $("pins");
    pl.replaceChildren.apply(pl, pins.length ? pins.slice(0, 8).map(miniItem) : [el("li", "empty", "ノートの ☆ を押すとここに並びます。")]);
    var recent = Store.notes().filter(function (n) { return !isTpl(n); }).sort(function (a, b) { return String(b.updated_at).localeCompare(String(a.updated_at)); }).slice(0, 8);
    var rl = $("recent");
    rl.replaceChildren.apply(rl, recent.length ? recent.map(miniItem) : [el("li", "empty", "まだノートはありません。")]);

    syncScratch($("dash-scratch"), $("scratch-saved"));
    renderEvents();
  }
  function renderEvents() {
    var ul = $("events"), note = $("cal-note");
    if (D.calState === "off") {
      $("card-cal").classList.add("muted");
      note.textContent = "";
      ul.replaceChildren(el("li", "empty", "設定で Google カレンダーをつなぐと、今日の予定がここに出ます。"));
      return;
    }
    $("card-cal").classList.remove("muted");
    if (D.calState === "loading" && !D.events) { ul.replaceChildren(el("li", "empty", "読み込み中…")); return; }
    if (D.calState === "error") { ul.replaceChildren(el("li", "empty", "予定を読み込めませんでした。設定で再接続してください。")); return; }
    var ev = D.events || [];
    note.textContent = ev.length ? ev.length + " 件" : "";
    var now = Date.now();
    ul.replaceChildren.apply(ul, ev.length ? ev.map(function (e) {
      var li = el("li", "event" + (e.end && Date.parse(e.end) < now ? " past" : "") + (e.start && Date.parse(e.start) <= now && Date.parse(e.end) > now ? " now" : ""));
      li.append(el("span", "ev-time", e.allDay ? "終日" : C.fTime.format(new Date(e.start))), el("span", "ev-title", e.title || "（タイトルなし）"));
      return li;
    }) : [el("li", "empty", "今日の予定はありません。")]);
  }

  /* なぐり書き（ホームと付箋で共通。今日の分を 1 枚） */
  var scratchTimer = null, scratchTa = null;
  function syncScratch(ta, savedEl) {
    var n = Store.get(scratchId());
    if (document.activeElement !== ta && (scratchTa !== ta || !scratchTimer)) ta.value = n ? n.body || "" : "";
    if (savedEl) savedEl.textContent = n && n.updated_at ? C.fTime.format(new Date(n.updated_at)) + " 保存" : "";
  }
  function bindScratch(ta, savedEl) {
    ta.addEventListener("input", function () {
      scratchTa = ta;
      if (savedEl) savedEl.textContent = "編集中…";
      clearTimeout(scratchTimer);
      scratchTimer = setTimeout(function () { scratchTimer = null; saveScratch(ta.value, savedEl); }, 600);
    });
    ta.addEventListener("blur", function () { if (scratchTimer) { clearTimeout(scratchTimer); scratchTimer = null; saveScratch(ta.value, savedEl); } });
  }
  function saveScratch(text, savedEl) {
    var key = C.todayKey(), id = "s-" + key, n = Store.get(id);
    if (!n && !text.trim()) return;
    C.saveNote(Object.assign({ id: id, title: C.scratchTitle(key), folder: C.SCRATCH_FOLDER }, n || {}, { body: text })).then(function (r) {
      if (savedEl) savedEl.textContent = C.fTime.format(new Date(r.updated_at)) + " 保存";
    });
  }
  bindScratch($("dash-scratch"), $("scratch-saved"));
  bindScratch($("st-scratch-ta"), $("st-scratch-saved"));

  function addToday(input) {
    var text = input.value.trim(); if (!text) return;
    input.value = "";
    C.ensureDaily(C.todayKey()).then(function (n) { return C.addTask(n.id, text); });
  }
  $("add-task").addEventListener("submit", function (ev) { ev.preventDefault(); addToday($("add-task-input")); });
  $("open-daily").addEventListener("click", function () { location.hash = "#notes"; setTimeout(function () { window.Notes.openDaily(C.todayKey()); }, 0); });

  /* ---------- 付箋 ---------- */
  function renderSticky() {
    if (!D.sticky) return;
    document.querySelectorAll(".st-tabs button").forEach(function (b) {
      var on = b.getAttribute("data-st") === D.stTab;
      b.classList.toggle("on", on); b.setAttribute("aria-selected", on ? "true" : "false");
    });
    ["todo", "scratch", "pin"].forEach(function (k) { $("st-" + k).hidden = k !== D.stTab; });
    var today = Store.get(todayId());
    var tTasks = today ? C.tasksOf(today) : [];
    var ul = $("st-tasks");
    ul.replaceChildren.apply(ul, tTasks.length ? tTasks.map(function (t) { return taskItem(t); }) : [el("li", "empty", "今日のやることはまだありません")]);
    syncScratch($("st-scratch-ta"), $("st-scratch-saved"));
    var pins = Store.notes().filter(function (n) { return n.pinned; });
    var pl = $("st-pins");
    pl.replaceChildren.apply(pl, pins.length ? pins.map(function (n) {
      var li = el("li", "st-pin");
      var d = el("details");
      var s = el("summary", null, C.titleOf(n));
      var body = el("div", "nb-preview st-pin-body");
      d.addEventListener("toggle", function () {
        if (!d.open) return;
        body.innerHTML = C.toHTML(n.body); C.decorate(body, 1, n.id);
        body.querySelectorAll("input[data-idx]").forEach(function (cb) {
          cb.addEventListener("change", function () { var line = C.taskLineIndexes(n.body)[+cb.getAttribute("data-idx")]; if (line !== undefined) C.toggleTask(n.id, line); });
        });
      });
      d.append(s, body); li.appendChild(d);
      return li;
    }) : [el("li", "empty", "ピン留めしたノートはありません")]);
  }
  document.querySelectorAll(".st-tabs button").forEach(function (b) {
    b.addEventListener("click", function () {
      D.stTab = b.getAttribute("data-st");
      try { localStorage.setItem("fn-st-tab", D.stTab); } catch (e) {}
      renderSticky();
      if (D.stTab === "scratch") $("st-scratch-ta").focus();
      if (D.stTab === "todo") $("st-add-input").focus();
    });
  });
  $("st-add").addEventListener("submit", function (ev) { ev.preventDefault(); addToday($("st-add-input")); });
  $("st-open").addEventListener("click", function (ev) {
    if (window.parent !== window || window.opener) { ev.preventDefault(); openInMain(null); }
  });

  Store.on(function (ids, source) {
    if (String(source).indexOf("kv:") === 0) return;
    renderDash(); renderSticky();
  });
  /* 日付が変わったら描き直す */
  var lastDay = C.todayKey();
  setInterval(function () { if (C.todayKey() !== lastDay) { lastDay = C.todayKey(); renderDash(); renderSticky(); } }, 60000);

  window.Dash = {
    show: function (on) { D.active = on; if (on) { C.setupMarked(); renderDash(); } },
    showSticky: function (on) { D.sticky = on; if (on) { C.setupMarked(); renderSticky(); } },
    setName: function (n) { D.name = n || ""; renderDash(); },
    setEvents: function (state, events) { D.calState = state; if (events !== undefined) D.events = events; renderDash(); },
    render: function () { renderDash(); renderSticky(); }
  };
})();
