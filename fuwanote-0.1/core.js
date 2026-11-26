/* Daybook：共通の道具（日付・タグ・Markdown 表示・ノートの保存） */
(function () {
  "use strict";
  var Store = window.Store;
  var DAY = 86400000;
  var fKey = new Intl.DateTimeFormat("sv-SE");
  var fWd = new Intl.DateTimeFormat("ja-JP", { weekday: "short" });
  var fShort = new Intl.DateTimeFormat("ja-JP", { month: "numeric", day: "numeric" });
  var fTime = new Intl.DateTimeFormat("ja-JP", { hour: "2-digit", minute: "2-digit" });
  var fLong = new Intl.DateTimeFormat("ja-JP", { year: "numeric", month: "long", day: "numeric", weekday: "short" });

  var C = {
    DAY: DAY, fKey: fKey, fWd: fWd, fShort: fShort, fTime: fTime, fLong: fLong,
    TPL_FOLDER: "テンプレート", DAILY_FOLDER: "デイリー", SCRATCH_FOLDER: "なぐり書き",
    DAILY_TEMPLATE: "## メモ\n\n\n## やること\n- [ ] \n\n## 学んだこと\n\n",
    CALLOUT_NAMES: { note: "メモ", info: "情報", tip: "ヒント", success: "完了", question: "質問", todo: "TODO", warning: "注意", caution: "注意", danger: "危険", important: "重要", example: "例", quote: "引用", abstract: "要約", summary: "要約" }
  };

  C.$ = function (id, doc) { return (doc || document).getElementById(id); };
  C.el = function (tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  };
  C.btn = function (cls, text, onClick) {
    var b = C.el("button", cls, text); b.type = "button";
    if (onClick) b.addEventListener("click", onClick);
    return b;
  };
  C.esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var toastTimer = null;
  C.toast = function (msg) {
    var t = document.getElementById("toast"); if (!t) return;
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 3800);
  };
  C.todayKey = function () { return fKey.format(new Date()); };
  C.dailyTitle = function (key) { return key + "（" + fWd.format(new Date(key + "T12:00:00")) + "）"; };
  C.scratchTitle = function (key) { var d = new Date(key + "T12:00:00"); return "なぐり書き " + (d.getMonth() + 1) + "/" + d.getDate() + "（" + fWd.format(d) + "）"; };
  C.newId = function (p) { return (p || "n") + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); };
  C.loadScript = function (src) {
    return new Promise(function (res, rej) {
      var s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s);
    });
  };
  C.titleOf = function (n) { return (n && n.title && String(n.title).trim()) || "無題"; };
  C.folderOf = function (n) { return String((n && n.folder) || "").trim(); };
  C.savedLabel = function (n) { return n && n.updated_at ? fShort.format(new Date(n.updated_at)) + " " + fTime.format(new Date(n.updated_at)) + " 保存" : "未保存"; };

  var TAG_CH = "[^\\s#.,、。!?！？()（）\\[\\]「」『』:：;；'\"`]";
  C.TAG_CH = TAG_CH;
  C.tagsOf = function (body) {
    var out = {}, re = new RegExp("(^|[\\s(（])#(" + TAG_CH + "+)", "g"), m;
    var text = String(body || "").replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
    while ((m = re.exec(text))) if (!/^\d+$/.test(m[2])) out[m[2]] = true;
    return Object.keys(out);
  };
  C.linksOf = function (body) {
    var out = {}, re = /!?\[\[([^\]\n|]+)(?:\|[^\]\n]*)?\]\]/g, m;
    while ((m = re.exec(String(body || "")))) out[m[1].trim()] = true;
    return Object.keys(out);
  };
  C.findByTitle = function (t) {
    var key = String(t).trim().toLowerCase(), list = Store.notes();
    for (var i = 0; i < list.length; i++) if (C.titleOf(list[i]).toLowerCase() === key) return list[i].id;
    return null;
  };
  C.fillTpl = function (s, title) {
    var now = new Date();
    return String(s || "").replace(/\{\{date\}\}/g, fKey.format(now)).replace(/\{\{time\}\}/g, fTime.format(now)).replace(/\{\{title\}\}/g, title || "");
  };

  /* ---------- 保存 ---------- */
  var lastRev = {};
  /* n: 編集後のノート（id 必須）。中身が変わっていれば更新日時を進めて保存 */
  C.saveNote = function (n, opts) {
    opts = opts || {};
    var prev = Store.raw(n.id);
    var now = new Date().toISOString();
    if (prev && !prev.deleted && (prev.body !== n.body || prev.title !== n.title) && Date.now() - (lastRev[n.id] || 0) > 15 * 60000) {
      lastRev[n.id] = Date.now(); Store.addHist(prev).catch(function () {});
    }
    var row = Object.assign({}, prev || {}, {
      id: n.id,
      title: String(n.title || "").slice(0, 120),
      body: n.body || "",
      tags: C.tagsOf(n.body), links: C.linksOf(n.body),
      folder: C.folderOf(n), pinned: !!n.pinned,
      daily: n.daily || null, by: n.by || (prev && prev.by) || "me",
      created_at: (prev && prev.created_at) || n.created_at || now,
      updated_at: opts.keepTime && n.updated_at ? n.updated_at : now,
      deleted: false
    });
    return Store.put(row, "me").then(function (r) { C.afterLocalChange(); return r; });
  };
  C.deleteNote = function (id) {
    var prev = Store.raw(id); if (!prev) return Promise.resolve();
    Store.addHist(prev).catch(function () {});
    /* 同期のため「削除済み」として残す */
    return Store.put(Object.assign({}, prev, { deleted: true, updated_at: new Date().toISOString() }), "me").then(function () { C.afterLocalChange(); });
  };
  /* 同期モジュールが差し替える */
  C.afterLocalChange = function () {};

  /* 日付ノート・なぐり書き */
  C.ensureDaily = function (key) {
    var id = "d-" + key, n = Store.get(id);
    if (n) return Promise.resolve(n);
    return C.saveNote({ id: id, title: C.dailyTitle(key), body: C.DAILY_TEMPLATE, folder: C.DAILY_FOLDER, daily: key });
  };
  C.ensureScratch = function (key) {
    var id = "s-" + key, n = Store.get(id);
    if (n) return Promise.resolve(n);
    return C.saveNote({ id: id, title: C.scratchTitle(key), body: "", folder: C.SCRATCH_FOLDER });
  };

  /* ---------- やること（チェックボックス行） ---------- */
  C.taskLineIndexes = function (src) {
    var out = [], inCode = false;
    String(src || "").split("\n").forEach(function (ln, i) {
      if (/^\s*```/.test(ln)) { inCode = !inCode; return; }
      if (!inCode && /^\s*(?:[-*+]|\d+[.)])\s+\[[ xX]\]/.test(ln)) out.push(i);
    });
    return out;
  };
  C.tasksOf = function (n) {
    var lines = String(n.body || "").split("\n");
    return C.taskLineIndexes(n.body).map(function (i) {
      var m = /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s?(.*)$/.exec(lines[i]) || [];
      return { note: n, line: i, done: m[1] !== " ", text: (m[2] || "").trim() };
    }).filter(function (t) { return t.text; });
  };
  C.toggleTask = function (id, line) {
    var n = Store.get(id); if (!n) return Promise.resolve();
    var lines = String(n.body || "").split("\n");
    if (lines[line] === undefined) return Promise.resolve();
    lines[line] = lines[line].replace(/\[([ xX])\]/, function (_, c) { return c === " " ? "[x]" : "[ ]"; });
    return C.saveNote(Object.assign({}, n, { body: lines.join("\n") }));
  };
  /* 「## やること」見出しの下（なければ末尾）に追加。空の「- [ ] 」行があれば埋める */
  C.addTask = function (id, text) {
    var n = Store.get(id); if (!n) return Promise.resolve();
    var lines = String(n.body || "").split("\n");
    var h = -1;
    for (var i = 0; i < lines.length; i++) if (/^#{1,6}\s*(やること|TODO|ToDo|タスク)\s*$/.test(lines[i])) { h = i; break; }
    var item = "- [ ] " + text;
    if (h < 0) {
      while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
      lines.push(item, "");
    } else {
      var j = h + 1, last = h;
      while (j < lines.length && !/^#{1,6}\s/.test(lines[j])) {
        if (/^\s*[-*+]\s+\[[ xX]\]/.test(lines[j])) {
          if (/^\s*[-*+]\s+\[ \]\s*$/.test(lines[j])) { lines[j] = item; return C.saveNote(Object.assign({}, n, { body: lines.join("\n") })); }
          last = j;
        }
        j++;
      }
      lines.splice(last + 1, 0, item);
    }
    return C.saveNote(Object.assign({}, n, { body: lines.join("\n") }));
  };

  /* ---------- 添付画像（attach:ID） ---------- */
  var urlCache = {};
  C.attachURL = function (id) {
    if (urlCache[id]) return Promise.resolve(urlCache[id]);
    return Store.getFile(id).then(function (row) {
      if (row && row.blob) { urlCache[id] = URL.createObjectURL(row.blob); return urlCache[id]; }
      return C.fetchMissingAttach ? C.fetchMissingAttach(id).then(function (blob) {
        if (!blob) return null; urlCache[id] = URL.createObjectURL(blob); return urlCache[id];
      }) : null;
    });
  };
  C.addAttach = function (file) {
    var id = C.newId("a");
    return Store.putFile({ id: id, name: file.name || "画像", type: file.type, blob: file, created_at: new Date().toISOString(), file_id: null })
      .then(function () { C.afterLocalChange(); return id; });
  };

  /* ---------- Markdown 表示 ---------- */
  var MD = false;
  C.setupMarked = function () {
    if (MD || !window.marked || !window.DOMPurify) return;
    var tagStart = new RegExp("(^|[\\s(（])#" + TAG_CH);
    var tagTok = new RegExp("^#(" + TAG_CH + "+)");
    window.marked.use({
      gfm: true, breaks: true,
      extensions: [
        {
          name: "wikilink", level: "inline",
          start: function (src) { var i = src.indexOf("[["), j = src.indexOf("![["); if (j >= 0 && (i < 0 || j < i)) return j; return i < 0 ? undefined : i; },
          tokenizer: function (src) {
            var m = /^(!?)\[\[([^\]\n|]+)(?:\|([^\]\n]*))?\]\]/.exec(src);
            if (m) return { type: "wikilink", raw: m[0], embed: !!m[1], target: m[2].trim(), label: (m[3] || "").trim() };
          },
          renderer: function (t) {
            if (t.embed) return '<div class="nb-embed" data-embed="' + C.esc(t.target) + '"></div>';
            return '<a class="nb-wl' + (C.findByTitle(t.target) ? "" : " nb-missing") + '" data-wl="' + C.esc(t.target) + '">' + C.esc(t.label || t.target) + "</a>";
          }
        },
        {
          name: "hashtag", level: "inline",
          start: function (src) { var m = tagStart.exec(src); return m ? m.index + m[1].length : undefined; },
          tokenizer: function (src) {
            var m = tagTok.exec(src);
            if (m && !/^\d+$/.test(m[1])) return { type: "hashtag", raw: m[0], tag: m[1] };
          },
          renderer: function (t) { return '<span class="nb-hashtag" data-tag="' + C.esc(t.tag) + '">#' + C.esc(t.tag) + "</span>"; }
        }
      ]
    });
    window.DOMPurify.addHook("afterSanitizeAttributes", function (node) {
      if (node.tagName === "A" && node.hasAttribute("href")) {
        var h = node.getAttribute("href");
        if (/^(https?:|mailto:)/i.test(h)) { node.setAttribute("target", "_blank"); node.setAttribute("rel", "noopener"); }
        else node.removeAttribute("href");
      }
      if (node.tagName === "IMG") {
        var s = node.getAttribute("src") || "";
        var m = /^attach:([\w-]+)$/.exec(s);
        if (m) { node.setAttribute("data-attach", m[1]); node.removeAttribute("src"); }
        else if (!/^data:image\//.test(s) && !/^https:\/\//.test(s)) node.removeAttribute("src");
        node.setAttribute("loading", "lazy");
      }
    });
    MD = true;
  };
  function fallbackHTML(md) {
    var out = [], lines = String(md || "").split("\n"), inCode = false, code = [];
    function inline(t) {
      return C.esc(t).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/`([^`]+)`/g, "<code>$1</code>")
        .replace(/!\[([^\]]*)\]\(attach:([\w-]+)\)/g, '<img alt="$1" data-attach="$2">')
        .replace(/\[\[([^\]\n|]+)\]\]/g, function (_, t2) { return '<a class="nb-wl" data-wl="' + t2.trim() + '">' + t2.trim() + "</a>"; })
        .replace(/(https:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
    }
    lines.forEach(function (ln) {
      if (/^```/.test(ln)) { if (inCode) { out.push("<pre><code>" + C.esc(code.join("\n")) + "</code></pre>"); code = []; } inCode = !inCode; return; }
      if (inCode) { code.push(ln); return; }
      var m;
      if ((m = /^(#{1,5})\s+(.*)$/.exec(ln))) out.push("<h" + m[1].length + ">" + inline(m[2]) + "</h" + m[1].length + ">");
      else if ((m = /^\s*[-*]\s+\[([ xX])\]\s?(.*)$/.exec(ln))) out.push('<ul><li><input type="checkbox"' + (m[1] !== " " ? " checked" : "") + "> " + inline(m[2]) + "</li></ul>");
      else if ((m = /^\s*[-*]\s+(.*)$/.exec(ln))) out.push("<ul><li>" + inline(m[1]) + "</li></ul>");
      else if (ln.trim()) out.push("<p>" + inline(ln) + "</p>");
    });
    return out.join("");
  }
  C.toHTML = function (md) {
    if (MD) {
      try {
        return window.DOMPurify.sanitize(window.marked.parse(String(md || "")), { ADD_ATTR: ["data-wl", "data-tag", "data-embed", "target"], ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|attach|data):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i });
      } catch (e) { console.warn(e); }
    }
    return fallbackHTML(md);
  };
  /* 表示後の飾りつけ：チェック、コールアウト、埋め込み、画像、コード */
  C.decorate = function (box, depth, curId) {
    box.querySelectorAll("li > input[type=checkbox]").forEach(function (cb, i) {
      cb.removeAttribute("disabled");
      cb.setAttribute("data-idx", String(i));
      var li = cb.parentElement; li.classList.add("nb-task"); if (cb.checked) li.classList.add("nb-done");
    });
    box.querySelectorAll("blockquote").forEach(function (bq) {
      var p = bq.firstElementChild;
      if (!p || p.tagName !== "P") return;
      var m = /^\s*\[!(\w+)\][+-]?[ \t]*([^\n<]*)(?:<br>\n?)?/.exec(p.innerHTML);
      if (!m) return;
      var type = m[1].toLowerCase();
      p.innerHTML = p.innerHTML.slice(m[0].length);
      var box2 = C.el("div", "nb-callout nb-c-" + type.replace(/[^a-z]/g, ""));
      var t = C.el("div", "nb-callout-title");
      t.innerHTML = m[2].trim() ? m[2].trim() : C.esc(C.CALLOUT_NAMES[type] || type);
      box2.appendChild(t);
      while (bq.firstChild) box2.appendChild(bq.firstChild);
      if (p.parentNode === box2 && !p.textContent.trim() && !p.querySelector("img")) p.remove();
      bq.replaceWith(box2);
    });
    box.querySelectorAll("div.nb-embed[data-embed]").forEach(function (d) {
      var title = d.getAttribute("data-embed"), id = C.findByTitle(title);
      d.textContent = "";
      var head = C.el("div", "nb-embed-head");
      var a = C.el("a", "nb-wl" + (id ? "" : " nb-missing"), title); a.setAttribute("data-wl", title);
      head.append("埋め込み：", a);
      d.appendChild(head);
      if (!id) { d.appendChild(C.el("div", "small", "このノートはまだありません")); return; }
      if (depth >= 1 || id === curId) return;
      var inner = C.el("div"); inner.innerHTML = C.toHTML(Store.get(id).body);
      inner.querySelectorAll("div.nb-embed").forEach(function (x) { x.remove(); });
      inner.querySelectorAll("input[type=checkbox]").forEach(function (x) { x.disabled = true; });
      C.decorate(inner, 1, curId);
      d.appendChild(inner);
    });
    box.querySelectorAll("img[data-attach]").forEach(function (img) {
      var id = img.getAttribute("data-attach");
      C.attachURL(id).then(function (u) { if (u) img.src = u; else img.alt = "（画像が見つかりません）"; }, function () {});
    });
    var codes = box.querySelectorAll("pre code");
    if (codes.length) {
      var hl = function () { codes.forEach(function (c) { try { window.hljs.highlightElement(c); } catch (e) {} }); };
      if (window.hljs) hl(); else C.loadScript("lib/highlight.min.js").then(hl, function () {});
    }
  };

  /* ---------- 書き出し用 Markdown ---------- */
  C.safeName = function (s) { return String(s || "無題").replace(/[\\/:*?"<>|#^\[\]]/g, "_").replace(/^\.+/, "").trim().slice(0, 80) || "無題"; };
  function yq(s) { return JSON.stringify(String(s)); }
  /* Drive 同期と書き出しで共通の形式（先頭に属性、その下に本文） */
  C.toFile = function (n) {
    var fm = ["---", "id: " + n.id, "title: " + yq(n.title || "")];
    if (C.folderOf(n)) fm.push("folder: " + yq(C.folderOf(n)));
    if ((n.tags || []).length) fm.push("tags: [" + n.tags.map(yq).join(", ") + "]");
    if (n.pinned) fm.push("pinned: true");
    if (n.daily) fm.push("daily: " + n.daily);
    if (n.by && n.by !== "me") fm.push("by: " + n.by);
    if (n.created_at) fm.push("created: " + n.created_at);
    if (n.updated_at) fm.push("updated: " + n.updated_at);
    fm.push("---", "");
    return fm.join("\n") + (n.body || "");
  };
  C.fromFile = function (text) {
    var s = String(text || "").replace(/^﻿/, "").replace(/\r\n/g, "\n");
    var out = { body: s };
    var m = /^---\n([\s\S]*?)\n---\n?/.exec(s);
    if (!m) return out;
    out.body = s.slice(m[0].length);
    m[1].split("\n").forEach(function (ln) {
      var k = /^(\w+):\s*(.*)$/.exec(ln); if (!k) return;
      var v = k[2].trim();
      var val;
      if (/^".*"$/.test(v)) { try { val = JSON.parse(v); } catch (e) { val = v.slice(1, -1); } }
      else if (/^\[.*\]$/.test(v)) { try { val = JSON.parse(v); } catch (e) { val = v.slice(1, -1).split(",").map(function (x) { return x.trim().replace(/^"|"$/g, ""); }).filter(Boolean); } }
      else if (v === "true") val = true;
      else if (v === "false") val = false;
      else val = v;
      out[k[1]] = val;
    });
    return out;
  };

  window.C = C;
})();
