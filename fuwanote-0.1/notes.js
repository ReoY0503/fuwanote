/* Daybook：ノート画面 */
(function () {
  "use strict";
  var C = window.C, Store = window.Store, $ = C.$, el = C.el, btn = C.btn;
  var TEMPLATES = [
    { name: "空のノート", title: "", body: "" },
    { name: "会議メモ", title: "会議メモ {{date}}", body: "## 日時・参加者\n- 日時：{{date}} {{time}}\n- 参加者：\n\n## 議題\n\n\n## 決まったこと\n\n\n## やること\n- [ ] \n" },
    { name: "学習メモ", title: "", body: "## テーマ\n\n\n## 学んだこと\n\n\n## 疑問・次に調べること\n- \n\n## 参考\n\n\n#学び\n" },
    { name: "検証記録", title: "検証 {{date}}", body: "## 対象\n\n\n## 条件\n- \n\n## 結果\n\n\n> [!note] 気づいたこと\n> \n\n## 課題・次のアクション\n- [ ] \n\n#検証\n" }
  ];
  var S = {
    curId: null, cur: null, dirty: false, timer: null, pvTimer: null,
    mode: "edit", view: { kind: "all", value: "" }, q: "", calMonth: null, side: null, active: false
  };
  try { var m0 = localStorage.getItem("fn-mode"); if (m0 === "edit" || m0 === "split" || m0 === "preview") S.mode = m0; } catch (e) {}

  function allNotes() { return Store.notes(); }
  function ta() { return $("nb-ed-body"); }

  function renderPreview() {
    if (!S.cur) return;
    var box = $("nb-ed-preview"), y = box.scrollTop;
    box.innerHTML = C.toHTML(ta().value);
    C.decorate(box, 0, S.curId);
    box.scrollTop = y;
  }

  /* ---------- 一覧と整理 ---------- */
  function folderList() {
    var set = {};
    allNotes().forEach(function (n) {
      var f = C.folderOf(n); if (!f) return;
      var acc = "";
      f.split("/").filter(Boolean).forEach(function (p) { acc = acc ? acc + "/" + p : p; set[acc] = true; });
    });
    return Object.keys(set).sort(function (a, b) { return a.localeCompare(b, "ja"); });
  }
  function inFolder(n, f) { var nf = C.folderOf(n); return f === "" ? nf === "" : (nf === f || nf.indexOf(f + "/") === 0); }
  function viewNotes() {
    var v = S.view, q = S.q.toLowerCase();
    return allNotes().filter(function (n) {
      if (v.kind === "pinned" && !n.pinned) return false;
      if (v.kind === "folder" && !inFolder(n, v.value)) return false;
      if (v.kind === "tag" && (n.tags || []).indexOf(v.value) < 0) return false;
      if (v.kind === "date" && n.daily !== v.value && String(n.updated_at || "").slice(0, 10) !== v.value) return false;
      if (q && (C.titleOf(n) + "\n" + (n.body || "") + "\n" + C.folderOf(n)).toLowerCase().indexOf(q) < 0) return false;
      return true;
    }).sort(function (a, b) {
      if (!!b.pinned !== !!a.pinned) return b.pinned ? 1 : -1;
      return String(b.updated_at || "").localeCompare(String(a.updated_at || ""));
    });
  }
  function setView(kind, value) {
    S.view = { kind: kind, value: value || "" };
    $("nb-nav").classList.remove("nb-open");
    $("nb-app").classList.remove("nb-show-ed");
    renderNav(); renderList();
  }
  function viewTitle() {
    var v = S.view;
    if (v.kind === "pinned") return "★ ピン留め";
    if (v.kind === "folder") return v.value === "" ? "未分類" : v.value;
    if (v.kind === "tag") return "#" + v.value;
    if (v.kind === "date") return v.value + " のノート";
    return "すべてのノート";
  }
  function renderNav() {
    var notes = allNotes();
    $("nb-c-all").textContent = notes.length || "";
    $("nb-c-pinned").textContent = notes.filter(function (n) { return n.pinned; }).length || "";
    document.querySelectorAll(".nb-nav .nb-navitem[data-view]").forEach(function (b) {
      b.classList.toggle("on", S.view.kind === b.getAttribute("data-view"));
    });
    var fl = $("nb-folders");
    var items = [{ f: "", label: "未分類", depth: 0 }].concat(folderList().map(function (f) {
      var parts = f.split("/"); return { f: f, label: parts[parts.length - 1], depth: parts.length - 1 };
    }));
    fl.replaceChildren.apply(fl, items.map(function (it) {
      var count = notes.filter(function (n) { return inFolder(n, it.f); }).length;
      var b = btn("nb-navitem" + (S.view.kind === "folder" && S.view.value === it.f ? " on" : ""), null, function () { setView("folder", it.f); });
      b.style.paddingLeft = (8 + it.depth * 14) + "px";
      b.title = it.f || "未分類";
      b.append(el("span", "nb-fname", it.label), el("span", "nb-count", count || ""));
      return b;
    }));
    var dl = $("nb-folder-list");
    dl.replaceChildren.apply(dl, folderList().concat([C.DAILY_FOLDER, C.SCRATCH_FOLDER, C.TPL_FOLDER]).filter(function (v, i, a) { return a.indexOf(v) === i; }).map(function (f) { var o = document.createElement("option"); o.value = f; return o; }));
    var count = {};
    notes.forEach(function (n) { (n.tags || []).forEach(function (t) { count[t] = (count[t] || 0) + 1; }); });
    var names = Object.keys(count).sort(function (a, b) { return count[b] - count[a] || a.localeCompare(b, "ja"); }).slice(0, 40);
    var tg = $("nb-tags");
    tg.replaceChildren.apply(tg, names.length ? names.map(function (t) {
      return btn("chip" + (S.view.kind === "tag" && S.view.value === t ? " on" : ""), "#" + t + " " + count[t], function () {
        if (S.view.kind === "tag" && S.view.value === t) setView("all"); else setView("tag", t);
      });
    }) : [el("span", "small", "本文に #タグ を書くとここに並びます")]);
    renderCalendar();
  }
  function renderCalendar() {
    var cal = $("nb-cal"), today = C.todayKey();
    if (!S.calMonth) S.calMonth = today.slice(0, 7);
    var y = +S.calMonth.slice(0, 4), mo = +S.calMonth.slice(5, 7);
    var startWd = new Date(y, mo - 1, 1).getDay(), days = new Date(y, mo, 0).getDate();
    var head = el("div", "nb-cal-head");
    head.append(btn(null, "‹", function () { shiftMonth(-1); }), el("span", null, y + "年" + mo + "月"), btn(null, "›", function () { shiftMonth(1); }));
    var grid = el("div", "nb-cal-grid");
    ["日", "月", "火", "水", "木", "金", "土"].forEach(function (w) { grid.appendChild(el("span", "nb-wd", w)); });
    for (var i = 0; i < startWd; i++) grid.appendChild(el("span"));
    for (var d = 1; d <= days; d++) {
      var key = y + "-" + String(mo).padStart(2, "0") + "-" + String(d).padStart(2, "0");
      var cls = "nb-cal-day" + (key === today ? " today" : "") + (Store.get("d-" + key) ? " has" : "") + (S.cur && S.cur.daily === key ? " sel" : "");
      (function (k) { var b = btn(cls, d, function () { openDaily(k); }); b.title = C.dailyTitle(k); grid.appendChild(b); })(key);
    }
    cal.replaceChildren(head, grid);
  }
  function shiftMonth(delta) {
    var y = +S.calMonth.slice(0, 4), mo = +S.calMonth.slice(5, 7) + delta;
    if (mo < 1) { mo = 12; y--; } if (mo > 12) { mo = 1; y++; }
    S.calMonth = y + "-" + String(mo).padStart(2, "0");
    renderCalendar();
  }
  function renderList() {
    var items = viewNotes();
    $("nb-list-title").textContent = viewTitle();
    var list = $("nb-list");
    list.replaceChildren.apply(list, items.map(function (n) {
      var li = el("li"); if (n.id === S.curId) li.className = "active";
      var b = btn(null, null, function () { open(n.id); });
      var t = el("span", "nb-li-title");
      if (n.pinned) t.appendChild(el("span", "pin-mark", "★ "));
      t.appendChild(document.createTextNode(C.titleOf(n)));
      var snip = el("span", "nb-li-snip", String(n.body || "").replace(/^#+\s*/gm, "").replace(/!\[[^\]]*\]\([^)]*\)/g, "[画像]").replace(/\s+/g, " ").trim().slice(0, 80) || " ");
      var meta = el("span", "nb-li-meta");
      meta.appendChild(el("span", null, n.updated_at ? C.fShort.format(new Date(n.updated_at)) : ""));
      if (C.folderOf(n) && S.view.kind !== "folder") meta.appendChild(el("span", "nb-li-folder", C.folderOf(n)));
      if (n.daily) meta.appendChild(el("span", "pill good", "日付"));
      b.append(t, snip, meta); li.appendChild(b);
      return li;
    }));
    var total = allNotes().length;
    $("nb-status").textContent = total === 0 ? "まだノートはありません。「今日のノート」から書き始めましょう。"
      : items.length === 0 ? "条件に合うノートはありません" : (items.length === total ? total + " 件のノート" : items.length + " / " + total + " 件");
  }

  /* ---------- エディタ ---------- */
  function applyMode() {
    var mode = S.mode;
    if (mode === "split" && window.innerWidth <= 1100) mode = "edit";
    $("nb-panes").className = "nb-panes nb-m-" + mode + (mode === "split" ? " nb-split" : "");
    document.querySelectorAll("#nb-ed .seg button").forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-mode") === S.mode); });
    $("nb-toolbar").hidden = mode === "preview";
    if (mode !== "edit") renderPreview();
  }
  function setMode(mode) { S.mode = mode; try { localStorage.setItem("fn-mode", mode); } catch (e) {} applyMode(); }
  function renderBacklinks() {
    var me = C.titleOf(S.cur).toLowerCase();
    var refs = allNotes().filter(function (n) {
      return n.id !== S.curId && (n.links || C.linksOf(n.body)).some(function (l) { return l.toLowerCase() === me; });
    });
    $("nb-backlinks").hidden = refs.length === 0;
    var ul = $("nb-backlinks-list");
    ul.replaceChildren.apply(ul, refs.map(function (n) { var li = el("li"); li.appendChild(btn("chip", C.titleOf(n), function () { open(n.id); })); return li; }));
  }
  function showNote() {
    var n = S.cur;
    $("nb-empty-ed").hidden = !!n; $("nb-ed").hidden = !n;
    if (!n) { closeSide(); return; }
    $("nb-ed-title").value = n.title || "";
    ta().value = n.body || "";
    $("nb-folder").value = C.folderOf(n);
    $("nb-btn-pin").setAttribute("aria-pressed", n.pinned ? "true" : "false");
    $("nb-btn-pin").textContent = n.pinned ? "★" : "☆";
    $("nb-saved").textContent = C.savedLabel(n);
    applyMode();
    renderBacklinks();
  }
  function flush() { if (S.dirty && S.cur) { clearTimeout(S.timer); save(); } }
  function open(id, fresh) {
    flush();
    if (S.curId !== id) { closeSide(); disarmDelete(); }
    S.curId = id;
    S.cur = fresh || Object.assign({}, Store.get(id));
    showNote(); renderList(); renderCalendar();
    $("nb-app").classList.add("nb-show-ed");
    $("nb-nav").classList.remove("nb-open");
  }
  function markDirty() {
    if (!S.cur) return;
    S.cur.title = $("nb-ed-title").value;
    S.cur.body = ta().value;
    S.dirty = true;
    $("nb-saved").textContent = "編集中…";
    clearTimeout(S.timer); S.timer = setTimeout(save, 700);
    if (S.mode !== "edit") { clearTimeout(S.pvTimer); S.pvTimer = setTimeout(renderPreview, 250); }
  }
  function save() {
    var n = S.cur;
    if (!n) return;
    S.dirty = false;
    if (!String(n.title || "").trim() && !String(n.body || "").trim() && !Store.get(n.id)) return;
    C.saveNote(n).then(function (row) {
      if (S.curId === row.id) { S.cur.updated_at = row.updated_at; S.cur.created_at = row.created_at; if (!S.dirty) $("nb-saved").textContent = C.fTime.format(new Date(row.updated_at)) + " 保存"; }
    }, function (e) {
      console.error(e);
      $("nb-saved").textContent = "保存できませんでした";
      C.toast("保存できませんでした。端末の空き容量を確認してください。");
    });
  }
  function createNote(title, opts) {
    opts = opts || {};
    var id = opts.id || C.newId();
    var folder = opts.folder !== undefined ? opts.folder : (S.view.kind === "folder" ? S.view.value : "");
    var n = { id: id, title: title || "", body: opts.body || "", folder: folder, pinned: false, daily: opts.daily || null, by: "me" };
    open(id, n);
    if (opts.saveNow) save();
    if (S.mode === "preview") setMode("edit");
    var target = title ? ta() : $("nb-ed-title");
    target.focus();
    if (title && opts.body) { var pos = opts.body.indexOf("\n") + 1; try { target.setSelectionRange(pos, pos); } catch (e) {} }
  }
  function openDaily(key) {
    var id = "d-" + key;
    if (Store.get(id)) { open(id); return; }
    createNote(C.dailyTitle(key), { id: id, daily: key, body: C.DAILY_TEMPLATE, folder: C.DAILY_FOLDER, saveNow: true });
  }
  function openByTitle(title) {
    var id = C.findByTitle(title);
    if (id) open(id); else createNote(title, { folder: S.cur ? C.folderOf(S.cur) : "" });
  }

  /* 他の画面・他の端末で変わったとき */
  Store.on(function (ids, source) {
    if (String(source).indexOf("kv:") === 0) return;
    if (S.curId && ids.indexOf(S.curId) >= 0 && source !== "me") {
      var fresh = Store.get(S.curId);
      if (!fresh) { S.curId = null; S.cur = null; showNote(); C.toast("開いていたノートは別の場所で削除されました"); }
      else if (!S.dirty && (fresh.body !== ta().value || fresh.title !== $("nb-ed-title").value)) {
        var pos = ta().selectionStart;
        S.cur = Object.assign({}, fresh); showNote();
        try { ta().setSelectionRange(pos, pos); } catch (e) {}
      }
    } else if (S.curId && ids.indexOf(S.curId) >= 0 && source === "me" && !S.dirty) {
      /* ホームでチェックしたときなど */
      var f2 = Store.get(S.curId);
      if (f2 && f2.body !== ta().value && document.activeElement !== ta()) { S.cur = Object.assign({}, f2); showNote(); }
    }
    if (S.active) { renderNav(); renderList(); }
  });

  /* 新規メニュー（テンプレート） */
  function userTemplates() {
    return allNotes().filter(function (n) { return inFolder(n, C.TPL_FOLDER); }).sort(function (a, b) { return C.titleOf(a).localeCompare(C.titleOf(b), "ja"); });
  }
  function renderNewMenu() {
    var m = $("nb-new-menu");
    var items = [el("div", "nb-menu-label", "テンプレートから作る")];
    TEMPLATES.forEach(function (t) {
      items.push(btn(null, t.name, function () { closeMenus(); createNote(C.fillTpl(t.title), { body: C.fillTpl(t.body) }); }));
    });
    var mine = userTemplates();
    if (mine.length) {
      items.push(el("div", "nb-menu-label", "自分のテンプレート"));
      mine.forEach(function (n) {
        items.push(btn(null, C.titleOf(n), function () {
          closeMenus();
          var folder = S.view.kind === "folder" && S.view.value !== C.TPL_FOLDER ? S.view.value : "";
          createNote("", { body: C.fillTpl(n.body), folder: folder });
        }));
      });
    }
    m.replaceChildren.apply(m, items);
  }
  function closeMenus() { $("nb-new-menu").hidden = true; $("nb-more-menu").hidden = true; disarmDelete(); }
  $("nb-btn-new").addEventListener("click", function (ev) { ev.stopPropagation(); var o = $("nb-new-menu").hidden; closeMenus(); if (o) { renderNewMenu(); $("nb-new-menu").hidden = false; } });
  $("nb-btn-more").addEventListener("click", function (ev) { ev.stopPropagation(); var o = $("nb-more-menu").hidden; closeMenus(); $("nb-more-menu").hidden = !o; });
  document.addEventListener("click", function (ev) { if (!ev.target.closest || !ev.target.closest(".nb-newwrap")) closeMenus(); });

  var delArmed = null;
  function disarmDelete() { clearTimeout(delArmed); delArmed = null; var d = $("nb-del"); d.classList.remove("armed"); d.textContent = "削除"; }
  $("nb-more-menu").addEventListener("click", function (ev) {
    var b = ev.target.closest("button[data-act]"); if (!b) return;
    ev.stopPropagation();
    var act = b.getAttribute("data-act");
    if (act === "del") {
      if (!delArmed) { b.classList.add("armed"); b.textContent = "もう一度押すと削除"; delArmed = setTimeout(disarmDelete, 3500); return; }
      closeMenus(); deleteCurrent(); return;
    }
    closeMenus();
    if (act === "md") exportOne();
    else if (act === "copy") copyText("# " + C.titleOf(S.cur) + "\n\n" + (S.cur.body || ""), "Markdown をコピーしました");
    else if (act === "hist") openSide("hist");
  });
  function deleteCurrent() {
    if (!S.cur) return;
    var id = S.curId, had = !!Store.get(id);
    clearTimeout(S.timer); S.dirty = false;
    S.curId = null; S.cur = null; showNote(); $("nb-app").classList.remove("nb-show-ed");
    if (had) C.deleteNote(id).then(function () { C.toast("削除しました（変更履歴には残っています）"); }, function () { C.toast("削除できませんでした"); });
  }
  function copyText(text, okMsg) {
    var done = function () { C.toast(okMsg); };
    function fallback() {
      var t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select();
      try { document.execCommand("copy"); done(); } catch (e) { C.toast("コピーできませんでした"); }
      t.remove();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
  }

  /* ---------- 書式ツールバー ---------- */
  function replaceSel(text, selStart, selEnd) {
    var t = ta(), s = t.selectionStart, e = t.selectionEnd;
    t.focus();
    t.setRangeText(text, s, e, "end");
    if (selStart !== undefined) t.setSelectionRange(s + selStart, s + (selEnd === undefined ? selStart : selEnd));
    markDirty();
  }
  function wrap(before, after, ph) {
    var t = ta(), sel = t.value.slice(t.selectionStart, t.selectionEnd) || ph;
    replaceSel(before + sel + after, before.length, before.length + sel.length);
  }
  function prefixLines(prefix, numbered) {
    var t = ta(), v = t.value;
    var s = v.lastIndexOf("\n", t.selectionStart - 1) + 1;
    var e = v.indexOf("\n", t.selectionEnd); if (e < 0) e = v.length;
    var out = v.slice(s, e).split("\n").map(function (ln, i) { return (numbered ? (i + 1) + ". " : prefix) + ln; }).join("\n");
    t.focus(); t.setSelectionRange(s, e); t.setRangeText(out, s, e, "end"); markDirty();
  }
  function insertBlock(text, cursorOffset) {
    var t = ta(), v = t.value, s = t.selectionStart;
    var pre = s > 0 && v[s - 1] !== "\n" ? "\n" : "";
    t.focus(); t.setRangeText(pre + text, s, t.selectionEnd, "end");
    if (cursorOffset !== undefined) { var p = s + pre.length + cursorOffset; t.setSelectionRange(p, p); }
    markDirty();
  }
  var FMT = {
    h: function () { prefixLines("## "); },
    b: function () { wrap("**", "**", "太字"); },
    i: function () { wrap("*", "*", "斜体"); },
    s: function () { wrap("~~", "~~", "取り消し"); },
    ul: function () { prefixLines("- "); },
    ol: function () { prefixLines("", true); },
    task: function () { prefixLines("- [ ] "); },
    quote: function () { prefixLines("> "); },
    callout: function () { insertBlock("> [!note] タイトル\n> 内容\n", 10); },
    wl: function () { wrap("[[", "]]", "ノート名"); },
    link: function () { var t = ta(), sel = t.value.slice(t.selectionStart, t.selectionEnd) || "リンクの文字"; replaceSel("[" + sel + "](https://)", sel.length + 3, sel.length + 11); },
    code: function () { var t = ta(), sel = t.value.slice(t.selectionStart, t.selectionEnd); if (sel.indexOf("\n") >= 0 || !sel) insertBlock("```\n" + (sel || "") + "\n```\n", 4); else wrap("`", "`", ""); },
    table: function () { insertBlock("| 項目 | 内容 |\n| --- | --- |\n|  |  |\n", 2); },
    hr: function () { insertBlock("\n---\n"); },
    img: function () { $("nb-file").click(); }
  };
  $("nb-toolbar").addEventListener("click", function (ev) {
    var b = ev.target.closest("button[data-fmt]"); if (!b || !S.cur) return;
    FMT[b.getAttribute("data-fmt")]();
  });

  /* 画像：端末に保存して attach:ID で参照 */
  function addImages(files) {
    files = files.filter(function (f) { return /^image\/(png|jpeg|gif|webp)$/.test(f.type); });
    if (!files.length) return;
    files.forEach(function (f) {
      if (f.size > 15 * 1024 * 1024) { C.toast("画像が大きすぎます（15MB まで）"); return; }
      C.addAttach(f).then(function (id) {
        var name = f.name ? f.name.replace(/\.[^.]+$/, "").replace(/[\[\]]/g, "") : "画像";
        insertBlock("![" + name + "](attach:" + id + ")\n");
      }, function () { C.toast("画像を追加できませんでした"); });
    });
  }
  $("nb-file").addEventListener("change", function (ev) { addImages([].slice.call(ev.target.files || [])); ev.target.value = ""; });
  ta().addEventListener("paste", function (ev) {
    var files = [].slice.call((ev.clipboardData && ev.clipboardData.files) || []);
    if (files.some(function (f) { return /^image\//.test(f.type); })) { ev.preventDefault(); addImages(files); }
  });
  ta().addEventListener("dragover", function (ev) { if (ev.dataTransfer && [].slice.call(ev.dataTransfer.types || []).indexOf("Files") >= 0) { ev.preventDefault(); ta().classList.add("drop"); } });
  ta().addEventListener("dragleave", function () { ta().classList.remove("drop"); });
  ta().addEventListener("drop", function (ev) {
    ta().classList.remove("drop");
    var files = [].slice.call((ev.dataTransfer && ev.dataTransfer.files) || []);
    if (files.length) { ev.preventDefault(); addImages(files); }
  });

  /* キー操作 */
  $("nb-ed-title").addEventListener("input", markDirty);
  ta().addEventListener("input", markDirty);
  $("nb-ed-title").addEventListener("keydown", function (ev) { if (ev.key === "Enter" && !ev.isComposing) { ev.preventDefault(); ta().focus(); } });
  ta().addEventListener("keydown", function (ev) {
    if (ev.isComposing) return;
    var mod = ev.ctrlKey || ev.metaKey;
    if (mod && !ev.shiftKey && (ev.key === "b" || ev.key === "B")) { ev.preventDefault(); FMT.b(); return; }
    if (mod && !ev.shiftKey && (ev.key === "i" || ev.key === "I")) { ev.preventDefault(); FMT.i(); return; }
    var t = ev.target;
    if (ev.key === "Tab") {
      var v = t.value, s = v.lastIndexOf("\n", t.selectionStart - 1) + 1, nl = v.indexOf("\n", s), line = v.slice(s, nl < 0 ? v.length : nl);
      if (/^\s*([-*+]|\d+[.)])\s/.test(line)) {
        ev.preventDefault();
        var keep = t.selectionStart;
        if (ev.shiftKey) { var m = /^( {1,2}|\t)/.exec(line); if (m) { t.setRangeText("", s, s + m[0].length, "preserve"); t.setSelectionRange(Math.max(s, keep - m[0].length), Math.max(s, keep - m[0].length)); } }
        else { t.setRangeText("  ", s, s, "preserve"); t.setSelectionRange(keep + 2, keep + 2); }
        markDirty();
      }
      return;
    }
    if (ev.key === "Enter" && !ev.shiftKey && !mod) {
      var pos = t.selectionStart;
      if (pos !== t.selectionEnd) return;
      var st = t.value.lastIndexOf("\n", pos - 1) + 1, cur = t.value.slice(st, pos);
      var mm = /^(\s*)([-*+] \[[ xX]\] |[-*+] |\d+[.)] |> )(.*)$/.exec(cur);
      if (!mm) return;
      ev.preventDefault();
      if (!mm[3].trim()) { t.setRangeText("", st, pos, "end"); markDirty(); return; }
      var bullet = mm[2].replace(/\[[xX]\]/, "[ ]");
      var num = /^(\d+)([.)]) $/.exec(bullet); if (num) bullet = (+num[1] + 1) + num[2] + " ";
      t.setRangeText("\n" + mm[1] + bullet, pos, pos, "end"); markDirty();
    }
  });
  document.addEventListener("keydown", function (ev) {
    if (!S.active) return;
    if ((ev.ctrlKey || ev.metaKey) && (ev.key === "k" || ev.key === "K")) {
      ev.preventDefault(); $("nb-app").classList.remove("nb-show-ed"); $("nb-search").focus(); $("nb-search").select();
    }
    if (ev.key === "Escape") { closeMenus(); if (S.side) closeSide(); }
  });
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", function () { if (document.hidden) flush(); });
  window.addEventListener("resize", function () { if (S.cur) applyMode(); });

  /* プレビュー内の操作 */
  $("nb-ed-preview").addEventListener("click", function (ev) {
    var t = ev.target;
    if (t.matches && t.matches("input[type=checkbox][data-idx]")) {
      var idx = C.taskLineIndexes(ta().value)[+t.getAttribute("data-idx")];
      var lines = ta().value.split("\n");
      if (idx !== undefined) {
        lines[idx] = lines[idx].replace(/\[([ xX])\]/, function (_, c) { return c === " " ? "[x]" : "[ ]"; });
        ta().value = lines.join("\n"); markDirty(); renderPreview();
      }
      return;
    }
    var wl = t.closest && t.closest("a.nb-wl");
    if (wl) { ev.preventDefault(); openByTitle(wl.getAttribute("data-wl")); return; }
    var tag = t.closest && t.closest(".nb-hashtag");
    if (tag) setView("tag", tag.getAttribute("data-tag"));
  });
  document.querySelectorAll("#nb-ed .seg button").forEach(function (b) { b.addEventListener("click", function () { setMode(b.getAttribute("data-mode")); }); });
  $("nb-btn-pin").addEventListener("click", function () {
    if (!S.cur) return;
    S.cur.pinned = !S.cur.pinned; S.cur.title = $("nb-ed-title").value; S.cur.body = ta().value;
    $("nb-btn-pin").setAttribute("aria-pressed", S.cur.pinned ? "true" : "false"); $("nb-btn-pin").textContent = S.cur.pinned ? "★" : "☆";
    clearTimeout(S.timer); save();
  });
  $("nb-folder").addEventListener("change", function () {
    if (!S.cur) return;
    S.cur.folder = $("nb-folder").value.trim().replace(/^\/+|\/+$/g, "").replace(/\/{2,}/g, "/");
    $("nb-folder").value = S.cur.folder;
    S.cur.title = $("nb-ed-title").value; S.cur.body = ta().value;
    clearTimeout(S.timer); save();
    C.toast(S.cur.folder ? "「" + S.cur.folder + "」に移しました" : "フォルダから外しました");
  });
  $("nb-btn-back").addEventListener("click", function () { flush(); $("nb-app").classList.remove("nb-show-ed"); });
  $("nb-btn-today").addEventListener("click", function () { openDaily(C.todayKey()); });
  $("nb-search").addEventListener("input", function (ev) { S.q = ev.target.value; renderList(); });
  $("nb-nav-open").addEventListener("click", function () { $("nb-nav").classList.add("nb-open"); });
  $("nb-nav-close").addEventListener("click", function () { $("nb-nav").classList.remove("nb-open"); });
  document.querySelectorAll(".nb-nav .nb-navitem[data-view]").forEach(function (b) { b.addEventListener("click", function () { setView(b.getAttribute("data-view")); }); });

  /* ---------- 書き出し ---------- */
  function saveFile(filename, blob) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }
  function exportOne() {
    if (!S.cur) return;
    flush();
    var n = Store.get(S.curId) || S.cur;
    saveFile(C.safeName(C.titleOf(n)) + ".md", new Blob([C.toFile(n)], { type: "text/markdown" }));
  }
  function exportAll() {
    var notes = allNotes();
    if (!notes.length) { C.toast("書き出すノートがありません"); return; }
    C.toast("書き出しを準備しています…");
    (window.JSZip ? Promise.resolve() : C.loadScript("lib/jszip.min.js")).then(function () {
      var zip = new window.JSZip(), used = {}, need = {};
      notes.forEach(function (n) {
        var dir = C.folderOf(n).split("/").filter(Boolean).map(C.safeName).join("/");
        var base = (dir ? dir + "/" : "") + C.safeName(C.titleOf(n)), name = base + ".md", k = 2;
        while (used[name]) name = base + " (" + (k++) + ").md";
        used[name] = true;
        zip.file(name, C.toFile(n));
        String(n.body || "").replace(/attach:([\w-]+)/g, function (_, id) { need[id] = true; });
      });
      return Store.files().then(function (rows) {
        rows.forEach(function (r) { if (need[r.id] && r.blob) zip.file("_attachments/" + r.id + "-" + C.safeName(r.name), r.blob); });
        return zip.generateAsync({ type: "blob" });
      });
    }).then(function (blob) { saveFile("daybook-" + C.todayKey() + ".zip", blob); }).catch(function (e) { console.error(e); C.toast("書き出しを準備できませんでした"); });
  }
  $("nb-export-all").addEventListener("click", exportAll);

  /* 読み込み（.md / .zip） */
  function importFiles(files) {
    var tasks = [];
    files.forEach(function (f) {
      if (/\.zip$/i.test(f.name)) {
        tasks.push((window.JSZip ? Promise.resolve() : C.loadScript("lib/jszip.min.js")).then(function () { return window.JSZip.loadAsync(f); }).then(function (zip) {
          var inner = [];
          zip.forEach(function (path, entry) {
            if (entry.dir || !/\.(md|markdown|txt)$/i.test(path) || /^_attachments\//.test(path)) return;
            inner.push(entry.async("string").then(function (text) { return { path: path, text: text }; }));
          });
          var atts = [];
          zip.forEach(function (path, entry) {
            var m = /^_attachments\/(a[\w]+)-(.*)$/.exec(path);
            if (m && !entry.dir) atts.push(entry.async("blob").then(function (blob) { return Store.putFile({ id: m[1], name: m[2], type: "image/*", blob: blob, created_at: new Date().toISOString(), file_id: null }); }));
          });
          return Promise.all(atts).then(function () { return Promise.all(inner); });
        }));
      } else {
        tasks.push(f.text().then(function (text) { return [{ path: f.name, text: text }]; }));
      }
    });
    return Promise.all(tasks).then(function (groups) {
      var rows = [].concat.apply([], groups), saved = 0;
      var chain = Promise.resolve();
      rows.forEach(function (r) {
        var meta = C.fromFile(r.text);
        var parts = r.path.split("/"), file = parts.pop().replace(/\.(md|markdown|txt)$/i, "");
        var id = meta.id && /^[\w-]+$/.test(meta.id) ? meta.id : C.newId();
        var existing = Store.raw(id);
        if (existing && existing.updated_at && meta.updated && existing.updated_at >= meta.updated) return;
        chain = chain.then(function () {
          return C.saveNote({ id: id, title: meta.title || file, body: meta.body, folder: meta.folder !== undefined ? meta.folder : parts.join("/"), pinned: meta.pinned === true, daily: meta.daily || null, by: meta.by || "me", created_at: meta.created }).then(function () { saved++; });
        });
      });
      return chain.then(function () { return saved; });
    });
  }

  /* ---------- 右の引き出し（変更履歴） ---------- */
  function closeSide() { S.side = null; $("nb-side").hidden = true; }
  $("nb-side-close").addEventListener("click", closeSide);
  function openSide(kind) {
    if (!S.cur) return;
    flush();
    S.side = kind;
    $("nb-side").hidden = false;
    var body = $("nb-side-body");
    body.textContent = "";
    $("nb-side-title").textContent = "変更履歴";
    buildHist(body);
  }
  function buildHist(body) {
    var id = S.curId;
    body.appendChild(el("p", "small", "書き始めてから 15 分ごとに、それまでの版がこの端末に残ります。"));
    var list = el("div", "hist-list"); list.textContent = "読み込み中…"; body.appendChild(list);
    Store.hist(id).then(function (rows) {
      if (S.curId !== id || S.side !== "hist") return;
      list.textContent = "";
      if (!rows.length) { list.appendChild(el("p", "small", "まだ前の版はありません。")); return; }
      rows.forEach(function (r) {
        var item = el("div", "hist-item");
        var d = new Date(r.at);
        item.append(el("span", "hist-when", C.fShort.format(d) + " " + C.fTime.format(d) + " の版"), el("span", "hist-snip", (r.title ? r.title + "：" : "") + String(r.body || "").replace(/\s+/g, " ").slice(0, 80)));
        var view = el("div", "hist-view nb-preview"); view.hidden = true;
        var row = el("div", "row wrap");
        row.append(btn("btn", "中身を見る", function () {
          view.hidden = !view.hidden;
          if (!view.hidden && !view.childNodes.length) { view.innerHTML = C.toHTML(r.body); view.querySelectorAll("input").forEach(function (x) { x.disabled = true; }); }
        }), btn("btn", "この版に戻す", function () {
          if (S.curId !== id) return;
          if (Store.get(id)) Store.addHist(Store.get(id));
          $("nb-ed-title").value = r.title || ""; ta().value = r.body || "";
          markDirty(); if (S.mode !== "edit") renderPreview();
          C.toast("前の版に戻しました（今の版は履歴に残しています）");
        }));
        item.append(row, view);
        list.appendChild(item);
      });
    }, function () { list.textContent = "履歴を読み込めませんでした。"; });
  }

  window.Notes = {
    show: function (on) {
      S.active = on;
      if (on) { C.setupMarked(); renderNav(); renderList(); if (S.cur) applyMode(); }
      else flush();
    },
    open: function (id) { open(id); },
    openDaily: openDaily,
    flush: flush,
    exportAll: exportAll,
    importFiles: importFiles,
    current: function () { return S.curId; }
  };
})();
