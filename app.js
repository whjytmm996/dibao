/* 底稿 — 个人记录 / 复盘 / 沉淀
 * 纯前端、单机、数据存 localStorage，导出的 JSON 就是全部数据。
 * 无框架、无依赖，直接改这一份文件即可扩展。
 */
(function () {
  'use strict';

  /* ================= 常量 ================= */
  var KEY = 'dibao.v1';
  var BAK = 'dibao.v1.bak';
  var WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  var PLACEHOLDER = {
    flow: '记一句…',
    idea: '突然想到…',
    todo: '要做什么…'
  };

  /* ================= 工具 ================= */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function nl2br(s) { return esc(s).replace(/\n/g, '<br>'); }
  function clamp(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n) + '…' : s; }

  // 去掉 @某人 和 #标签，只留正文（卡片标题用）
  /* 中文里 @人名 后面常直接跟「今天 / 周五」而不空格：
     «答应@李四今天把报价发过去» 若整段当一个令牌，人档案就会存成「李四今天把报价发过去」。
     所以在时间词前切断：@ 只吃名字，后面的时间照旧留在正文里。 */
  function refName(tok) {
    tok = String(tok || '');
    var m = TIME_WORDS.exec(tok);
    if (m && m.index > 0) tok = tok.slice(0, m.index);
    return tok.length > 12 ? tok.slice(0, 12) : tok;
  }

  function stripRefs(s) {
    return String(s || '')
      .replace(/[@#]([^\s@#，。,.!?！？、；;：:]+)/g, function (all, tok) {
        return String(tok).slice(refName(tok).length);
      })
      .replace(/\s+/g, ' ')
      .trim();
  }

  /* 待办正文保留人名：@名字 只去掉 @、留下名字；#标签仍摘掉。
     卡片标题 / 备注这类只留纯正文的地方继续用 stripRefs。 */
  function refsToNames(s) {
    return String(s || '')
      .replace(/#([^\s#@，。,.!?！？、；;：:]+)/g, '')
      .replace(/@([^\s@#，。,.!?！？、；;：:]+)/g, function (all, tok) {
        var n = refName(tok);
        return n + tok.slice(n.length);
      })
      .replace(/\s+/g, ' ')
      .trim();
  }

  /* 搜索：多词 AND 匹配 + 命中高亮 */
  function splitTerms(q) {
    return String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  }
  function hit(text, ts) {
    if (!ts.length) return false;
    var t = String(text || '').toLowerCase();
    for (var i = 0; i < ts.length; i++) if (t.indexOf(ts[i]) < 0) return false;
    return true;
  }
  function hitList(arr, ts) { return hit((arr || []).join(' '), ts); }

  function hl(text, ts) {
    var s = String(text == null ? '' : text);
    if (!ts.length) return esc(s);
    var low = s.toLowerCase();
    var ranges = [];
    ts.forEach(function (t) {
      var i = low.indexOf(t), guard = 0;
      while (i >= 0 && guard++ < 50) {
        ranges.push([i, i + t.length]);
        i = low.indexOf(t, i + Math.max(1, t.length));
      }
    });
    if (!ranges.length) return esc(s);
    ranges.sort(function (a, b) { return a[0] - b[0]; });
    var merged = [];
    ranges.forEach(function (r) {
      var last = merged[merged.length - 1];
      if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
      else merged.push([r[0], r[1]]);
    });
    var out = '', pos = 0;
    merged.forEach(function (r) {
      out += esc(s.slice(pos, r[0])) + '<mark class="hl">' + esc(s.slice(r[0], r[1])) + '</mark>';
      pos = r[1];
    });
    return out + esc(s.slice(pos));
  }

  // 长文本只保留命中附近的一段
  function snip(text, ts, max) {
    var s = String(text || ''), low = s.toLowerCase();
    max = max || 90;
    if (s.length <= max) return s;
    var at = -1;
    for (var i = 0; i < ts.length && at < 0; i++) at = low.indexOf(ts[i]);
    if (at < 0) return s.slice(0, max) + '…';
    var start = Math.max(0, at - Math.floor(max / 3));
    var end = Math.min(s.length, start + max);
    return (start > 0 ? '…' : '') + s.slice(start, end) + (end < s.length ? '…' : '');
  }

  function dayKey(ts) {
    var d = new Date(ts);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function hm(ts) {
    var d = new Date(ts);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function startOfDay(ts) { var d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function weekStartOf(ts) {
    var d = new Date(startOfDay(ts));
    var wd = (d.getDay() + 6) % 7; // 周一为一周开始
    d.setDate(d.getDate() - wd);
    return d.getTime();
  }
  function dayLabel(ts) {
    var k = dayKey(ts), now = dayKey(Date.now());
    if (k === now) return '今天';
    if (k === dayKey(Date.now() - 86400000)) return '昨天';
    var d = new Date(ts);
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + WEEKDAYS[d.getDay()];
  }
  function md(ts) { var d = new Date(ts); return (d.getMonth() + 1) + '月' + d.getDate() + '日'; }
  function relTime(ts) {
    if (!ts) return '';
    var diff = Date.now() - ts;
    if (diff < 60000) return '刚刚';
    if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
    if (diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前';
    var days = Math.floor(diff / 86400000);
    if (days < 30) return days + ' 天前';
    return md(ts);
  }
  function relDays(ts) {
    if (!ts) return '';
    var days = Math.floor((Date.now() - ts) / 86400000);
    if (days <= 0) return '今天联系过';
    if (days === 1) return '昨天联系过';
    return days + ' 天前联系过';
  }
  function debounce(fn, ms) {
    var t;
    return function () {
      var args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, ms);
    };
  }

  /* ---------- 承诺的到期日 ----------
   * 只认写法明确的说法（今天 / 明天 / 周五 / 月底 / 3月5日 / 15号），认不出就返回 0。
   * 基准取「写下这句话的那天」，所以三个月前写的「周五」也能算出当时指哪一天。
   * 认错了比不认更烦，所以这里宁可返回 0。
   */
  var WEEK_MAP = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 0, '天': 0 };

  function endOfDay(ts) {
    var d = new Date(ts);
    d.setHours(23, 59, 59, 999);
    return d.getTime();
  }

  function parseDue(word, baseTs) {
    var s = String(word || '').replace(/\s+/g, '');
    if (!s) return 0;

    // 手动选日期存的是 ISO（YYYY-MM-DD），它是绝对日期，不再相对 created 推算
    var iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (iso) {
      var Y = Number(iso[1]), M = Number(iso[2]), D = Number(iso[3]);
      var exact = new Date(Y, M - 1, D);
      if (exact.getFullYear() !== Y || exact.getMonth() !== M - 1 || exact.getDate() !== D) return 0;
      return endOfDay(exact.getTime());
    }

    if (s.length > 9) return 0;
    var base = new Date(baseTs || Date.now());
    var y = base.getFullYear(), m = base.getMonth(), day = base.getDate();
    var mm;

    function at(n) { return endOfDay(new Date(y, m, day + n).getTime()); }
    function ymd(M, D) {
      if (M < 1 || M > 12 || D < 1 || D > 31) return 0;
      var d = new Date(y, M - 1, D);
      if (d.getMonth() !== M - 1 || d.getDate() !== D) return 0;   // 2月30日这种直接不认
      return endOfDay(d.getTime());
    }

    if (['今天', '今晚', '今夜', '今日', '当天'].indexOf(s) >= 0) return at(0);
    if (['明早', '明天', '明日'].indexOf(s) >= 0) return at(1);
    if (s === '后天') return at(2);
    if (s === '大后天') return at(3);

    if (/^(这周|本周|这个星期|这礼拜)$/.test(s)) return at(6 - (base.getDay() + 6) % 7);   // 本周日
    if (/^(下周|下个星期|下礼拜)$/.test(s)) return at(6 - (base.getDay() + 6) % 7 + 7);
    if (/^(周末|这周末|本周末)$/.test(s)) {
      var wd = base.getDay();                                    // 周日 = 0
      return at(wd === 0 ? 0 : 7 - wd);
    }
    if (/^(月底|月末)$/.test(s)) return endOfDay(new Date(y, m + 1, 0).getTime());
    if (/^(下(个)?月)$/.test(s)) return endOfDay(new Date(y, m + 2, 0).getTime());

    mm = /^(?:周|星期|礼拜)([一二三四五六日天])$/.exec(s);
    if (mm) return at((WEEK_MAP[mm[1]] - base.getDay() + 7) % 7);   // 当天就算当天

    mm = /^(\d{1,2})月(\d{1,2})(?:日|号)$/.exec(s);
    if (mm) {
      var t = ymd(Number(mm[1]), Number(mm[2]));
      if (t && t < startOfDay(base.getTime())) t = endOfDay(new Date(y + 1, Number(mm[1]) - 1, Number(mm[2])).getTime());
      return t;
    }

    mm = /^(\d{1,2})(?:日|号)$/.exec(s);                          // 只写「15号」= 这个月15号
    if (mm) {
      var D = Number(mm[1]);
      if (D < 1 || D > 31) return 0;
      var cur = new Date(y, m, D);
      if (cur.getMonth() !== m || cur.getDate() !== D) return 0;
      var t2 = endOfDay(cur.getTime());
      if (t2 < startOfDay(base.getTime())) {
        var nxt = new Date(y, m + 1, D);
        if (nxt.getDate() !== D) return 0;
        t2 = endOfDay(nxt.getTime());
      }
      return t2;
    }
    return 0;
  }

  /* 到期状态只用于显示，不改数据：
   * days > 0 已逾期天，days = 0 今天到期，days < 0 还没到
   * 每页都要画几十条待办，同一个待办同一天算一次就够，缓存按「哪天算的」分开。 */
  var dueCache = Object.create(null);
  var dueCacheN = 0;

  function dueState(t, refTs) {
    if (!t || !t.due) return null;
    var ref = refTs || Date.now();
    var bucket = dayKey(ref);
    var key = t.id + '|' + t.due + '|' + t.created + '|' + bucket;
    if (key in dueCache) return dueCache[key];

    var at = parseDue(t.due, t.created);
    var res = null;
    if (at) {
      var today = startOfDay(ref);
      if (at < today) {
        var days = Math.round((today - startOfDay(at)) / 86400000);
        res = { at: at, days: days, label: '逾期 ' + days + ' 天', overdue: true };
      } else if (at <= endOfDay(ref)) {
        res = { at: at, days: 0, label: '今天到期', overdue: false };
      } else {
        var ahead = Math.round((startOfDay(at) - today) / 86400000);
        res = { at: at, days: -ahead, label: futureDueLabel(at, ref), overdue: false };
      }
    }
    if (dueCacheN > 4000) { dueCache = Object.create(null); dueCacheN = 0; }
    dueCache[key] = res;
    dueCacheN++;
    return res;
  }

  /* 未来日期也要有一个短标签：明天 / 后天 / 周五 / 12月8日。
     不把 ISO 直接印在界面上——那是给机器看的，不是给人看的。 */
  function futureDueLabel(at, ref) {
    var days = Math.round((startOfDay(at) - startOfDay(ref || Date.now())) / 86400000);
    if (days === 1) return '明天';
    if (days === 2) return '后天';
    if (days > 2 && days < 7) return WEEKDAYS[new Date(at).getDay()];
    var d = new Date(at);
    return (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }

  /* 到期提醒的触发点：写了时刻的按时刻（今天 18:00 就是 18:00 响），没写的仍是到期日早上 9:00。
     已经过去的不补响，避免刚写完就响。 */
  function timedAt(t, refTs) {
    if (!t || !t.time || !/^\d{2}:\d{2}$/.test(t.time)) return 0;
    var st = dueState(t, refTs || Date.now());
    if (!st || !st.at) return 0;
    var p = t.time.split(':');
    return new Date(st.at).setHours(Number(p[0]), Number(p[1]), 0, 0);
  }

  function reminderAt(t, refTs) {
    if (!t || t.done || t.dropped || !t.due) return 0;
    var now = refTs || Date.now();
    var st = dueState(t, now);
    if (!st || !st.at) return 0;
    var d = new Date(st.at), at;
    if (t.time) {
      var ta = timedAt(t, now);
      if (!ta) return 0;
      at = ta;
    } else {
      d.setHours(9, 0, 0, 0);
      at = d.getTime();
    }
    return at > now + 30000 ? at : 0;
  }

  /* 「推到周末」的落点：本周日；如果今天就是周日，推到下一个周日。 */
  function nextWeekendTs(baseTs) {
    var base = new Date(baseTs || Date.now());
    var wd = base.getDay();
    var add = wd === 0 ? 7 : 7 - wd;
    var d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + add);
    d.setHours(23, 59, 59, 999);
    return d.getTime();
  }

  function dateKeyOffset(n, baseTs) {
    var d = new Date(baseTs || Date.now());
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + n);
    return dayKey(d.getTime());
  }

  function dueDisplay(t, refTs) {
    if (!t || !t.due) return '';
    var st = dueState(t, refTs || Date.now());
    return st ? st.label + (t.time ? ' ' + t.time : '') : t.due + (t.time ? ' ' + t.time : '');
  }

  var toastTimer;
  function toast(msg, actionLabel, onAction, action2Label, onAction2) {
    var el = $('#toast');
    if (!el) return;
    el.innerHTML = '<span>' + esc(msg) + '</span>';
    function act(label, cb) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'toast__act';
      b.textContent = label;
      b.onclick = function () {
        el.classList.remove('on');
        clearTimeout(toastTimer);
        if (cb) cb();
      };
      el.appendChild(b);
    }
    if (actionLabel) act(actionLabel, onAction);
    if (action2Label) act(action2Label, onAction2);
    el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('on'); }, actionLabel ? 6000 : 1900);
  }

  /* ================= 数据层 ================= */
  function emptyDB() {
    return { v: 1, events: [], todos: [], people: [], cards: [], reviews: [], reports: [], meta: { created: Date.now(), lastBackup: 0, nudge: { on: true } } };
  }
  function normalize(d) {
    var base = emptyDB();
    if (!d || typeof d !== 'object') return base;
    var out = {
      v: 1,
      events: Array.isArray(d.events) ? d.events : [],
      todos: Array.isArray(d.todos) ? d.todos : [],
      people: Array.isArray(d.people) ? d.people : [],
      cards: Array.isArray(d.cards) ? d.cards : [],
      reviews: Array.isArray(d.reviews) ? d.reviews : [],
      reports: Array.isArray(d.reports) ? d.reports : [],
      meta: Object.assign(base.meta, d.meta || {})
    };
    /* 卡跟着人走：老卡没有 people 字段，用「哪条流水生的这张卡」反查 @人 补上。
       只补缺的，不动已有的；读档、导入、云端采纳、恢复快照都走这里，一处补齐全处生效。 */
    out.cards.forEach(function (c) {
      if (!c || Array.isArray(c.people)) return;
      var ps = [];
      out.events.forEach(function (e) {
        if (e && e.cardId === c.id) (e.people || []).forEach(function (p) {
          if (p && ps.indexOf(p) < 0) ps.push(p);
        });
      });
      c.people = ps;
    });
    /* 回声状态并成一处：旧的 echoX 十键只保留「今天看没看过往日那句」，其余由回看队列接管 */
    var m = out.meta;
    if (m.echoX && typeof m.echoX === 'object') {
      m.seen = { mem: String(m.echoX.mem || '') };
      delete m.echoX;
    }
    if (!m.seen || typeof m.seen !== 'object') m.seen = { mem: '' };
    return out;
  }

  var db = emptyDB();

  /* 人物索引：原来每次取一个人都要把 people 线性扫一遍，一天几百条记录就是 N×人 的乘法。
     这里建一次哈希表，增删人、换掉 db 时置空，下次用到再重建。 */
  var personIdx = null;
  function invalidatePeople() { personIdx = null; }

  function loadDB() {
    var raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) { }
    if (raw) {
      try {
        db = normalize(JSON.parse(raw));
      } catch (e) {
        try {
          var b = localStorage.getItem(BAK);
          db = b ? normalize(JSON.parse(b)) : emptyDB();
        } catch (e2) { db = emptyDB(); }
      }
    } else {
      db = emptyDB();
    }
    invalidatePeople();
  }

  function writeLocal() {
    try {
      localStorage.setItem(KEY, JSON.stringify(db));
    } catch (e) {
      toast('保存失败：存储空间可能已满');
    }
  }

  function saveDB() {
    db.meta.dirty = true;
    writeLocal();
    cloud.seq++;
    schedulePush();
    scheduleNativeReminders();
  }

  /* ---------- 安卓本地到期通知 ----------
   * 网页端没有后台定时能力，所以只把「未来要提醒的待办」交给安卓壳。
   * 规则：到期日早上 9:00；当天 9:00 后新建的当天事项不补提醒；已完成/无日期/已逾期不排。
   */
  function nativeReminderList() {
    var now = Date.now();
    var out = [];
    db.todos.forEach(function (t) {
      var at = reminderAt(t, now);
      if (!at) return;
      out.push({
        id: t.id,
        text: clamp(t.text, 90),
        who: t.personId ? personName(t.personId) : '',
        at: at
      });
    });
    out.sort(function (a, b) { return a.at - b.at; });
    return out.slice(0, 32);
  }

  function syncNativeReminders() {
    if (!window.AndroidBridge || typeof window.AndroidBridge.syncReminders !== 'function') return;
    try {
      window.AndroidBridge.syncReminders(JSON.stringify(nativeReminderList()));
    } catch (e) { }
  }
  var scheduleNativeReminders = debounce(syncNativeReminders, 900);

  /* ---------- 每小时催一句 ----------
   * 网页自己做不到「App 关着还能弹」，这件事只能交给安卓壳：
   * 这里只把时段和文案交过去，原生层按时弹横幅。
   * 默认开着 —— 一天开一次、靠自觉的产品，不主动催就等于没有。
   */
  var NUDGE_START = 8, NUDGE_END = 20;

  var NUDGE_BODIES = {
    8: '早上好。今天第一件事想做什么？写一句就行。',
    9: '九点。早饭、路上、刚看到的东西，随手一句。',
    10: '上午过半。这会儿在忙什么？一句话记下。',
    11: '想起谁了？或者什么事让你停了一下？记一句。',
    12: '中午。今天顺不顺，一句话。',
    13: '午后最容易忘事。刚才那个念头，先写下来。',
    14: '两点。有什么卡住你的？写出来比想清楚容易。',
    15: '下午。今天做了什么，哪怕很小的一件事。',
    16: '快四点了。今天最想记住的是什么？',
    17: '五点。有没有一句你想对谁说的话？',
    18: '六点了。这一段忙完，写一句就放下。',
    19: '七点。今天过得怎么样，一句话概括。',
    20: '八点了。今天收尾，写一句，明天的你会想看。'
  };

  /** 没设置过算开；只有明确存了 on:false 才算关。 */
  function nudgeOn() {
    var n = db.meta && db.meta.nudge;
    return !(n && n.on === false);
  }

  function nativeNudgeReady() {
    return !!(window.AndroidBridge && typeof window.AndroidBridge.setNudge === 'function');
  }

  function syncNudge() {
    if (!nativeNudgeReady()) return;
    var bodies = {};
    for (var h = NUDGE_START; h <= NUDGE_END; h++) bodies[h] = NUDGE_BODIES[h];
    try {
      window.AndroidBridge.setNudge(JSON.stringify({
        on: nudgeOn(), start: NUDGE_START, end: NUDGE_END, bodies: bodies
      }));
    } catch (e) { }
  }

  function nudgeMenuNote() {
    if (!nativeNudgeReady()) return '装安装版才响';
    if (!nudgeOn()) return '已关';
    return nudgeAllowed() ? '已开 · 8–20 点整点' : '已开 · 系统拦了通知';
  }

  /** 系统通知权限被关时，闹钟照排也弹不出来，得让用户看得见。 */
  function nudgeAllowed() {
    try {
      if (typeof window.AndroidBridge.nudgeStatus !== 'function') return true;
      return window.AndroidBridge.nudgeStatus() === 'granted';
    } catch (e) { return true; }
  }

  // 每天第一次打开时，留一份本地快照，防止手滑/数据损坏
  function dailySnapshot() {
    var today = dayKey(Date.now());
    if (db.meta.bakDay === today) return;
    if (!db.events.length && !db.cards.length) return;
    try { localStorage.setItem(BAK, JSON.stringify(db)); } catch (e) { }
    db.meta.bakDay = today;
    writeLocal();
  }

  /* ================= 云同步 ================= */
  var cloud = {
    state: 'off',     // off | login | idle | syncing | ok | error | conflict
    busy: false,
    pending: false,
    seq: 0,
    timer: null
  };

  function hasCloud() { return !!(window.Cloud && Cloud.configured()); }
  function hasLocalData() {
    return !!(db.events.length || db.cards.length || db.people.length || db.todos.length);
  }
  function countAll(doc) {
    var d = normalize(doc);
    return d.events.length + d.cards.length + d.people.length + d.todos.length + d.reviews.length;
  }

  function syncStatusHTML() {
    if (!hasCloud()) return '<span class="sync-dot"></span>本机存储（没连云端）';
    if (!Cloud.signedIn()) return '<span class="sync-dot warn"></span>未登录，数据只在这台设备';
    var map = {
      ok: ['ok', '已同步到云端'],
      syncing: ['warn', '正在同步…'],
      error: ['warn', '本机已保存 · 云端连不上'],
      conflict: ['err', '有冲突，要你选一次'],
      login: ['warn', '登录已过期'],
      idle: ['', '等待同步']
    };
    var m = map[cloud.state] || map.idle;
    return '<span class="sync-dot ' + m[0] + '"></span>' + m[1];
  }

  function updateSyncUI() {
    var el = $('#syncStatus');
    if (el) el.innerHTML = syncStatusHTML();
    updateAuthGate();
  }

  function schedulePush() {
    if (!hasCloud() || !Cloud.signedIn()) return;
    clearTimeout(cloud.timer);
    cloud.timer = setTimeout(doPush, 1200);
  }

  function doPush() {
    if (!hasCloud() || !Cloud.signedIn()) return;
    if (cloud.busy) { cloud.pending = true; return; }

    cloud.busy = true;
    cloud.state = 'syncing';
    updateSyncUI();

    var rev = Number(db.meta.rev) || 0;
    var body = JSON.stringify(db);
    var seq = cloud.seq;

    Cloud.push(body, rev).then(function (r) {
      db.meta.rev = r.rev;
      if (cloud.seq === seq) db.meta.dirty = false;
      writeLocal();
      cloud.state = 'ok';
      return maybeCloudSnapshot();
    }).catch(function (err) {
      if (err && (err.code === 'conflict' || err.status === 409)) {
        cloud.state = 'conflict';
        resolveConflict();
      } else {
        cloud.state = 'error';
        toast('云同步失败，数据已存本机：' + (err && err.message ? err.message : '网络问题'));
      }
    }).then(function () {
      cloud.busy = false;
      updateSyncUI();
      if (cloud.pending) { cloud.pending = false; doPush(); }
      else if (db.meta.dirty && cloud.state === 'ok') schedulePush();
    });
  }

  // 每天存一份云端快照，作为「历史版本」
  function maybeCloudSnapshot() {
    var today = dayKey(Date.now());
    if (db.meta.snapDay === today) return Promise.resolve();
    if (!hasLocalData()) return Promise.resolve();
    return Cloud.snapshot(JSON.stringify(db), db.meta.rev).then(function () {
      db.meta.snapDay = today;
      writeLocal();
    }).catch(function () { });
  }

  function adoptRemote(remote) {
    var prev = JSON.stringify(db);
    if (hasLocalData()) Cloud.snapshot(prev, db.meta.rev || 0).catch(function () { });
    db = normalize(remote.doc);
    db.meta.rev = remote.rev;
    db.meta.dirty = false;
    invalidatePeople();
    gramCache = Object.create(null);
    hitCard = null;
    hitExpanded = false;
    writeLocal();
    cloud.state = 'ok';
    render();
    syncNativeReminders();
    toast('已拉取云端数据');
  }

  function resolveConflict(remote) {
    var open = function (r) {
      if (!r) {
        // 云端没有行：把本地 rev 归零后 POST，而不是继续 PATCH 同一个不存在的行
        db.meta.rev = 0;
        db.meta.dirty = true;
        writeLocal();
        doPush();
        return;
      }
      openConflictSheet(r);
    };
    if (remote) { open(remote); return; }
    Cloud.pull().then(open).catch(function (e) {
      toast('拉取云端失败：' + (e.message || ''));
    });
  }

  function openConflictSheet(remote) {
    var rc = countAll(remote.doc);
    var lc = countAll(db);
    openSheet(
      '<div class="sheet__title">两边都有改动</div>' +
      '<div class="muted" style="margin-bottom:14px;line-height:1.8">云端：' + rc + ' 条<br>这台设备：' + lc + ' 条<br><br>' +
      '我不替你选。选错的那一份会先存成快照，之后能在「历史版本」里找回。</div>' +
      '<div class="menu-list">' +
      '<button type="button" id="cfRemote">用云端的<small>覆盖这台设备</small></button>' +
      '<button type="button" id="cfLocal">用这台设备的<small>覆盖云端</small></button>' +
      '</div>',
      function (sh) {
        $('#cfRemote', sh).onclick = function () {
          Cloud.snapshot(JSON.stringify(db), db.meta.rev || 0).catch(function () { });
          closeSheet();
          adoptRemote(remote);
        };
        $('#cfLocal', sh).onclick = function () {
          Cloud.snapshot(JSON.stringify(remote.doc), remote.rev).catch(function () { });
          closeSheet();
          db.meta.rev = remote.rev;
          db.meta.dirty = true;
          writeLocal();
          doPush();
        };
      });
  }

  function cloudBoot() {
    if (!hasCloud()) { cloud.state = 'off'; updateSyncUI(); return; }
    if (!Cloud.signedIn()) { cloud.state = 'login'; updateSyncUI(); return; }

    cloud.state = 'syncing';
    updateSyncUI();

    Cloud.pull().then(function (remote) {
      if (!remote) {
        cloud.state = 'ok';
        if (hasLocalData()) {
          // 云端还没有这一行（新项目/新账号/旧项目被删）：把本地版本号归零，
          // 否则会拿旧 rev 去 PATCH 一个不存在的行，撞进 conflict 死循环。
          db.meta.rev = 0;
          db.meta.dirty = true;
          writeLocal();
          doPush();
        }
        return;
      }
      var localRev = Number(db.meta.rev) || 0;
      if (remote.rev === localRev) {
        if (db.meta.dirty) doPush();
        else { cloud.state = 'ok'; updateSyncUI(); }
        return;
      }
      if (remote.rev > localRev) {
        // 云端是空的，而本机有数据、且从没同步过（多半是在别的设备上刚注册）→ 以本机为准，别拿空文档覆盖
        if (!db.meta.dirty && localRev === 0 && hasLocalData() && countAll(remote.doc) === 0) {
          db.meta.rev = remote.rev;
          db.meta.dirty = true;
          writeLocal();
          doPush();
          return;
        }
        if (!db.meta.dirty) adoptRemote(remote);
        else { cloud.state = 'conflict'; resolveConflict(remote); }
        return;
      }
      doPush();
    }).catch(function (err) {
      if (err && /重新登录/.test(err.message || '')) {
        cloud.state = 'login';
      } else {
        cloud.state = 'error';
      }
      updateSyncUI();
    });
  }

  /* ---------- 登录界面 ---------- */
  var authMode = 'in';
  var offlineUse = false;

  function updateAuthGate() {
    var gate = $('#authGate');
    if (!gate) return;
    var need = hasCloud() && !Cloud.signedIn() && !offlineUse;
    gate.classList.toggle('hide', !need);
    var off = $('#authOffline');
    if (off) off.style.display = hasLocalData() ? '' : 'none';
    if (!need) return;
    $('#authGo').textContent = authMode === 'up' ? '注册' : '登录';
    $('#authMode').textContent = authMode === 'up' ? '已经有账号？去登录' : '还没有账号？注册一个';
    $('#authLede').textContent = authMode === 'up'
      ? '建一个只有你自己用的账号。数据写进你自己的云数据库，别的账号读不到。'
      : '登录后，记录会存到云端。换手机、清缓存都不会丢。';
  }

  function wireAuth() {
    var go = $('#authGo');
    if (!go) return;
    go.onclick = authSubmit;
    $('#authPass').addEventListener('keydown', function (e) { if (e.key === 'Enter') authSubmit(); });
    $('#authEmail').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('#authPass').focus(); });
    $('#authMode').onclick = function () {
      authMode = authMode === 'in' ? 'up' : 'in';
      $('#authErr').textContent = '';
      updateAuthGate();
    };
    var off = $('#authOffline');
    if (off) {
      off.onclick = function () {
        offlineUse = true;
        updateAuthGate();
        render();
      };
    }
  }

  function authSubmit() {
    var email = $('#authEmail').value.trim();
    var pass = $('#authPass').value;
    var err = $('#authErr');
    var btn = $('#authGo');
    err.style.color = '';
    err.textContent = '';

    if (!email) { err.textContent = '填一下邮箱'; return; }
    if (pass.length < 6) { err.textContent = '密码至少 6 位'; return; }

    btn.disabled = true;
    btn.textContent = authMode === 'up' ? '注册中…' : '登录中…';

    var p = authMode === 'up' ? Cloud.signUp(email, pass) : Cloud.signIn(email, pass);

    p.then(function (r) {
      if (r && r.needConfirm) {
        err.style.color = 'var(--accent)';
        err.textContent = '注册成功。去邮箱点确认链接，然后回来登录。';
        authMode = 'in';
        updateAuthGate();
        return;
      }
      $('#authPass').value = '';
      offlineUse = false;
      updateAuthGate();
      toast(authMode === 'up' ? '账号已建好' : '已登录');
      cloudBoot();
    }).catch(function (e) {
      err.textContent = e.message || '出错了，再试一次';
    }).then(function () {
      btn.disabled = false;
      updateAuthGate();
    });
  }

  /* ---------- 云端设置（打包时写进 config.js，App 里不再让用户填） ---------- */

  function openHistory() {
    openSheet(
      '<div class="sheet__title">历史版本</div>' +
      '<div class="muted" id="histBody">读取中…</div>',
      function (sh) {
        Cloud.listSnapshots().then(function (rows) {
          var body = $('#histBody', sh);
          if (!body) return;
          if (!rows.length) {
            body.innerHTML = '还没有历史版本。每天第一次同步时会自动存一份。';
            return;
          }
          body.innerHTML = rows.map(function (r) {
            var d = new Date(r.created_at);
            return '<div class="row spread" style="padding:10px 0;border-bottom:1px solid var(--line)">' +
              '<div><div style="font-size:14.5px">' + (d.getMonth() + 1) + '月' + d.getDate() + '日 ' +
              pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + '</div>' +
              '<div class="faint">第 ' + r.rev + ' 版</div></div>' +
              '<button class="btn btn--sm" type="button" data-restore="' + r.id + '">恢复</button></div>';
          }).join('');
          $$('[data-restore]', sh).forEach(function (b) {
            b.onclick = function () { restoreSnapshot(b.getAttribute('data-restore')); };
          });
        }).catch(function (e) {
          var body = $('#histBody', sh);
          if (body) body.textContent = '读取失败：' + (e.message || '');
        });
      });
  }

  function restoreSnapshot(id) {
    if (!confirm('恢复到这一版？当前版本会先存一份快照。')) return;
    Cloud.getSnapshot(id).then(function (snap) {
      if (!snap) { toast('找不到这个版本'); return; }
      var curRev = Number(db.meta.rev) || 0;
      Cloud.snapshot(JSON.stringify(db), curRev).catch(function () { });
      db = normalize(snap.doc);
      db.meta.rev = curRev;
      db.meta.dirty = true;
      invalidatePeople();
      gramCache = Object.create(null);
      writeLocal();
      closeSheet();
      render();
      syncNativeReminders();
      doPush();
      toast('已恢复');
    }).catch(function (e) { toast('恢复失败：' + (e.message || '')); });
  }

  function doSignOut() {
    if (!confirm('退出登录？这台设备的记录会保留，但不再往云端同步。')) return;
    Cloud.signOut();
    cloud.state = 'login';
    offlineUse = false;
    updateSyncUI();
    render();
  }

  /* ================= 人 ================= */
  function findPersonByName(name) {
    var n = String(name || '').trim().toLowerCase();
    if (!n) return null;
    for (var i = 0; i < db.people.length; i++) {
      if (String(db.people[i].name || '').trim().toLowerCase() === n) return db.people[i];
    }
    return null;
  }
  function getPerson(id) {
    if (!personIdx) {
      personIdx = Object.create(null);
      for (var i = 0; i < db.people.length; i++) personIdx[db.people[i].id] = db.people[i];
    }
    return personIdx[id] || null;
  }
  function ensurePerson(name) {
    var p = findPersonByName(name);
    if (p) return { person: p, created: false };
    p = { id: uid(), name: String(name).trim(), facts: '', hook: '', created: Date.now(), lastTouch: 0 };
    db.people.push(p);
    invalidatePeople();
    return { person: p, created: true };
  }
  function touchPeople(ids, ts) {
    (ids || []).forEach(function (id) {
      var p = getPerson(id);
      if (p && (!p.lastTouch || p.lastTouch < ts)) p.lastTouch = ts;
    });
  }
  function personName(id) { var p = getPerson(id); return p ? p.name : ''; }

  /* 解析 @某人 与 #标签 */
  /* 规则解析：@人 / #标签 / 承诺句
   * 不调大模型，纯规则。宁可不认，也不要认错——认错了要手动删，比没认出来更烦。
   */
  var TIME_WORDS = /(今天|今晚|今夜|明早|明天|后天|大后天|这周|本周|下周|周末|月底|下个月|周[一二三四五六日天]|星期[一二三四五六日天]|\d{1,2}月\d{1,2}[日号]|\d{1,2}号)/;
  var COMMIT_VERB = /(答应|承诺|说好|约好|保证|回头)/;
  var ACTION_VERB = /(给|发|交|送|回|找|做|带|买|订|写|打|约|问|还|推|整理|确认)/;
  var THEY_OWE = /(答应我|说好给我|回头给我|会给我|他答应|她答应|他承诺|她承诺)/;

  /* 3.4 时刻：「18点」「下午三点半」「下班」「睡前」。和日期词是两回事，分开认。
     只写了时刻没写日期：今天；今天那个点已经过了就是明天。 */
  /* 时段词一张表，钟点、冒号、中文数字、整点都挂在它前面 */
  var AP_W = '(上午|早上|早晨|今早|清早|清晨|明早|中午|午后|下午|傍晚|晚上|今晚|今夜|夜里|半夜|后半夜|凌晨|睡前)';
  var CLOCK_HHMM_RE = new RegExp('(?:' + AP_W + ')?\\s*(\\d{1,2})\\s*[:：]\\s*(\\d{1,2})(?!\\d)');
  var CLOCK_RE = new RegExp('(?:' + AP_W + ')?\\s*(\\d{1,2})\\s*[点时](半|一刻|三刻|整|\\d{1,2}分?)?(?!(后|之后|以后|钟头))');
  /* 中文数字也要认：「下午三点」「三点二十」「三点一刻」「八点整」。量词「一点小事」「两点意见」不算 */
  var CLOCK_CN_RE = new RegExp('(?:' + AP_W + ')?\\s*([零一二两三四五六七八九十]{1,3})\\s*[点时](半|一刻|三刻|整|[零一二三四五六七八九十]{1,3}分?)?(?!(意|建|要|小|事|累|儿|也|都|感|想|不|看|法|钟头|点|后|之后|以后))');
  var CN_DIGIT = { '零': 0, '一': 1, '二': 2, '两': 2, '俩': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
  /* 「差十分九点」＝ 8:50。整点在钟上前一格，分钟从 60 倒着数 */
  var CLOCK_BEFORE_RE = new RegExp('(?:' + AP_W + ')?\\s*差\\s*([零一二三四五六七八九十\\d]{1,3})\\s*分?\\s*([零一二三四五六七八九十\\d]{1,3})\\s*[点时]');
  function cnNum(s) {
    s = String(s || '');
    if (!s) return -1;
    if (s === '十') return 10;
    /* 「零五」这种口语分钟：三零五 = 05 分 */
    if (s.charAt(0) === '零' && s.length > 1) { var z = cnNum(s.slice(1)); return z >= 0 && z <= 9 ? z : -1; }
    if (s.length === 1) return CN_DIGIT.hasOwnProperty(s) ? CN_DIGIT[s] : -1;
    var i = s.indexOf('十');
    if (i >= 0) {
      var a = i === 0 ? 1 : CN_DIGIT[s.charAt(0)];
      var b = i === s.length - 1 ? 0 : CN_DIGIT[s.charAt(i + 1)];
      if (typeof a !== 'number' || typeof b !== 'number') return -1;
      return a * 10 + b;
    }
    return -1;
  }
  /* 时段词决定上午/下午；没有时段词时，1–5 点按口语当下午（「等会3点」＝15:00），
     晚上/夜里的小点数按深夜（「晚上三点」＝03:00，不是下午三点）。 */
  function apKind(ap) {
    if (!ap) return '';
    if (/凌晨/.test(ap)) return 'dawn';
    if (/中午/.test(ap)) return 'noon';
    if (/午后|下午|傍晚/.test(ap)) return 'pm';
    if (/晚上|今晚|今夜|夜里|半夜|睡前/.test(ap)) return 'night';
    if (/上午|早上|早晨|今早|清早|清晨|明早/.test(ap)) return 'am';
    return '';
  }
  function clockHour(h, ap) {
    if (h === 24) return 0;                        // 24 点落在次日 0 点
    var k = apKind(ap);
    if (k === 'dawn') return h === 12 ? 0 : h;
    if (k === 'am') return h === 12 ? 0 : (h > 12 ? h - 12 : h);
    if (k === 'noon') return h < 11 ? h + 12 : h;
    if (k === 'pm') return h < 12 ? h + 12 : h;
    if (k === 'night') { if (h === 12) return 0; return h <= 5 ? h : (h < 12 ? h + 12 : h); }
    if (h >= 1 && h <= 5) return h + 12;
    return h;
  }
  var CLOCK_WORDS = [['下班后', 18], ['下班', 18], ['午饭', 12], ['晚饭', 18], ['中午', 12], ['早饭', 8], ['早上', 8], ['睡前', 22]];
  var REMIND_RE = /(提醒我|提醒一下|提醒|别忘了|别忘记|别忘)/;
  function clockMinute(raw) {
    if (!raw) return 0;
    if (raw === '半') return 30;
    if (raw === '一刻') return 15;
    if (raw === '三刻') return 45;
    if (raw === '整') return 0;
    var s = String(raw).replace('分', '');
    var n = /^\d+$/.test(s) ? Number(s) : cnNum(s);
    return n >= 0 && n <= 59 ? n : 0;
  }
  /* 「20 分钟后」「半小时后」「一个半小时后」「一刻钟后」——相对时长。
     纯时长只有带提醒词才算，否则「三分钟热度」「一会儿」都会被当提醒。 */
  var REL_RE = /([零一二两三四五六七八九十\d]{0,3})\s*(?:个)?\s*(半)?\s*(小时|钟头|分钟|分|刻钟|刻)(?:钟)?\s*(?:之后|以后|后)/;
  /* 「过十分钟提醒我」「等一刻钟提醒我」——没有「后」也能成立，但必须有「过/再/等」带头 */
  var REL_PRE_RE = /(?:过|再|等)\s*([零一二两三四五六七八九十\d]{0,3})\s*(?:个)?\s*(半)?\s*(小时|钟头|分钟|分|刻钟|刻)(?:钟)?/;
  function relMinutes(s) {
    var str = String(s || '');
    var m = REL_RE.exec(str);
    if (!m) m = REL_PRE_RE.exec(str);
    if (!m) return -1;
    var nRaw = m[1] || '';
    var n = nRaw ? (/^\d+$/.test(nRaw) ? Number(nRaw) : cnNum(nRaw)) : 0;
    if (n < 0) return -1;
    var unit = m[3] || '';
    var per = /小时|钟头/.test(unit) ? 60 : (/刻/.test(unit) ? 15 : 1);
    var mins = per === 60 ? n * 60 : (per === 15 ? (n || 1) * 15 : n);
    if (m[2] === '半') mins += 30;
    return mins > 0 ? mins : -1;
  }
  function parseClock(text, baseTs) {
    var s = String(text || '');
    var d = new Date(baseTs || Date.now());
    var remind = REMIND_RE.test(s);
    /* 落到哪一天只由本地墙钟决定：早于「现在」超过一分钟就是明天 */
    function mk(hh, mi, apx, word, exact) {
      var h2 = exact ? hh : clockHour(hh, apx);
      if (h2 > 23 || mi > 59) return null;
      var day2 = 0, at2 = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h2, mi).getTime();
      if (hh === 24) { at2 += 86400000; day2 = 1; }
      else if (at2 <= d.getTime() - 60000) { day2 = 1; at2 += 86400000; }
      return { time: pad2(h2) + ':' + pad2(mi), at: at2, day: day2, word: word, remind: remind, ap: apx };
    }
    var mb = CLOCK_BEFORE_RE.exec(s);
    if (mb) {
      var b1 = /^\d+$/.test(mb[2]) ? Number(mb[2]) : cnNum(mb[2]);
      var b2 = /^\d+$/.test(mb[3]) ? Number(mb[3]) : cnNum(mb[3]);
      if (b1 > 0 && b1 < 60 && b2 >= 1 && b2 <= 24) {
        var r0 = mk(b2 === 24 ? 0 : b2 - 1, 60 - b1, mb[1] || '', mb[0], false);
        if (r0) return r0;
      }
    }
    /* 冒号是钟表读数，不按口语推上午下午：「1:30」就是 01:30，带了时段词才换算 */
    var m = CLOCK_HHMM_RE.exec(s);
    if (m && Number(m[2]) <= 24 && Number(m[3]) <= 59) {
      var r1 = mk(Number(m[2]), Number(m[3]), m[1] || '', m[0], !m[1]);
      if (r1) return r1;
    }
    var m2 = CLOCK_RE.exec(s);
    if (m2 && Number(m2[2]) <= 24) {
      var r2 = mk(Number(m2[2]), clockMinute(m2[3]), m2[1] || '', m2[0], false);
      if (r2) return r2;
    }
    var cn = CLOCK_CN_RE.exec(s);
    if (cn) {
      var hv = cnNum(cn[2]);
      if (hv >= 0 && hv <= 24) {
        var r3 = mk(hv, clockMinute(cn[3]), cn[1] || '', cn[0], false);
        if (r3) return r3;
      }
    }
    if (!remind) return null;
    for (var i = 0; i < CLOCK_WORDS.length; i++) {
      if (s.indexOf(CLOCK_WORDS[i][0]) >= 0) {
        var r4 = mk(CLOCK_WORDS[i][1], 0, '', CLOCK_WORDS[i][0], false);
        if (r4) return r4;
        break;
      }
    }
    var rel = relMinutes(s);
    if (rel > 0) {
      var atR = d.getTime() + rel * 60000;
      var nd = new Date(atR);
      return {
        time: pad2(nd.getHours()) + ':' + pad2(nd.getMinutes()),
        at: atR, day: dayKey(atR) !== dayKey(d.getTime()) ? 1 : 0,
        word: '', remind: true, ap: '', rel: rel
      };
    }
    return null;
  }
  /* 「提醒我等会下班18点去楼下拿个快递」→「去楼下拿个快递」：提醒词、等会、时刻都摘掉 */
  function cleanReminderText(text, clock) {
    if (!clock) return null;
    var s = String(text || '')
      .replace(/(提醒我|提醒一下|提醒|别忘了|别忘记|别忘)/g, ' ')
      .replace(/等会儿?|等一下|等会|待会儿?|一会儿|待会/g, ' ')
      .replace(new RegExp(REL_RE.source, 'g'), ' ')
      .replace(new RegExp(REL_PRE_RE.source, 'g'), ' ')
      .replace(CLOCK_BEFORE_RE, ' ')
      .replace(CLOCK_HHMM_RE, ' ')
      .replace(new RegExp(CLOCK_RE.source + '(的时候|那会儿|左右|前后)?'), ' ')
      .replace(new RegExp(CLOCK_CN_RE.source + '(的时候|那会儿|左右|前后)?'), ' ');
    if (clock.remind) CLOCK_WORDS.forEach(function (w) { s = s.split(w[0]).join(' '); });
    s = refsToNames(s).replace(/^[\s，,。.、；;：:]+|[\s，,。.、；;：:]+$/g, '');
    return s || null;
  }

  /* 一句话里可能出现多个时间词：「今天没做完，明天继续」。
     取最后一个能算出来的，才不会被前半句带偏。 */
  function dueWordFrom(text, baseTs) {
    var re = new RegExp(TIME_WORDS.source, 'g');
    var m, last = '';
    var base = baseTs || Date.now();
    while ((m = re.exec(String(text || '')))) {
      if (parseDue(m[0], base)) last = m[0];
      if (m.index === re.lastIndex) re.lastIndex++;
    }
    return last;
  }

  function detectCommitment(text, people, baseTs) {
    if (!people.length) return null;
    var t = String(text || '');
    var due = dueWordFrom(t, baseTs);
    var commit = COMMIT_VERB.test(t);
    var action = ACTION_VERB.test(t);
    if (!commit && !(due && action)) return null;

    var task = refsToNames(t)
      .replace(/(我答应|我承诺|我保证|答应过?|承诺过?|保证过?|答应他|答应她|答应你|回头|说好|会|要)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (task.length < 2) task = refsToNames(t);

    return {
      personId: people[0],
      dir: THEY_OWE.test(t) ? 'them' : 'me',
      due: due,
      text: clamp(task, 60)
    };
  }

  function parseEntry(text, baseTs) {
    var tags = [], people = [], created = [], m, nm;
    var base = baseTs || Date.now();
    var reTag = /#([^\s#@，。,.!?！？、；;：:]+)/g;
    while ((m = reTag.exec(text))) {
      var tg = refName(m[1]);
      if (tg && tags.indexOf(tg) < 0) tags.push(tg);
    }
    var reAt = /@([^\s@#，。,.!?！？、；;：:]+)/g;
    while ((m = reAt.exec(text))) {
      nm = refName(m[1]);
      if (!nm) continue;
      var r = ensurePerson(nm);
      if (people.indexOf(r.person.id) < 0) people.push(r.person.id);
      if (r.created) created.push(r.person.name);
    }
    // 待办模式也要认日期：写「周五给王姐发报价」，周五必须能进「今天到期的」
    var dw = dueWordFrom(text, base);
    var clock = parseClock(text, base);
    if (clock && !dw) dw = clock.day ? '明天' : '今天';
    return {
      tags: tags,
      people: people,
      created: created,
      dueWord: dw,
      time: clock ? clock.time : '',
      remind: !!(clock && clock.remind),
      remindText: clock ? cleanReminderText(text, clock) : null,
      commitment: detectCommitment(text, people, base)
    };
  }

  /* 中文高频词：滑窗取二字词，去掉虚词，出现 ≥2 次才算 */
  var STOP_CHARS = '的了是我你他她在有就不也都和又这那个一下上来到说很没还要会能去对给被把从';
  function topWords(text, limit) {
    var s = String(text || '').replace(/[^\u4e00-\u9fa5]/g, ' ');
    var parts = s.split(/\s+/);
    var count = {};
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      for (var j = 0; j + 2 <= p.length; j++) {
        var w = p.substr(j, 2);
        if (STOP_CHARS.indexOf(w.charAt(0)) >= 0 || STOP_CHARS.indexOf(w.charAt(1)) >= 0) continue;
        if (w.charAt(0) === w.charAt(1)) continue;
        count[w] = (count[w] || 0) + 1;
      }
    }
    var arr = [];
    for (var k in count) if (count[k] >= 2) arr.push({ w: k, n: count[k] });
    arr.sort(function (a, b) { return b.n - a.n || a.w.localeCompare(b.w); });
    return arr.slice(0, limit || 6);
  }

  /* ---------- 你正在写的时候，把旧的「下次」顶出来 ---------- */
  var hitCard = null;
  var hitExpanded = false;
  var hitDone = '';

  /* n-gram 缓存：原来每打一个字，都要把每张卡的场景重新切一遍词组，卡一多就是每键几十万次切片。
     场景字符串变了才重算，其余时候直接复用；同一张卡里的重复词组只留一份。 */
  var gramCache = Object.create(null);

  function gramSet(s, n) {
    var out = [], seen = Object.create(null);
    var parts = String(s || '').replace(/[^\u4e00-\u9fa5]/g, ' ').split(/\s+/);
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      for (var j = 0; j + n <= p.length; j++) {
        var w = p.substr(j, n);
        if (seen[w]) continue;
        seen[w] = 1;
        out.push(w);
      }
    }
    return out;
  }

  function cardGrams(c, n) {
    var e = gramCache[c.id];
    if (!e || e.scene !== c.scene) {
      e = gramCache[c.id] = { scene: c.scene, g2: gramSet(c.scene, 2), g3: gramSet(c.scene, 3) };
    }
    return n === 3 ? e.g3 : e.g2;
  }

  // 单张卡的匹配分（纯函数）：标签 5 分、三字重合 2 分、二字重合 1 分
  function cardScore(c, text) {
    if (!text || !c || !c.next) return 0;
    var s = 0;
    (c.tags || []).forEach(function (t) {
      if (t && t.length >= 2 && text.indexOf(t) >= 0) s += 5;
    });
    var g3 = cardGrams(c, 3);
    for (var i = 0; i < g3.length; i++) if (text.indexOf(g3[i]) >= 0) s += 2;
    var g2 = cardGrams(c, 2);
    for (var j = 0; j < g2.length; j++) if (text.indexOf(g2[j]) >= 0) s += 1;
    // 被「这次不适用」跳过多次，说明场景写得太宽：降权，宁可少提示
    if ((c.skips || 0) >= 3) s -= 2;
    return s;
  }

  var HIT_MIN = 4;

  function findHitCard(text) {
    if (!text || text.length < 6) return null;
    var best = null, bestScore = 0;
    db.cards.forEach(function (c) {
      if (c.id === hitDone) return;
      var s = cardScore(c, text);
      if (s > bestScore) { bestScore = s; best = c; }
    });
    return bestScore >= HIT_MIN ? best : null;
  }

  /* 这个人教过你的事：挂在他名下的卡里，挑跟当前这句话最对得上的；
     都对不上就给最近的一张。存承诺时的提醒、人页的「TA 教过你的事」都用它。 */
  function personLesson(pid, text) {
    if (!pid) return null;
    var best = null, bs = 0, newest = null;
    db.cards.forEach(function (c) {
      if ((c.people || []).indexOf(pid) < 0) return;
      if (!newest || (c.created || 0) > (newest.created || 0)) newest = c;
      var s = cardScore(c, text || '');
      if (s > bs) { bs = s; best = c; }
    });
    return best || newest;
  }

  function renderHitBar() {
    var el = $('#hitBar');
    if (!el) return;
    if (!hitCard) { el.innerHTML = ''; renderParseBar(); return; }
    var stat = '遇到 ' + (hitCard.uses || 0) + ' 次 · 做到 ' + (hitCard.follows || 0) + ' 次';
    if (!hitExpanded) {
      /* 收起时并入理解条那一行，不多占一排 */
      el.innerHTML = '';
      renderParseBar();
      return;
    }
    renderParseBar();
    el.innerHTML = '<div class="hitbar__box">' +
      '<div class="hitbar__head"><span class="hitbar__label">上次你说过 · ' + esc(stat) + '</span>' +
      '<button class="hitbar__x" type="button" data-act="hit-close" aria-label="收起">×</button></div>' +
      '<div class="hitbar__next">' + nl2br(hitCard.next) + '</div>' +
      '<div class="hitbar__acts">' +
      '<button class="btn btn--sm" type="button" data-act="hit-yes">照做了</button>' +
      '<button class="btn btn--sm" type="button" data-act="hit-no">没做到</button>' +
      '<button class="btn btn--sm btn--ghost" type="button" data-act="hit-skip">这次不适用</button>' +
      '</div></div>';
  }

  var runHitCheck = debounce(function () {
    var ta = $('#composerText');
    if (!ta) return;
    var found = findHitCard(ta.value);
    var nid = found ? found.id : '';
    var cid = hitCard ? hitCard.id : '';
    if (nid !== cid) {
      hitCard = found;
      hitExpanded = false;
      renderHitBar();
    }
  }, 260);

  /* ================= 状态 ================= */
  var composerType = 'flow';
  var cardsMode = 'cards';       // cards | ideas
  var cardsQuery = '';
  var peopleQuery = '';
  var searchQuery = '';
  var cardSort = 'recent';
  var weekOffset = 0;
  var draft = '';
  var nextOpen = false;
  var nextDraft = '';
  var showDone = false;
  var lastRouteKey = '__init__';

  /* ---------- 草稿 ----------
   * 手一滑切走、系统把 App 杀掉，正在写的那句不该没。只留在本机，不进云端。
   */
  var DRAFT_KEY = 'dibao.draft';
  function saveDraftNow() {
    try {
      if (!draft && !nextDraft && !nextOpen && composerType === 'flow') {
        localStorage.removeItem(DRAFT_KEY);
        return;
      }
      localStorage.setItem(DRAFT_KEY, JSON.stringify({
        text: draft, type: composerType, next: nextDraft, open: nextOpen, ts: Date.now()
      }));
    } catch (e) { }
  }
  var saveDraftSoon = debounce(saveDraftNow, 300);

  function loadDraft() {
    try {
      var d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
      if (!d || !d.ts || Date.now() - d.ts > 7 * 86400000) return;   // 一周前的残稿不算
      if (typeof d.text === 'string') draft = d.text;
      if (['flow', 'idea', 'todo'].indexOf(d.type) >= 0) composerType = d.type;
      if (typeof d.next === 'string') nextDraft = d.next;
      nextOpen = !!d.open || !!nextDraft;
    } catch (e) { }
  }

  function dropDraft() {
    try { localStorage.removeItem(DRAFT_KEY); } catch (e) { }
  }

  /* 搜索/筛选：原来每敲一个字就重建整段 HTML，记录一多就卡在输入法后面。压到停手 100ms 再算 */
  var runPeopleFilter = debounce(function () {
    var el = $('#peopleList'); if (el) el.innerHTML = peopleListHTML();
  }, 100);
  var runCardsFilter = debounce(function () {
    var el = $('#cardsList'); if (el) el.innerHTML = cardsListHTML();
  }, 100);
  var runSearch = debounce(function () {
    var el = $('#searchResults'); if (el) el.innerHTML = searchResultsHTML();
  }, 100);

  /* ================= 路由 ================= */
  function parseRoute() {
    var h = (location.hash || '').replace(/^#\/?/, '');
    var parts = h.split('/').filter(Boolean);
    return { name: parts[0] || 'today', arg: parts[1] || '' };
  }
  function go(hash) {
    if (location.hash === hash) render();
    else location.hash = hash;
  }
  /* 滚动状态：顶栏浮起 + 「回到最新」 pill 的显隐 */
  var isScrolled = false;
  function nearBottom(slack) {
    var doc = document.documentElement;
    return (window.scrollY || doc.scrollTop || 0) + window.innerHeight >= doc.scrollHeight - (slack || 80);
  }
  function scrollToBottom(smooth) {
    var y = document.documentElement.scrollHeight;
    if (smooth && window.scrollTo) {
      try { window.scrollTo({ top: y, behavior: 'smooth' }); return; } catch (e) { }
    }
    window.scrollTo(0, y);
  }
  function onScroll() {
    var y = window.scrollY || document.documentElement.scrollTop || 0;
    var next = y > 24;
    if (next !== isScrolled) {
      isScrolled = next;
      document.body.classList.toggle('is-scrolled', next);
    }
    var jump = $('#jumpBtn');
    if (jump) {
      var show = parseRoute().name === 'today' && !nearBottom(420) && document.documentElement.scrollHeight > window.innerHeight + 200;
      jump.hidden = !show;
    }
  }

  /* ================= 通用片段 ================= */
  function backupAgeDays() {
    var last = db.meta.lastBackup || 0;
    if (!last) return 999;
    return Math.floor((Date.now() - last) / 86400000);
  }

  function backupBanner() {
    var days = backupAgeDays();
    var total = db.events.length + db.cards.length;
    if (days === 999) { if (total < 15) return ''; }
    else if (days < 7) return '';
    var text = days === 999
      ? '数据只存在这台设备上，还没备份过。'
      : '已经 ' + days + ' 天没备份了，数据只存在这台设备上。';
    return '<div class="banner"><div>' + text + '浏览器清理缓存会把它一起删掉。</div>' +
      '<button type="button" data-act="backup">导出</button></div>';
  }

  function tagHTML(t) { return '<span class="tag">#' + esc(t) + '</span>'; }

  function entryHTML(e) {
    var meta = '';
    (e.people || []).forEach(function (pid) {
      var n = personName(pid);
      if (n) meta += '<span class="tag tag--person">@' + esc(n) + '</span>';
    });
    (e.tags || []).forEach(function (t) { meta += tagHTML(t); });
    // 「想法」不再挂胶囊：左侧那条竖线已经说了这件事，别用两种记号说同一句话
    return '<div class="entry" data-type="' + (e.type || 'flow') + '">' +
      '<div class="entry__time">' + hm(e.ts) + '</div>' +
      '<div class="entry__body">' +
      '<div class="entry__text" data-act="entry" data-id="' + e.id + '">' + esc(e.text) + '</div>' +
      (meta ? '<div class="entry__meta">' + meta + '</div>' : '') +
      '</div></div>';
  }

  function todoHTML(t, st) {
    var who = t.personId ? personName(t.personId) : '';
    if (st === undefined) st = (!t.done && t.due) ? dueState(t, Date.now()) : null;
    var dueTxt = st ? (st.label || (st.days < 0 ? t.due : '')) : '';
    var due = dueTxt
      ? '<span class="todo__due' + (st.overdue ? ' overdue' : '') + '">' + esc(dueTxt) + '</span>'
      : '';
    var whoTxt = '';
    if (who) {
      whoTxt = (t.dir === 'them' ? 'TA 答应我 · ' + who : '我答应 ' + who) + (t.due && !due ? ' · ' + t.due : '');
    } else if (t.due && !due) {
      whoTxt = t.due;
    }
    var push = st && st.overdue
      ? '<button class="todo__push" type="button" data-act="push-todo" data-id="' + t.id + '" aria-label="推到明天">推一天</button>'
      : '';
    var meta = (whoTxt || dueTxt || push)
      ? '<div class="todo__meta">' +
        '<span class="who">' + esc(whoTxt) + '</span>' + due + push +
        '</div>'
      : '';
    return '<div class="swipe">' +
      '<button class="swipe__del" type="button" data-act="del-todo" data-id="' + t.id + '" tabindex="-1">删除</button>' +
      '<div class="swipe__row todo" data-done="' + (t.done ? '1' : '0') + '">' +
      '<button class="todo__check" type="button" data-act="toggle-todo" data-id="' + t.id + '" aria-label="完成">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.6l4.6 4.6L19 7.2"/></svg>' +
      '</button>' +
      '<div class="todo__text" data-act="edit-todo" data-id="' + t.id + '">' + esc(t.text) + meta + '</div>' +
      '</div></div>';
  }

  function cardHistoryHTML(list, label) {
    if (!list || !list.length) return '';
    return '<b style="margin-top:10px">' + label + '</b>' +
      list.slice(0, 3).map(function (x) {
        return '<div class="card-ghost">' + esc(md(x.ts)) + ' · ' + esc(x.text) + '</div>';
      }).join('');
  }

  function cardHTML(c) {
    var tags = (c.tags || []).map(tagHTML).join('');
    var uses = c.uses || 0;
    var fol = c.follows || 0;
    var skips = c.skips || 0;
    var usedTxt = uses ? ('遇到 ' + uses + ' 次 · 做到 ' + fol + ' 次') : '还没遇到过';
    var lastTxt = c.lastUsed ? ' · ' + relTime(c.lastUsed) : '';
    var hasExtra = c.did || c.result || (c.wins || []).length || (c.fails || []).length;
    var hint = '';
    if (skips >= 4) {
      hint = '<div class="card-item__hint">已经被「这次不适用」跳过 ' + skips + ' 次：场景写得太宽，每次都误报。改成更具体的那个瞬间。</div>';
    } else if (uses >= 3 && fol / uses < 0.4) {
      hint = '<div class="card-item__hint">遇到 ' + uses + ' 次，只做到 ' + fol + ' 次。这句也许还不够好使——改一句更省力的。</div>';
    }
    return '<article class="card-item" data-id="' + c.id + '">' +
      '<h3 class="card-item__scene" data-act="edit-card" data-id="' + c.id + '">' + esc(c.scene) + '</h3>' +
      '<div class="card-item__next"><b>下次：</b>' + nl2br(c.next) + '</div>' +
      (hasExtra ?
        '<details><summary>做法 · 做成的 · 没做到的</summary><div class="card-item__detail">' +
        (c.did ? '<b>当时的做法</b>' + nl2br(c.did) : '') +
        (c.result ? '<b style="margin-top:10px">结果</b>' + nl2br(c.result) : '') +
        cardHistoryHTML(c.wins, '做到的那几次') +
        cardHistoryHTML(c.fails, '没做到的那几次') +
        '</div></details>' : '') +
      hint +
      '<div class="card-item__foot">' + tags + '<span class="grow"></span>' +
      '<span class="faint">' + usedTxt + (skips ? ' · 跳过 ' + skips + ' 次' : '') + lastTxt + '</span>' +
      '<button class="btn btn--sm btn--ghost" type="button" data-act="use-card" data-id="' + c.id + '">这次做到了</button>' +
      '</div></article>';
  }

  function emptyHTML(title, sub) {
    return '<div class="empty"><b>' + esc(title) + '</b>' + esc(sub) + '</div>';
  }

  /* ================= 视图：今天页 =================
   * 一页只有字。今天这一张是干净的：你写的句子 + 一行输入条。往上是过去，越远越轻。
   * 回声不进流：开 app 最多一句（往日的你 / 今天还空着，二选一）；
   * 到日子的事、没兑现的承诺、该翻的卡、久没写到的人，全收进「回看」那副牌里。
   */
  var streamWindow = 5;      // 初始显示最近 5 天
  var echoMemSel = null;     // 当日的「往日的你」，按日期缓存，一天内不跳变
  var showDropped = false;
  var foldOpen = {};         // 展开的折痕：句子 id → true
  var spineMonth = null;     // 脊正在看哪个月
  var targetDay = '';        // 从脊跳过来的那一天：按原色显示，不褪
  var dotHello = false;
  var DAYMS = 86400000;

  var CHECK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.6l4.6 4.6L19 7.2"/></svg>';

  /* 手感：只在「操作落地」时震一下（发送/勾选/删除/长按/拖过一刻），浏览不打扰 */
  /* 用户还没碰过页面时，浏览器会拦 vibrate（并在控制台留一条错）。先看手势状态，别制造噪音 */
  function buzz(ms) {
    try {
      if (navigator.userActivation && navigator.userActivation.hasBeenActive === false) return;
      if (navigator.vibrate) navigator.vibrate(ms);
    } catch (e) { }
  }
  function still() { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }

  /* 回看的状态只有这一处：今天这副牌是哪些、处理到哪、跳过的缓到哪天。新的一天自动换一副 */
  function deckSeen() {
    var tk = dayKey(Date.now()), s = db.meta.seen;
    if (!s || typeof s !== 'object' || s.day !== tk) {
      s = db.meta.seen = { day: tk, mem: (s && s.mem) || '', items: null, done: [], skip: [], res: {}, snooze: {} };
    }
    return s;
  }

  function findTodo(id) {
    for (var i = 0; i < db.todos.length; i++) if (db.todos[i].id === id) return db.todos[i];
    return null;
  }

  /* 缝：日子之间那条线。周一是重缝：顺带把上一周的小结、上周留给这周的那句写在这里 */
  function seamHTML(k) {
    var d = new Date(k + 'T00:00:00'), todayK = dayKey(Date.now()), yestK = dayKey(Date.now() - DAYMS);
    var label = k === todayK ? '今天 · ' + md(d.getTime()) + ' ' + WEEKDAYS[d.getDay()]
      : (k === yestK ? '昨天 · ' : (d.getFullYear() !== new Date().getFullYear() ? d.getFullYear() + '年' : ''))
        + md(d.getTime()) + (k === yestK ? '' : ' ' + WEEKDAYS[d.getDay()]);
    var html = '<div class="seam' + (d.getDay() === 1 ? ' seam--week' : '') + '"><span>' + esc(label) + '</span></div>';
    if (d.getDay() !== 1) return html;
    var ws = d.getTime() - 7 * DAYMS, we = d.getTime(), n = 0, tc = {};
    db.events.forEach(function (e) {
      if (e.ts < ws || e.ts >= we) return;
      n++;
      (e.tags || []).forEach(function (t) { tc[t] = (tc[t] || 0) + 1; });
    });
    var cn = db.cards.filter(function (c) { return c.created >= ws && c.created < we; }).length;
    if (!n && !cn) return html;
    var tags = Object.keys(tc).sort(function (a, b) { return tc[b] - tc[a]; }).filter(function (t) { return tc[t] >= 2; }).slice(0, 3);
    html += '<div class="wk">上周写了 ' + n + ' 句' + (cn ? ' · 攒了 ' + cn + ' 张卡' : '') +
      tags.map(function (t) {
        return ' · <button type="button" class="wk__tag" data-act="search-tag" data-q="#' + esc(t) + '">#' + esc(t) + ' ×' + tc[t] + '</button>';
      }).join('') + '</div>';
    var r = getReview('w' + dayKey(ws));
    if (r && r.next) html += '<div class="wk wk--note">上周留给这周：' + esc(r.next) + '</div>';
    return html;
  }

  /* 句尾的小数字是折痕：这句话连着几句别的话（提到同一个人的、出自同一张卡的）。点开就地展开 */
  function lineEntryHTML(e, ctx) {
    var open = !!foldOpen[e.id];
    var n = 0, linked = [];
    (e.people || []).forEach(function (pid) {
      var c = 0;
      (ctx.byPerson[pid] || []).forEach(function (id) { if (id !== e.id) c++; });
      var press = db.todos.filter(function (t) { return !t.done && !t.dropped && t.personId === pid; }).length;
      if (!c && !press) return;
      linked.push(pid);
      n += c + press;        // 别的句子 + TA 名下还压着的事
    });
    if (e.cardId && ctx.card[e.cardId]) n++;
    var tags = (e.tags || []).map(function (t) {
      return '<button type="button" class="lg lg--btn" data-act="search-tag" data-q="#' + esc(t) + '">#' + esc(t) + '</button>';
    }).join('');
    if (e.type === 'idea') tags = '<span class="lg">想法</span>' + tags;
    var html = '<div class="line' + (e.type === 'idea' ? ' line--idea' : '') + (open ? ' is-open' : '') + '">' +
      '<time class="line__t">' + hm(e.ts) + '</time>' +
      '<div class="line__main">' +
        '<div class="line__text" data-act="entry" data-id="' + e.id + '" data-lp="event">' + esc(e.text) +
          (n ? '<button class="fold" type="button" data-act="fold" data-id="' + e.id + '" aria-expanded="' + (open ? 'true' : 'false') + '" aria-label="和它有关的 ' + n + ' 句">' + n + '</button>' : '') +
        '</div>' +
        (tags ? '<div class="line__tags">' + tags + '</div>' : '') +
      '</div>' +
      '</div>';
    if (open) html += foldPanelHTML(e, linked, ctx);
    return html;
  }

  function foldPanelHTML(e, linked, ctx) {
    var html = '<div class="foldbox">';
    linked.forEach(function (pid) {
      var list = (ctx.byPerson[pid] || []).map(function (id) { return ctx.ev[id]; })
        .filter(function (x) { return x && x.id !== e.id; })
        .sort(function (a, b) { return a.ts - b.ts; });
      html += '<button class="foldbox__h" type="button" data-act="open-person" data-id="' + pid + '">' +
        esc(personName(pid)) + (list.length ? ' · ' + list.length + ' 句' : '') + ' ›</button>';
      list.slice(-4).forEach(function (x) {
        html += '<div class="foldbox__l" data-act="entry" data-id="' + x.id + '"><time>' + esc(md(x.ts)) + '</time><span>' + esc(clamp(x.text, 60)) + '</span></div>';
      });
      db.todos.forEach(function (t) {
        if (t.done || t.dropped || t.personId !== pid) return;
        html += '<div class="foldbox__l is-pressing" data-act="edit-todo" data-id="' + t.id + '"><time>还压着</time><span>' +
          (t.dir === 'them' ? 'TA 答应你：' : '你答应 TA：') + esc(clamp(t.text, 50)) + '</span></div>';
      });
    });
    if (e.cardId && ctx.card[e.cardId]) {
      var c = ctx.card[e.cardId];
      html += '<div class="foldbox__l" data-act="edit-card" data-id="' + c.id + '"><time>下次</time><span>' + esc(clamp(c.next, 70)) + '</span></div>';
    }
    return html + '</div>';
  }

  /* 待办是句子折起的一角：做完点展平，不标红、不计数 */
  function lineTodoHTML(t) {
    var live = !t.done && !t.dropped;
    var st = live && t.due ? dueState(t, Date.now()) : null;
    var tags = '';
    if (t.dropped) tags = '<span class="lg">放掉了</span>';
    else if (t.done) tags = '<span class="lg">做完了</span>';
    else {
      var who = t.personId ? (t.dir === 'them' ? personName(t.personId) + ' 答应我' : '我答应 ' + personName(t.personId)) : '';
      if (who) tags += '<span class="lg">' + esc(who) + '</span>';
      if (t.due) {
        var lab = st ? (st.days === 0 ? (t.time ? '今天 ' + t.time : '今天到期') : st.label) : t.due;
        var pressing = st && st.days >= 0;
        if (st && st.days === 0 && t.time && timedAt(t, Date.now()) > Date.now()) pressing = false;
        tags += '<span class="lg' + (pressing ? ' is-pressing' : '') + '">' + esc(lab) + (st && st.days !== 0 && t.time ? ' ' + esc(t.time) : '') + '</span>';
      } else if (t.time) tags += '<span class="lg">' + esc(t.time) + '</span>';
    }
    return '<div class="line line--todo' + (t.done ? ' is-done' : '') + (t.dropped ? ' is-off' : '') + '">' +
      '<span class="line__t line__t--check">' +
        (t.dropped ? '<span class="todo__check todo__check--off" aria-hidden="true"></span>'
          : '<button class="todo__check" type="button" data-act="toggle-todo" data-id="' + t.id + '" aria-label="' + (t.done ? '取消完成' : '完成') + '">' + CHECK_SVG + '</button>') +
      '</span>' +
      '<div class="line__main"><div class="line__text" data-act="edit-todo" data-id="' + t.id + '" data-lp="todo">' + esc(t.text) + '</div>' +
      (tags ? '<div class="line__tags">' + tags + '</div>' : '') + '</div></div>';
  }

  /* 回执：不是今天写的、今天做完的，今天这一页落一行 ✓。做完的事不消失，它变成今天的记录 */
  function lineReceiptHTML(t) {
    return '<div class="line line--done"><time class="line__t">✓</time>' +
      '<div class="line__main"><div class="line__text" data-act="edit-todo" data-id="' + t.id + '">' + esc(t.text) + '</div>' +
      '<div class="line__tags"><span class="lg">' + hm(t.doneAt) + ' 做完</span></div></div></div>';
  }

  /* 开 app 最多一句：往日的你；没有可递的旧话、今天又空着，才递一句开白 */
  function memoryEchoHTML(hasRows) {
    var s = deckSeen();
    if (s.mem === s.day) return '';
    var ev = pickMemory();
    if (ev) {
      var d = new Date(ev.ts), n = new Date();
      var anniv = d.getMonth() === n.getMonth() && d.getDate() === n.getDate() && d.getFullYear() < n.getFullYear();
      var days = Math.floor((n.getTime() - ev.ts) / DAYMS);
      var head = '往日的你 · ' + (anniv ? (n.getFullYear() - d.getFullYear()) + ' 年前的今天' : days + ' 天前记过一句');
      return '<div class="whisper"><div class="whisper__h">' + esc(head) + '</div>' +
        '<div class="whisper__q" data-act="entry" data-id="' + ev.id + '">' + esc(clamp(ev.text, 90)) + '</div>' +
        '<button class="whisper__x" type="button" data-act="echo-mem-x" aria-label="今天不看了">×</button></div>';
    }
    if (hasRows || !(db.events.length || db.todos.length)) return '';
    return '<div class="whisper"><div class="whisper__h">今天还空着</div>' +
      '<div class="whisper__q">说一句就行，不用完整。记下来的，才算今天。</div>' +
      '<button class="whisper__x" type="button" data-act="echo-mem-x" aria-label="今天不看了">×</button></div>';
  }

  /* 往日的你：一天一条，同月同日优先，按日期哈希选，一天内不跳变 */
  function pickMemory() {
    var todayK = dayKey(Date.now());
    /* 换库（导入/云端采纳/恢复快照）后缓存可能失效：只认还活着的那条，否则按当日哈希重选 */
    if (echoMemSel && echoMemSel.day === todayK && echoMemSel.ev &&
      db.events.some(function (e) { return e.id === echoMemSel.ev.id; })) {
      return echoMemSel.ev;
    }
    var now = Date.now();
    var old = db.events.filter(function (e) { return now - e.ts > 7 * DAYMS; });
    var ev = null;
    if (old.length) {
      var d = new Date();
      var same = old.filter(function (e) {
        var x = new Date(e.ts);
        return x.getMonth() === d.getMonth() && x.getDate() === d.getDate();
      });
      var pool = same.length ? same : old;
      var h = 0;
      for (var i = 0; i < todayK.length; i++) h = (h * 31 + todayK.charCodeAt(i)) >>> 0;
      ev = pool[h % pool.length];
    }
    echoMemSel = { day: todayK, ev: ev };
    return ev;
  }

  /* 应用开着的时候到点：不等系统通知，流里直接递一句（每个时刻只响一次） */
  /* ---------- 到点提醒（应用开着时） ----------
   * 三层：响一声（Web Audio）、系统横幅（Notification API，有权限才走）、
   * 应用内弹层（不依赖任何系统权限，哪儿都能看到）。
   * 安卓安装版的横幅和铃声由原生闹钟负责，这里补弹层，不指望网页自己活到那个点。 */
  var dingCtx = null;
  function unlockDing() {
    if (dingCtx || typeof window === 'undefined') return;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { dingCtx = new AC(); } catch (e) { dingCtx = null; }
  }
  function ding(times) {
    if (!dingCtx) return;
    try { if (dingCtx.state === 'suspended') dingCtx.resume(); } catch (e) { }
    var n = times || 2, t0 = dingCtx.currentTime + 0.02;
    for (var i = 0; i < n; i++) {
      var o = dingCtx.createOscillator(), g = dingCtx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(880, t0 + i * 0.34);
      g.gain.setValueAtTime(0.0001, t0 + i * 0.34);
      g.gain.linearRampToValueAtTime(0.45, t0 + i * 0.34 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.34 + 0.26);
      o.connect(g); g.connect(dingCtx.destination);
      o.start(t0 + i * 0.34); o.stop(t0 + i * 0.34 + 0.3);
    }
  }
  function webBanner(t) {
    try {
      if (!('Notification' in window) || Notification.permission !== 'granted') return;
      if (!/^https?:$/.test(location.protocol)) return;
      var n = new Notification('到点了' + (t.time ? ' · ' + t.time : ''), {
        body: clamp(t.text, 80), tag: 'dibao-' + t.id, renotify: true
      });
      n.onclick = function () { try { window.focus(); } catch (e) { } n.close(); };
    } catch (e) { }
  }
  /* 把一条待办的提醒往后挪：改 due + time，清掉 alerted，原生闹钟跟着重排 */
  function snoozeTodo(id, min) {
    var t = null;
    db.todos.forEach(function (x) { if (x.id === id) t = x; });
    if (!t) return;
    var at = Date.now() + (min || 10) * 60000;
    var d = new Date(at);
    t.due = dayKey(at) === dayKey(Date.now()) ? '今天' : '明天';
    t.time = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    t.alerted = 0;
    saveDB(); render(); syncNativeReminders();
  }
  function reminderSheet(t) {
    openSheet(
      '<div class="sheet__title">到点了' + (t.time ? ' · ' + t.time : '') + '</div>' +
      '<div class="alert__body">' + esc(t.text) + '</div>' +
      '<div class="menu-list">' +
      '<button type="button" id="rdDone">做完了</button>' +
      '<button type="button" id="rdSnooze">10 分钟后再提醒</button>' +
      '<button type="button" id="rdPush">推一天</button>' +
      '</div>', function (sh) {
        $('#rdDone', sh).onclick = function () { closeSheet(); toggleTodo(t.id); };
        $('#rdSnooze', sh).onclick = function () { closeSheet(); snoozeTodo(t.id, 10); toast('10 分钟后再提醒'); };
        $('#rdPush', sh).onclick = function () { closeSheet(); pushTodo(t.id); };
      }, 'sheet--alert');
  }
  function checkTimedAlerts() {
    if (document.hidden || !db) return;
    var now = Date.now(), hit = null;
    db.todos.forEach(function (t) {
      var ta = timedAt(t, now);
      if (!ta || t.done || t.dropped || t.alerted === ta || ta > now || now - ta > 6 * 3600000) return;
      t.alerted = ta;
      if (!hit) hit = t;
    });
    if (!hit) return;
    saveDB(); render();
    buzz(24);
    ding(2);
    webBanner(hit);
    reminderSheet(hit);
  }

  function viewStream() {
    var todayK = dayKey(Date.now());
    var items = [];
    db.events.forEach(function (e) { items.push({ k: 'e', ts: e.ts || 0, e: e }); });
    db.todos.forEach(function (t) {
      items.push({ k: 't', ts: t.created || 0, t: t });
      if (t.done && t.doneAt && dayKey(t.doneAt) !== dayKey(t.created || 0)) items.push({ k: 'r', ts: t.doneAt, t: t });
    });
    var daySet = {};
    items.forEach(function (it) { daySet[dayKey(it.ts)] = 1; });
    var days = Object.keys(daySet).sort();
    if (!days.length || days[days.length - 1] !== todayK) days.push(todayK);
    var show = days.slice(-streamWindow);

    /* 折痕要的索引：一句话提到的人 → 那些句子的 id。一次建好，整页共用 */
    var ctx = { byPerson: {}, ev: {}, card: {} };
    db.events.forEach(function (e) { ctx.ev[e.id] = e; });
    db.cards.forEach(function (c) { ctx.card[c.id] = c; });
    db.events.forEach(function (e) {
      (e.people || []).forEach(function (pid) { (ctx.byPerson[pid] = ctx.byPerson[pid] || []).push(e.id); });
    });

    var html = '';
    if (days.length > show.length) html += '<div class="earlier-wrap"><button class="earlier" type="button" data-act="load-earlier">更早的日子</button></div>';
    html += backupBanner();

    var now0 = new Date();
    var farCut = new Date(now0.getFullYear(), now0.getMonth(), now0.getDate() - 7).getTime();
    show.forEach(function (k) {
      var rows = items.filter(function (it) { return dayKey(it.ts) === k; }).sort(function (a, b) { return a.ts - b.ts; });
      var isToday = k === todayK;
      if (!rows.length && !isToday) return;
      var cls = 'day' + (isToday ? ' day--today' : (new Date(k + 'T00:00:00').getTime() < farCut ? ' day--far' : ' day--near'));
      if (k === targetDay) cls += ' is-target';
      html += '<section class="' + cls + '" data-day="' + k + '">' + seamHTML(k);
      rows.forEach(function (it) {
        html += it.k === 'e' ? lineEntryHTML(it.e, ctx) : (it.k === 't' ? lineTodoHTML(it.t) : lineReceiptHTML(it.t));
      });
      if (isToday) html += memoryEchoHTML(rows.length > 0);
      html += '</section>';
    });
    return html;
  }

  /* 从脊落到某一天：在窗口里就直接滚过去，不在就先把它前面的日子放出来 */
  var jumpDay = '';
  function jumpToDay(k) {
    var todayK = dayKey(Date.now());
    go('#/today');
    if (k === todayK) {
      targetDay = '';
      render();
      requestAnimationFrame(function () { window.scrollTo(0, document.documentElement.scrollHeight); });
      return;
    }
    targetDay = k;
    var daysAfter = {};
    db.events.concat(db.todos).forEach(function (x) {
      var d = dayKey(x.ts || x.created || 0);
      if (d > k) daysAfter[d] = 1;
    });
    streamWindow = Math.max(streamWindow, Object.keys(daysAfter).length + 1);
    jumpDay = k;          // 渲染后由 render 滚到那天（那天按原色显示，不褪）
    render();
  }

  /* ================= 脊 =================
   * 日历、月视图、时间轴、总账，全并成这一条：一天一刻，有内容的刻度实一点。
   * 点一天就地展开那天写了什么；拖右边的轨，像拖进度条一样找日子；横划换月，‹ › 是同一个动作的按钮。 */
  function openSpine(dayK) {
    var d = dayK ? new Date(dayK + 'T00:00:00') : new Date();
    spineMonth = dayK && !isNaN(d.getTime()) ? { y: d.getFullYear(), m: d.getMonth() } : null;
    openSheet('<div id="spineBox"></div>', function (sh) { renderSpine(''); bindSpine(sh); }, 'sheet--spine');
  }

  function spineMonthBase() {
    var now = new Date();
    return spineMonth ? new Date(spineMonth.y, spineMonth.m, 1) : new Date(now.getFullYear(), now.getMonth(), 1);
  }

  function spineShift(n) {
    var b = spineMonthBase(), now = new Date();
    var nb = new Date(b.getFullYear(), b.getMonth() + n, 1);
    if (nb.getTime() > new Date(now.getFullYear(), now.getMonth(), 1).getTime()) return;
    spineMonth = { y: nb.getFullYear(), m: nb.getMonth() };
    renderSpine('');
  }

  function renderSpine(openDay) {
    var box = $('#spineBox');
    if (!box) return;
    var base = spineMonthBase(), now = new Date();
    var y = base.getFullYear(), m = base.getMonth();
    var isCur = y === now.getFullYear() && m === now.getMonth();
    var todayK = dayKey(Date.now());
    var pre = y + '-' + pad2(m + 1) + '-';
    var daysN = new Date(y, m + 1, 0).getDate();
    var counts = {}, byDay = {}, monthN = 0;
    db.events.forEach(function (e) {
      var k = dayKey(e.ts);
      if (k.indexOf(pre) !== 0) return;
      counts[k] = (counts[k] || 0) + 1;
      monthN++;
      (byDay[k] = byDay[k] || []).push(e);
    });
    var ws = weekStartOf(now.getTime());
    var weekN = db.events.filter(function (e) { return e.ts >= ws; }).length;
    var rows = '';
    for (var d = 1; d <= daysN; d++) {
      var k = pre + pad2(d), dd = new Date(y, m, d);
      var fut = k > todayK, isOpen = k === openDay;
      rows += '<div class="spine__row' + (k === todayK ? ' is-today' : '') + (fut ? ' is-future' : '') + (counts[k] ? ' is-has' : '') + (isOpen ? ' is-open' : '') + '" data-day="' + k + '">' +
        '<button class="spine__d" type="button"' + (fut ? ' disabled' : '') + ' aria-expanded="' + (isOpen ? 'true' : 'false') + '">' +
          '<i class="spine__dot"></i>' +
          '<b>' + (k === todayK ? '今天' : d + '日') + '</b>' +
          '<small>' + WEEKDAYS[dd.getDay()] + '</small>' +
          '<span class="spine__n">' + (counts[k] ? counts[k] + ' 句' : '') + '</span>' +
        '</button>';
      if (isOpen) {
        var list = (byDay[k] || []).slice().sort(function (a, b) { return a.ts - b.ts; });
        rows += '<div class="spine__list">';
        list.forEach(function (e) {
          rows += '<div class="spine__l" data-act="entry" data-id="' + e.id + '"><time>' + hm(e.ts) + '</time><span>' + esc(clamp(e.text, 60)) + '</span></div>';
        });
        rows += list.length
          ? '<button class="spine__go" type="button" data-act="spine-jump" data-day="' + k + '">在页里看 ›</button>'
          : '<div class="spine__l"><time></time><span>那天没写</span></div>';
        rows += '</div>';
      }
      rows += '</div>';
    }
    box.innerHTML = '<div class="spine__head">' +
        '<button class="spine__nav" type="button" data-act="spine-prev" aria-label="上个月">‹</button>' +
        '<b>' + y + ' 年 ' + (m + 1) + ' 月</b>' +
        '<button class="spine__nav" type="button" data-act="spine-next" aria-label="下个月"' + (isCur ? ' disabled' : '') + '>›</button>' +
      '</div>' +
      '<div class="spine__sum">' + (monthN ? '这个月 ' + monthN + ' 句' : '这个月没写') + (isCur ? ' · 这周 ' + weekN + ' 句' : '') + '</div>' +
      '<div class="spine__body"><div class="spine__scroll"><div class="spine__rows"><i class="spine__axis" aria-hidden="true"></i>' + rows + '</div></div>' +
        '<div class="spine__rail"><i class="spine__thumb"></i></div></div>' +
      '<div class="spine__foot"><button type="button" class="btn btn--sm btn--ghost" data-act="spine-today">回到今天</button></div>';
    if (openDay) {
      var orow = box.querySelector('.spine__row.is-open');
      if (orow && orow.scrollIntoView) { try { orow.scrollIntoView({ block: 'center' }); } catch (e) { } }
    } else {
      /* 一打开就落在今天，不用先滚 */
      var sc0 = box.querySelector('.spine__scroll'), trow = box.querySelector('.spine__row.is-today');
      if (sc0 && trow) sc0.scrollTop = Math.max(0, trow.offsetTop - Math.round(sc0.clientHeight * 0.42));
    }
  }

  function bindSpine(sh) {
    var rail = $('.spine__rail', sh), scroller = $('.spine__scroll', sh), thumb = $('.spine__thumb', sh);
    function keyAt(clientY) {
      var r = rail.getBoundingClientRect();
      var t = Math.max(0, Math.min(0.999, (clientY - r.top) / Math.max(1, r.height)));
      var b = spineMonthBase();
      var n = new Date(b.getFullYear(), b.getMonth() + 1, 0).getDate();
      return b.getFullYear() + '-' + pad2(b.getMonth() + 1) + '-' + pad2(1 + Math.floor(t * n));
    }
    function syncThumb() {
      if (!thumb || !scroller || !rail) return;
      var rh = rail.getBoundingClientRect().height - thumb.offsetHeight;
      var max = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
      var r = Math.max(0, Math.min(1, scroller.scrollTop / max));
      thumb.style.top = Math.round(r * Math.max(0, rh - 6) + 3) + 'px';
    }
    scroller.addEventListener('scroll', syncThumb, { passive: true });
    syncThumb();
    sh.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('.spine__d') : null;
      if (!b) return;
      var row = b.parentElement;
      renderSpine(row.classList.contains('is-open') ? '' : row.getAttribute('data-day'));
    });

    /* 轨：按住拖，日子从指下过，过一刻震一下；松手落在那天 */
    var drag = null, swipe = null, swallow = 0, todayK = dayKey(Date.now());
    function railMove(e) {
      if (!drag) return;
      var k = keyAt(e.clientY);
      if (k > todayK) k = todayK;
      if (k === drag.last) return;
      drag.last = k;
      buzz(4);
      $$('.spine__row', sh).forEach(function (r) { r.classList.toggle('is-hover', r.getAttribute('data-day') === k); });
      var row = $('.spine__row[data-day="' + k + '"]', sh);
      if (row && row.scrollIntoView) { try { row.scrollIntoView({ block: 'nearest' }); } catch (err) { } }
    }
    function railEnd() {
      if (!drag) return;
      var k = drag.last;
      drag = null;
      $$('.spine__row.is-hover', sh).forEach(function (r) { r.classList.remove('is-hover'); });
      if (k) renderSpine(k);
    }
    rail.addEventListener('pointerdown', function (e) {
      drag = { last: '' };
      if (rail.setPointerCapture) { try { rail.setPointerCapture(e.pointerId); } catch (err) { } }
      railMove(e);
      e.preventDefault();
    });
    rail.addEventListener('pointermove', railMove);
    rail.addEventListener('pointerup', railEnd);
    rail.addEventListener('pointercancel', railEnd);

    /* 横划换月：手势是捷径，‹ › 是正门 */
    sh.addEventListener('pointerdown', function (e) {
      if (e.target.closest && (e.target.closest('.spine__rail') || e.target.closest('textarea') || e.target.closest('input'))) return;
      swipe = { x: e.clientX, y: e.clientY, hit: false, dir: 0 };
    });
    sh.addEventListener('pointermove', function (e) {
      if (!swipe) return;
      var dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
      if (!swipe.hit && Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 2) {
        swipe.hit = true;
        swipe.dir = dx > 0 ? 1 : -1;
        buzz(6);
      }
    });
    function swipeEnd() {
      if (swipe && swipe.hit) { spineShift(swipe.dir === 1 ? -1 : 1); swallow = Date.now(); }
      swipe = null;
    }
    sh.addEventListener('pointerup', swipeEnd);
    sh.addEventListener('pointercancel', swipeEnd);
    sh.addEventListener('click', function (e) {
      if (Date.now() - swallow < 350) { e.stopPropagation(); e.preventDefault(); }
    }, true);
  }

  /* ================= 视图：待办（档案里） ================= */
  function viewTodos() {
    var open = db.todos.filter(function (t) { return !t.done && !t.dropped; });
    var items = open.map(function (t) { return { t: t, st: t.due ? dueState(t, Date.now()) : null }; });
    items.sort(function (a, b) {
      var x = a.st ? a.st.at : Infinity, y = b.st ? b.st.at : Infinity;
      if (x !== y) return x - y;
      return a.t.created - b.t.created;
    });
    var done = db.todos.filter(function (t) { return t.done; })
      .sort(function (a, b) { return (b.doneAt || 0) - (a.doneAt || 0); }).slice(0, 50);
    var dropped = db.todos.filter(function (t) { return t.dropped; })
      .sort(function (a, b) { return (b.dropped || 0) - (a.dropped || 0); });

    var html = '<div class="section-title">还没做完 <span class="count">' + open.length + '</span></div>' +
      '<div class="panel">' +
      (items.length ? items.map(function (x) { return todoHTML(x.t, x.st); }).join('') : '<div class="faint" style="padding:4px 0">没有。在主屏切到「待办」写一句就会进来。</div>') +
      '</div>';

    var chev = '<span class="chev"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 9l6 6 6-6"/></svg></span>';
    if (done.length) {
      html += '<div><button class="group-toggle' + (showDone ? ' is-open' : '') + '" type="button" data-act="toggle-done">' +
        '<span>做完的 ' + done.length + ' 件</span>' + chev + '</button></div>';
      if (showDone) html += '<div class="panel">' + done.map(function (t) { return todoHTML(t, null); }).join('') + '</div>';
    }
    if (dropped.length) {
      html += '<div><button class="group-toggle' + (showDropped ? ' is-open' : '') + '" type="button" data-act="toggle-dropped">' +
        '<span>放掉的 ' + dropped.length + ' 件</span>' + chev + '</button></div>';
      if (showDropped) {
        html += '<div class="panel">' + dropped.map(function (t) {
          return '<div class="todo" data-done="1">' +
            '<span class="todo__check todo__check--off" aria-hidden="true"></span>' +
            '<div class="todo__text" data-act="edit-todo" data-id="' + t.id + '">' + esc(t.text) +
            '<div class="todo__meta"><span class="who">' + esc(t.personId ? personName(t.personId) : '') + '</span>' +
            '<span class="todo__due">已放掉</span></div></div></div>';
        }).join('') + '</div>';
      }
    }
    return html;
  }

  /* ================= 视图：人 ================= */
  function peopleFiltered() {
    var q = peopleQuery.trim().toLowerCase();
    var arr = db.people.slice();
    if (q) {
      arr = arr.filter(function (p) {
        return (p.name || '').toLowerCase().indexOf(q) >= 0 ||
          (p.facts || '').toLowerCase().indexOf(q) >= 0 ||
          (p.hook || '').toLowerCase().indexOf(q) >= 0;
      });
    }
    arr.sort(function (a, b) {
      var la = a.lastTouch || 0, lb = b.lastTouch || 0;
      if (la !== lb) return la - lb;
      return (a.name || '').localeCompare(b.name || '', 'zh');
    });
    return arr;
  }

  function peopleListHTML() {
    var arr = peopleFiltered();
    if (!db.people.length) {
      return emptyHTML('还没有人', '记流水时写 @名字，就会自动建一条档案。');
    }
    if (!arr.length) return emptyHTML('没找到', '换个关键词试试。');
    return arr.map(function (p) {
      var open = db.todos.filter(function (t) { return !t.done && !t.dropped && t.personId === p.id; }).length;
      var meta = p.lastTouch ? relDays(p.lastTouch) : '还没有互动记录';
      var stale = p.lastTouch && (Date.now() - p.lastTouch) > 30 * 86400000;
      return '<div class="person-row" data-act="open-person" data-id="' + p.id + '">' +
        '<div class="avatar">' + esc((p.name || '?').slice(0, 1)) + '</div>' +
        '<div class="person-row__main">' +
        '<div class="person-row__name">' + esc(p.name) + '</div>' +
        '<div class="person-row__meta' + (stale ? ' warn' : '') + '">' + esc(meta) + '</div>' +
        '</div>' +
        (open ? '<span class="badge">' + open + ' 件</span>' : '') +
        '</div>';
    }).join('');
  }

  function commitmentsHTML() {
    var open = db.todos.filter(function (t) { return !t.done && !t.dropped && t.personId; });
    if (!open.length) return '';
    var items = open.map(function (t) {
      return { t: t, st: t.due ? dueState(t, Date.now()) : null };
    });
    // 逾期和快到期的排前面，没写日期的按写下的时间
    items.sort(function (a, b) {
      var x = a.st ? a.st.at : Infinity, y = b.st ? b.st.at : Infinity;
      if (x !== y) return x - y;
      return a.t.created - b.t.created;
    });
    var rows = items.map(function (it) {
      var t = it.t, st = it.st;
      var name = esc(personName(t.personId));
      var due = st && st.label
        ? '<span class="todo__due' + (st.overdue ? ' overdue' : '') + '">' + esc(st.label) + '</span>'
        : '';
      var label = (t.dir === 'them' ? 'TA 欠我 · ' + name : '我欠 · ' + name) + (t.due && !due ? ' · ' + esc(t.due) : '');
      return '<div class="todo" data-done="0">' +
        '<button class="todo__check" type="button" data-act="toggle-todo" data-id="' + t.id + '" aria-label="完成">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.6l4.6 4.6L19 7.2"/></svg></button>' +
        '<div class="todo__text">' + esc(t.text) +
        '<div class="todo__meta"><span class="who">' + label + '</span>' + due + '</div>' +
        '</div></div>';
    }).join('');
    return '<div class="section-title">未了的承诺 <span class="count">' + open.length + '</span></div>' +
      '<div class="panel">' + rows + '</div>';
  }

  function viewPeople() {
    var n = db.people.length;
    return '<div class="search-wrap"><input class="input" id="peopleSearch" type="search" placeholder="搜索名字或备注" value="' + esc(peopleQuery) + '"></div>' +
      commitmentsHTML() +
      (n ? '<div class="section-title">人物 <span class="count">' + n + '</span></div>' : '') +
      '<div class="panel" id="peopleList">' + peopleListHTML() + '</div>' +
      '<div style="margin-top:14px"><button class="btn wide" type="button" data-act="add-person">＋ 新建一个人</button></div>';
  }

  /* ================= 视图：某个人 ================= */
  function viewPerson(id) {
    var p = getPerson(id);
    if (!p) return emptyHTML('找不到这个人', '可能已经被删除了。');

    var evs = db.events.filter(function (e) { return (e.people || []).indexOf(id) >= 0; })
      .sort(function (a, b) { return b.ts - a.ts; });

    var mine = db.todos.filter(function (t) { return t.personId === id && t.dir !== 'them' && !t.dropped; });
    var theirs = db.todos.filter(function (t) { return t.personId === id && t.dir === 'them' && !t.dropped; });

    function commitHTML(t) {
      var st = (!t.done && t.due) ? dueState(t) : null;
      var dueTxt = st ? (st.label || (st.days < 0 ? t.due : '')) : '';
      var due = dueTxt
        ? '<span class="todo__due' + (st.overdue ? ' overdue' : '') + '">' + esc(dueTxt) + '</span>'
        : '';
      return '<div class="todo" data-done="' + (t.done ? '1' : '0') + '">' +
        '<button class="todo__check" type="button" data-act="toggle-todo" data-id="' + t.id + '" aria-label="完成">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.6l4.6 4.6L19 7.2"/></svg></button>' +
        '<div class="todo__text" data-act="edit-todo" data-id="' + t.id + '">' + esc(t.text) +
        (due ? '<div class="todo__meta"><span class="who"></span>' + due + '</div>' : '') +
        '</div></div>';
    }

    var html = '<div class="row" style="gap:12px;margin-bottom:14px">' +
      '<div class="avatar" style="width:48px;height:48px;font-size:19px">' + esc((p.name || '?').slice(0, 1)) + '</div>' +
      '<div style="flex:1;min-width:0">' +
      '<div style="font-size:19px;font-weight:650">' + esc(p.name) + '</div>' +
      '<div class="muted">' + esc(p.lastTouch ? relDays(p.lastTouch) : '还没有互动记录') + ' · ' + evs.length + ' 条记录</div>' +
      '</div></div>';

    html += '<div class="panel">' +
      '<div class="field"><label>关于 TA（怎么认识的、在意什么、近况）</label>' +
      '<textarea class="textarea" id="personFacts" data-pid="' + p.id + '" placeholder="例：大学室友，做产品的。女儿刚上小学。不喜欢被临时约。">' + esc(p.facts || '') + '</textarea></div>' +
      '<div class="field" style="margin-bottom:0"><label>下次可以聊</label>' +
      '<input class="input" id="personHook" data-pid="' + p.id + '" value="' + esc(p.hook || '') + '" placeholder="例：问问他换工作的事">' +
      '</div></div>';

    html += '<div class="section-title">我答应 TA 的 <span class="count">' + mine.filter(function (t) { return !t.done; }).length + '</span></div>' +
      '<div class="panel">' + (mine.length ? mine.map(commitHTML).join('') : '<div class="faint" style="padding:4px 0">没有</div>') +
      '<button class="btn btn--sm" type="button" data-act="add-commit" data-pid="' + p.id + '" data-dir="me" style="margin-top:8px">＋ 加一件</button></div>';

    html += '<div class="section-title">TA 答应我的 <span class="count">' + theirs.filter(function (t) { return !t.done; }).length + '</span></div>' +
      '<div class="panel">' + (theirs.length ? theirs.map(commitHTML).join('') : '<div class="faint" style="padding:4px 0">没有</div>') +
      '<button class="btn btn--sm" type="button" data-act="add-commit" data-pid="' + p.id + '" data-dir="them" style="margin-top:8px">＋ 加一件</button></div>';

    /* 这个人教过你的事：卡不再只按文字相似度拦人，它跟着人走 */
    var lessons = db.cards.filter(function (c) { return (c.people || []).indexOf(id) >= 0; });
    if (lessons.length) {
      html += '<div class="section-title">TA 教过你的事 <span class="count">' + lessons.length + '</span></div>';
      html += '<div class="panel">' + lessons.map(function (c) {
        return '<div class="lesson" data-act="edit-card" data-id="' + c.id + '">' +
          '<div class="lesson__next">' + esc(c.next) + '</div>' +
          '<div class="lesson__scene">' + esc(clamp(c.scene, 42)) + '</div>' +
          '</div>';
      }).join('') + '</div>';
    }

    html += '<div class="section-title">关于 TA 的记录 <span class="count">' + evs.length + '</span></div>';
    if (evs.length) {
      html += '<div class="panel">' + evs.map(function (e) {
        return '<div class="entry" data-type="' + (e.type || 'flow') + '">' +
          '<div class="entry__time entry__time--wide">' + md(e.ts) + '</div>' +
          '<div class="entry__body"><div class="entry__text" data-act="entry" data-id="' + e.id + '">' + esc(e.text) + '</div>' +
          ((e.tags || []).length ? '<div class="entry__meta">' + e.tags.map(tagHTML).join('') + '</div>' : '') +
          '</div></div>';
      }).join('') + '</div>';
    } else {
      html += emptyHTML('还没有互动记录', '在「快记」里写一条带 @' + p.name + ' 的流水就会出现在这里。');
    }

    html += '<div style="margin-top:16px;display:flex;gap:8px">' +
      '<button class="btn" type="button" data-act="log-for-person" data-id="' + p.id + '">记一笔关于 TA 的</button>' +
      '<button class="btn btn--danger" type="button" data-act="del-person" data-id="' + p.id + '">删除</button>' +
      '</div>';

    return html;
  }

  /* ================= 视图：经验卡 ================= */
  function cardsFiltered() {
    var q = cardsQuery.trim().toLowerCase();
    var arr = db.cards.slice();
    if (q) {
      arr = arr.filter(function (c) {
        return [c.scene, c.did, c.result, c.next, (c.tags || []).join(' ')].join(' ').toLowerCase().indexOf(q) >= 0;
      });
    }
    if (cardSort === 'recent') {
      arr.sort(function (a, b) { return (b.created || 0) - (a.created || 0); });
    } else if (cardSort === 'stale') {
      arr.sort(function (a, b) { return (a.lastUsed || 0) - (b.lastUsed || 0); });
    } else {
      arr.sort(function (a, b) { return (b.uses || 0) - (a.uses || 0); });
    }
    return arr;
  }

  function demoCardHTML() {
    return '<article class="card-item" style="opacity:.6;border-style:dashed">' +
      '<h3 class="card-item__scene">例：同事临下班让我接个活</h3>' +
      '<div class="card-item__next"><b>下次：</b>先问「什么时候要」，再说我手上还有什么，让对方选。</div>' +
      '<details><summary>当时的做法与结果</summary><div class="card-item__detail">' +
      '<b>当时的做法</b>直接答应了，加班到 11 点，自己的事没做完。' +
      '<b style="margin-top:10px">结果</b>对方没觉得这是帮忙，下次还这样。' +
      '</div></details>' +
      '<div class="card-item__foot"><span class="faint">这是示例，删不掉，也不用删</span></div></article>';
  }

  function cardsListHTML() {
    if (cardsMode === 'ideas') {
      var ideas = db.events.filter(function (e) { return e.type === 'idea'; })
        .sort(function (a, b) { return b.ts - a.ts; });
      var q = cardsQuery.trim().toLowerCase();
      if (q) ideas = ideas.filter(function (e) { return (e.text || '').toLowerCase().indexOf(q) >= 0; });
      if (!ideas.length) return emptyHTML('想法池是空的', '在快记里切到「想法」，随手丢一句进来。攒一阵再回头看，很多会自动归堆。');
      return '<div class="panel">' + ideas.map(function (e) {
        return '<div class="entry" data-type="idea">' +
          '<div class="entry__time">' + md(e.ts) + '</div>' +
          '<div class="entry__body"><div class="entry__text">' + esc(e.text) + '</div>' +
          '<div class="entry__meta"><button class="mini-link" type="button" data-act="idea-to-card" data-id="' + e.id + '">提炼成经验卡 →</button>' +
          '<button class="mini-link" type="button" data-act="del-event" data-id="' + e.id + '">删除</button></div>' +
          '</div></div>';
      }).join('') + '</div>';
    }

    var arr = cardsFiltered();
    if (!db.cards.length) {
      return '<div style="margin-bottom:6px">' + demoCardHTML() + '</div>' +
        emptyHTML('还没有自己的卡', '经验卡不是日记，是一条「下次遇到就这么做」的规则。') +
        '<div style="margin-top:4px"><button class="btn btn--primary wide" type="button" data-act="add-card">＋ 建第一张卡</button></div>';
    }
    if (!arr.length) return emptyHTML('没找到', '换个词试试。');
    return arr.map(cardHTML).join('');
  }

  /* 卡只有被用上才算数。这里把「很久没碰」的挑出来，不让它们烂在列表底部。 */
  function staleCardsHTML() {
    var now = Date.now(), DAY = 86400000;
    var list = db.cards.filter(function (c) {
      if (c.lastUsed) return now - c.lastUsed > 14 * DAY;
      return c.created && now - c.created > 7 * DAY;
    }).sort(function (a, b) { return (a.lastUsed || 0) - (b.lastUsed || 0); }).slice(0, 3);
    if (!list.length) return '';
    /* 提示条不是卡片：它在说「这张该翻出来了」，不该跟下面的完整卡长一个样 */
    return '<div class="section-title">该拿出来看一遍 <span class="count">' + list.length + '</span></div>' +
      '<div class="stale-list">' + list.map(function (c) {
        return '<div class="stale-row">' +
          '<span class="stale-row__t">' + esc(c.scene) + '</span>' +
          '<span class="stale-row__m">' + (c.lastUsed ? relTime(c.lastUsed) + '用过' : '还没拿出来过') + '</span>' +
          '<button class="stale-row__b" type="button" data-act="use-card" data-id="' + c.id + '">用上了</button>' +
          '</div>';
      }).join('') + '</div>';
  }

  function viewCards() {
    return '<div class="seg" style="margin-bottom:10px">' +
      '<button type="button" data-act="cards-mode" data-mode="cards" aria-pressed="' + (cardsMode === 'cards') + '">经验卡</button>' +
      '<button type="button" data-act="cards-mode" data-mode="ideas" aria-pressed="' + (cardsMode === 'ideas') + '">想法池</button>' +
      '</div>' +
      '<div class="search-wrap"><input class="input" id="cardsSearch" type="search" placeholder="搜场景、做法、标签" value="' + esc(cardsQuery) + '"></div>' +
      (cardsMode === 'cards'
        ? '<div class="row spread" style="margin-bottom:10px">' +
          '<select class="input" id="cardSort" style="width:auto;padding:6px 10px;font-size:13px;border-radius:var(--radius-xs)">' +
          '<option value="recent"' + (cardSort === 'recent' ? ' selected' : '') + '>最近创建</option>' +
          '<option value="stale"' + (cardSort === 'stale' ? ' selected' : '') + '>最久没复习</option>' +
          '<option value="most"' + (cardSort === 'most' ? ' selected' : '') + '>最常用</option>' +
          '</select>' +
          '<button class="btn btn--sm btn--ghost" type="button" data-act="add-card">＋ 新建</button></div>'
        : '') +
      (cardsMode === 'cards' && !cardsQuery.trim() ? staleCardsHTML() : '') +
      '<div id="cardsList">' + cardsListHTML() + '</div>';
  }

  /* ================= 周：只留「给下周留一句」 =================
   * 周报页没有了。上一周写了多少，写在周一那条重缝上；想改哪件事，周日那张牌里留一句，缝会把它带出来。 */
  function getReview(week) {
    for (var i = 0; i < db.reviews.length; i++) if (db.reviews[i].week === week) return db.reviews[i];
    return null;
  }
  function setWeekNext(week, text) {
    var r = getReview(week);
    if (!r) { r = { id: uid(), week: week, text: '', created: Date.now() }; db.reviews.push(r); }
    r.next = text;
    saveDB();
  }
  var saveSoon = debounce(saveDB, 400);

  /* ================= 视图：搜索 ================= */
  function groupHTML(title, rowsHTML, count, more) {
    if (!count) return '';
    return '<div class="section-title">' + title + ' <span class="count">' + count + '</span></div>' +
      '<div class="panel">' + rowsHTML + '</div>' +
      (more > 0 ? '<div class="faint" style="margin:-2px 2px 0">还有 ' + more + ' 条没显示，把关键词说细一点</div>' : '');
  }

  function searchResultsHTML() {
    var q = searchQuery.trim();
    if (!q) {
      var openN = db.todos.filter(function (t) { return !t.done && !t.dropped; }).length;
      var ideaN = db.events.filter(function (e) { return e.type === 'idea'; }).length;
      return '<div class="index">' +
        '<button type="button" data-act="index-go" data-to="#/people"><span>人物</span><em>' + db.people.length + '</em><i>›</i></button>' +
        '<button type="button" data-act="index-go" data-to="#/cards"><span>经验卡</span><em>' + db.cards.length + '</em><i>›</i></button>' +
        '<button type="button" data-act="index-go" data-to="#/cards" data-mode="ideas"><span>想法</span><em>' + ideaN + '</em><i>›</i></button>' +
        '<button type="button" data-act="index-go" data-to="#/todos"><span>待办</span><em>' + openN + '</em><i>›</i></button></div>' +
        '<div class="index__tip">搜人名、场景、关键词都行；多个词用空格分开，会同时匹配。<br>' +
        '例：<code>临时 加班</code>　<code>拒绝</code>　<code>#工作</code></div>';
    }
    var ts = splitTerms(q);
    var out = '', total = 0;

    var ppl = db.people.filter(function (p) {
      return hit(p.name, ts) || hit(p.facts, ts) || hit(p.hook, ts);
    });
    total += ppl.length;
    if (ppl.length) {
      var rows = ppl.slice(0, 20).map(function (p) {
        var sub = hit(p.facts, ts) ? snip(p.facts, ts, 50) : (hit(p.hook, ts) ? snip(p.hook, ts, 50) : '');
        return '<div class="person-row" data-act="open-person" data-id="' + p.id + '">' +
          '<div class="avatar">' + esc((p.name || '?').slice(0, 1)) + '</div>' +
          '<div class="person-row__main">' +
          '<div class="person-row__name">' + hl(p.name, ts) + '</div>' +
          (sub ? '<div class="person-row__meta">' + hl(sub, ts) + '</div>' : '') +
          '</div></div>';
      }).join('');
      out += groupHTML('人', rows, ppl.length, ppl.length - 20);
    }

    var cards = db.cards.filter(function (c) {
      return hit(c.scene, ts) || hit(c.did, ts) || hit(c.result, ts) || hit(c.next, ts) || hitList(c.tags, ts);
    });
    total += cards.length;
    if (cards.length) {
      var crows = cards.slice(0, 20).map(function (c) {
        return '<div class="srow" data-act="edit-card" data-id="' + c.id + '">' +
          '<div class="srow__title">' + hl(c.scene, ts) + '</div>' +
          '<div class="srow__sub">下次：' + hl(snip(c.next, ts, 70), ts) + '</div></div>';
      }).join('');
      out += groupHTML('经验卡', crows, cards.length, cards.length - 20);
    }

    var evs = db.events.filter(function (e) {
      return hit(e.text, ts) || hitList(e.tags, ts) || hitList((e.people || []).map(personName), ts);
    }).sort(function (a, b) { return b.ts - a.ts; });
    total += evs.length;
    if (evs.length) {
      var erows = evs.slice(0, 30).map(function (e) {
        var meta = md(e.ts) + ' ' + hm(e.ts) + (e.type === 'idea' ? ' · 想法' : '');
        var who = (e.people || []).map(personName).filter(Boolean).join(' ');
        if (who) meta += ' · @' + who;
        return '<div class="srow" data-act="entry" data-id="' + e.id + '">' +
          '<div class="srow__meta">' + esc(meta) + '</div>' +
          '<div class="srow__title">' + hl(snip(e.text, ts, 110), ts) + '</div></div>';
      }).join('');
      out += groupHTML('记录', erows, evs.length, evs.length - 30);
    }

    var tds = db.todos.filter(function (t) { return hit(t.text, ts); });
    total += tds.length;
    if (tds.length) {
      var trows = tds.slice(0, 15).map(function (t) {
        var who = t.personId ? personName(t.personId) : '';
        if (t.dropped) {
          /* 放掉的不出勾：它不是没做完，是决定不做了。点进去可以恢复 */
          return '<div class="todo" data-done="1">' +
            '<span class="todo__check todo__check--off" aria-hidden="true"></span>' +
            '<div class="todo__text" data-act="edit-todo" data-id="' + t.id + '">' + hl(t.text, ts) +
            '<div class="todo__meta"><span class="who">' + (who ? esc(who) : '') + '</span>' +
            '<span class="todo__due">已放掉</span></div>' +
            '</div></div>';
        }
        return '<div class="todo" data-done="' + (t.done ? '1' : '0') + '">' +
          '<button class="todo__check" type="button" data-act="toggle-todo" data-id="' + t.id + '">✓</button>' +
          '<div class="todo__text" data-act="edit-todo" data-id="' + t.id + '">' + hl(t.text, ts) +
          (who ? '<span class="who">' + esc(who) + '</span>' : '') + '</div></div>';
      }).join('');
      out += groupHTML('待办', trows, tds.length, tds.length - 15);
    }

    /* 周记没有了独立页面：留给下周的那句，在周一的重缝上、周日那张牌里。搜到就落回那天 */
    var rvs = db.reviews.filter(function (r) { return hit(r.text, ts) || hit(r.next, ts); });
    total += rvs.length;
    if (rvs.length) {
      var rrows = rvs.slice(0, 10).map(function (r) {
        var dk = String(r.week || '').replace(/^w/, '');
        var d = new Date(dk + 'T00:00:00');
        var label = isNaN(d.getTime()) ? '那周' : md(d.getTime()) + ' 那周';
        var body = (r.next ? '留给下周：' + r.next : r.text);
        return '<div class="srow" data-act="open-week" data-week="' + esc(r.week) + '">' +
          '<div class="srow__meta">' + esc(label) + '</div>' +
          '<div class="srow__title">' + hl(snip(body, ts, 110), ts) + '</div></div>';
      }).join('');
      out += groupHTML('那周留的', rrows, rvs.length, rvs.length - 10);
    }

    if (!total) {
      return '<div class="empty"><b>没有找到</b>换个词试试。也可以直接搜人名的字，或者 #标签。</div>';
    }
    return '<div class="faint" style="margin:0 2px 2px">共 ' + total + ' 条</div>' + out;
  }

  function viewSearch() {
    return '<div class="search-wrap"><input class="input" id="globalSearch" type="search" placeholder="搜记录、卡片、人、待办、周记" value="' + esc(searchQuery) + '" autocomplete="off" autocorrect="off"></div>' +
      '<div id="searchResults">' + searchResultsHTML() + '</div>';
  }

  /* ================= 渲染 ================= */
  function render() {
    var r0 = parseRoute();
    /* 旧的 #/review、#/month 不留在地址栏里：改回今天页，书签下次打开也不会错位 */
    if (r0.name === 'review' || r0.name === 'month') {
      try { history.replaceState(null, '', '#/today'); } catch (e) { }
    }
    var r = r0.name === 'review' || r0.name === 'month' ? { name: 'today', arg: '' } : r0;
    var key = r.name + '/' + r.arg;
    var sameRoute = key === lastRouteKey;
    lastRouteKey = key;

    /* 旧的 #/review、#/month 路由不清，一并落回今天这一页 */
    var isStream = r.name === 'today' || r.name === 'review' || r.name === 'month';
    var back = $('#backBtn');
    var sub = $('#topSub');

    if (isStream) {
      $('#topTitle').textContent = '底稿';
      var tw = $('#titleWrap'); if (tw) tw.classList.add('is-cal');
      var d = new Date();
      if (sub) sub.textContent = (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + WEEKDAYS[d.getDay()];
    } else {
      var tw2 = $('#titleWrap'); if (tw2) tw2.classList.remove('is-cal');
      var title = '待办';
      if (r.name === 'person') {
        var p = getPerson(r.arg);
        title = p ? p.name : '人';
      } else if (r.name === 'search') title = '搜索';
      else if (r.name === 'people') title = '人物';
      else if (r.name === 'cards') title = (cardsMode === 'ideas' ? '想法' : '经验卡');
      $('#topTitle').textContent = title;
      var subTxt = '';
      if (r.name === 'todos') {
        var op = db.todos.filter(function (t) { return !t.done && !t.dropped; });
        subTxt = op.length + ' 件压着';
      } else if (r.name === 'people') subTxt = db.people.length + ' 人';
      else if (r.name === 'cards') subTxt = cardsMode === 'ideas'
        ? db.events.filter(function (e) { return e.type === 'idea'; }).length + ' 条想法'
        : db.cards.length + ' 张卡';
      else if (r.name === 'person') {
        var pe = getPerson(r.arg);
        var pEv = pe ? db.events.filter(function (e) { return (e.people || []).indexOf(pe.id) >= 0; }).length : 0;
        var pTd = pe ? db.todos.filter(function (t) { return !t.done && !t.dropped && t.personId === pe.id; }).length : 0;
        subTxt = (pEv ? pEv + ' 句' : '还没有记录') + (pTd ? ' · ' + pTd + ' 件压着' : '');
      } else if (r.name === 'search') subTxt = '';
      if (sub) sub.textContent = subTxt;
    }
    back.classList.toggle('hide', isStream);

    var body = '';
    if (r.name === 'person') body = viewPerson(r.arg);
    else if (r.name === 'people') body = viewPeople();
    else if (r.name === 'cards') body = viewCards();
    else if (r.name === 'search') body = viewSearch();
    else if (r.name === 'todos') body = viewTodos();
    else body = viewStream();

    var view = $('#view');
    var wasBottom = isStream && (!sameRoute || nearBottom(140));
    var keepY = sameRoute ? (window.scrollY || document.documentElement.scrollTop || 0) : 0;
    view.innerHTML = body;

    /* 输入条只活在主屏 */
    var shell = $('#composerShell');
    if (shell) shell.classList.toggle('hide', !isStream);
    document.body.classList.toggle('has-composer', isStream);

    if (isStream) {
      if (!sameRoute) {
        view.classList.remove('is-enter');
        void view.offsetWidth;
        view.classList.add('is-enter');
      } else {
        view.classList.remove('is-enter');
      }
      if (jumpDay) {
        var jd = view.querySelector('.day[data-day="' + jumpDay + '"]');
        jumpDay = '';
        if (jd) {
          if (jd.scrollIntoView) jd.scrollIntoView({ block: 'start' });
        } else targetDay = '';
      } else if (wasBottom) {
        scrollToBottom();
      } else if (keepY && (window.scrollY || document.documentElement.scrollTop || 0) !== keepY) {
        window.scrollTo(0, keepY);
      }
      if (targetDay && !view.querySelector('.day[data-day="' + targetDay + '"]')) targetDay = '';
      renderHitBar();
      updateDeckDot();
    } else if (!sameRoute) {
      view.classList.remove('is-enter');
      void view.offsetWidth;
      view.classList.add('is-enter');
      window.scrollTo(0, 0);
      isScrolled = false;
      document.body.classList.remove('is-scrolled');
    } else if (keepY && (window.scrollY || document.documentElement.scrollTop || 0) !== keepY) {
      window.scrollTo(0, keepY);
    }
    onScroll();
    if (r.name === 'search' && !sameRoute) {
      var si = $('#globalSearch');
      if (si) si.focus();
    }

    /* 刚勾完的那一条弹一下 */
    if (popTodoId) {
      var tick = document.querySelector('.todo__check[data-id="' + popTodoId + '"]');
      var row = tick && tick.closest ? (tick.closest('.line') || tick.closest('.todo')) : null;
      if (row) {
        row.classList.add('pop');
        setTimeout(function () { row.classList.remove('pop'); }, 420);
      }
      popTodoId = '';
    }

    if (popCardId) {
      var btn = document.querySelector('[data-act="use-card"][data-id="' + popCardId + '"]');
      var card = btn && btn.closest ? btn.closest('.card-item') : null;
      if (card) {
        card.classList.add('pop');
        setTimeout(function () { card.classList.remove('pop'); }, 620);
      }
      popCardId = '';
    }
  }

  function autoGrow(el) {
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 132) + 'px';
  }
  function updateSend() {
    var ta = $('#composerText'), b = $('#sendBtn');
    if (ta && b) b.disabled = !ta.value.trim();
  }
  /* 常驻输入条的状态：模式、占位、「下次」行的开合。不重建 DOM，键盘和焦点都不动 */
  /* 常驻输入条的状态：模式、占位、「下次」行的开合。不重建 DOM，键盘和焦点都不动 */
  function updateComposerUI() {
    var shell = $('#composerShell');
    if (!shell) return;
    $$('.composer__modes [data-type]', shell).forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-type') === composerType ? 'true' : 'false');
    });
    var ta = $('#composerText');
    if (ta) {
      /* 第一句之前，只留一行浅字告诉你能说什么；写过一句就让位 */
      var blank = !db.events.length && !db.todos.length;
      ta.placeholder = (blank && composerType === 'flow') ? '试试：提醒我18点去楼下拿快递' : PLACEHOLDER[composerType];
    }
    var nextShown = composerType === 'flow' && nextOpen;
    var nr = $('#nextRow');
    if (nr) nr.hidden = !nextShown;
    var nt = $('#nextToggle');
    if (nt) nt.classList.toggle('hide', composerType !== 'flow' || nextShown);
  }

  /* ---------- 理解条：还没发出去，就让你看见它认成了什么 ----------
   * 压成一行、最多三块，像键盘候选词。点一块直接改写输入框里的字。
   * 写到谁，谁名下压着的事、你记过的教训，也在这一行递过来——这是回声唯一「打字时」的出口。 */
  function renderParseBar() {
    var bar = $('#parseBar');
    var ta = $('#composerText');
    if (!bar || !ta) return;
    var text = ta.value;
    var chips = [];
    function push(s) { if (chips.length < 3) chips.push(s); }
    if (text.trim()) {
      var ck = parseClock(text);
      var cm = /@[^\s@#，。,.!?！？、；;：:]+/.test(text) ? detectCommitment(text, ['_']) : null;
      if (ck) {
        /* 默认模式写了钟点却没写「提醒我」：不吭声只会记成流水，用户以为会响。
           把时刻这块本身做成出口，点一下当场按待办落库并排提醒。 */
        if (composerType === 'flow' && !ck.remind && !cm) {
          push('<button class="pchip is-time is-press" type="button" data-act="to-todo">' + ck.time + ' · 记成待办 ›</button>');
        } else {
          push('<span class="pchip is-time">' + ck.time + (ck.remind ? ' · 到点提醒' : '') + '</span>');
        }
      }
      var reAt = /@([^\s@#，。,.!?！？、；;：:]+)/g, m, seenNames = {};
      var ctxChip = '';
      while ((m = reAt.exec(text))) {
        var nm = refName(m[1]);
        if (!nm || seenNames[nm]) continue;
        seenNames[nm] = 1;
        var p = findPersonByName(nm);
        /* 认识的人不再单独摆一块：他名下压着的事（或你记过的教训）本身就带着名字 */
        if (!p) { push('<button class="pchip is-person" type="button" data-act="pick-person" data-name="' + esc(nm) + '">@' + esc(nm) + ' · 新</button>'); continue; }
        if (p && !ctxChip) {
          var open = db.todos.filter(function (x) { return !x.done && !x.dropped && x.personId === p.id; });
          var lesson = personLesson(p.id, text);
          if (open.length) ctxChip = '<button class="pchip is-press" type="button" data-act="edit-todo" data-id="' + open[0].id + '">' + esc(nm) + ' 名下压着 ' + open.length + ' 件 ›</button>';
          else if (lesson) ctxChip = '<button class="pchip is-press" type="button" data-act="edit-card" data-id="' + lesson.id + '">' + esc(nm) + ' · 你记过：' + esc(clamp(lesson.next, 12)) + '</button>';
          else push('<button class="pchip is-person" type="button" data-act="pick-person" data-name="' + esc(nm) + '">@' + esc(nm) + '</button>');
        }
      }
      var dw = dueWordFrom(text);
      if (!dw && ck) dw = ck.day ? '明天' : '今天';   // 只写了时刻：把落在哪一天也摆出来，点一下能改
      var cmTxt = cm ? (cm.dir === 'them' ? 'TA 答应我' : '我答应') : '';
      var at = dw ? parseDue(dw) : null;
      /* 日期和承诺是同一件事的两半：并成一块，给「TA 名下压着的事」留位置 */
      if (at) {
        push('<button class="pchip is-due" type="button" data-act="pick-date" data-word="' + esc(dw) + '">' + esc(dw) + ' → ' + md(at) + (cmTxt ? ' · ' + cmTxt : '') + '</button>');
      } else if (cmTxt) push('<span class="pchip">' + cmTxt + '</span>');
      if (ctxChip) push(ctxChip);
      if (hitCard && !hitExpanded) {
        push('<button class="pchip is-press" type="button" data-act="hit-open">你记过：' + esc(clamp(hitCard.next, 12)) + '</button>');
      }
      if (composerType === 'todo' && !cm && !ck) push('<span class="pchip">记成待办</span>');
    }
    var html = chips.join('');
    if (bar.innerHTML !== html) bar.innerHTML = html;
    bar.hidden = !chips.length;
  }
  function setComposerText(v) {
    var ta = $('#composerText');
    ta.value = v; draft = v; autoGrow(ta); updateSend(); renderParseBar(); runHitCheck(); saveDraftSoon();
    ta.focus();
    try { ta.setSelectionRange(v.length, v.length); } catch (e) { }
  }
  function replaceDueWord(text, word) {
    var re = new RegExp(TIME_WORDS.source, 'g'), m, last = -1, len = 0;
    while ((m = re.exec(text))) { if (parseDue(m[0])) { last = m.index; len = m[0].length; } if (m.index === re.lastIndex) re.lastIndex++; }
    if (last < 0) return text.replace(/\s+$/, '') + ' ' + word;
    return text.slice(0, last) + word + text.slice(last + len);
  }
  function replaceFirstPerson(text, name) {
    return text.replace(/@[^\s@#，。,.!?！？、；;：:]+/, function (all) { var n = refName(all.slice(1)); return '@' + name + all.slice(1 + n.length); });
  }
  function openPersonPick(name) {
    var ta = $('#composerText');
    openSheet('<div class="sheet__title">这句话里的 @' + esc(name) + ' 是谁</div>' +
      '<div class="menu-list">' +
      db.people.slice().sort(function (a, b) { return (b.lastTouch || 0) - (a.lastTouch || 0); }).map(function (p) {
        return '<button type="button" data-pick="' + esc(p.name) + '">' + esc(p.name) + '</button>';
      }).join('') +
      '<button type="button" data-pick="__new__">新建「' + esc(name) + '」</button>' +
      '</div>', function (sh) {
      $$('[data-pick]', sh).forEach(function (b) {
        b.onclick = function () {
          var v = b.getAttribute('data-pick');
          closeSheet();
          if (v !== '__new__') setComposerText(replaceFirstPerson(ta.value, v));
          else focusComposer();
        };
      });
    });
  }
  function openDatePick(word) {
    var ta = $('#composerText');
    var d = new Date();
    function fmt(n) { var x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); return (x.getMonth() + 1) + '月' + x.getDate() + '日'; }
    openSheet('<div class="sheet__title">' + esc(word) + ' 是哪天</div>' +
      '<div class="datepick">' +
      [[1, '明天'], [2, '后天'], [3, '大后天']].map(function (x) { return '<button type="button" class="btn" data-pickday="' + fmt(x[0]) + '">' + x[1] + '</button>'; }).join('') +
      '<label class="datepick__custom"><input type="date" id="pickDate"> 选一天</label>' +
      '</div>', function (sh) {
      $$('[data-pickday]', sh).forEach(function (b) { b.onclick = function () { closeSheet(); setComposerText(replaceDueWord(ta.value, b.getAttribute('data-pickday'))); }; });
      var ip = $('#pickDate', sh);
      ip.onchange = function () {
        if (!ip.value) return;
        var p = ip.value.split('-');
        closeSheet();
        setComposerText(replaceDueWord(ta.value, Number(p[1]) + '月' + Number(p[2]) + '日'));
      };
    });
  }

  /* ================= 操作 ================= */
  function makeTodo(o) {
    return {
      id: uid(), created: Date.now(),
      text: o.text, done: false, doneAt: 0, dropped: false,
      personId: o.personId || '', dir: o.dir || '',
      due: o.due || '', time: o.time || '', alerted: false,
      pushes: 0, tags: o.tags || []
    };
  }

  function commitComposer() {
    var ta = $('#composerText');
    if (!ta) return;
    var text = ta.value.trim();
    if (!text) return;
    buzz(6);

    var nextEl = $('#nextText');
    var nextVal = nextEl ? nextEl.value.trim() : '';
    var entry = null, newCard = null, newTodo = null;
    var refs = parseEntry(text, Date.now());

    /* 「提醒我…」不管在哪个模式，都直接记成待办并定好时刻 */
    if (composerType === 'todo' || refs.remind) {
      var ct = refs.commitment;
      newTodo = makeTodo({
        text: ct ? ct.text : (refs.remindText || (refs.time ? '到点提醒' : (refsToNames(text) || text))),
        personId: ct ? ct.personId : (refs.people[0] || ''),
        dir: ct ? ct.dir : (refs.people.length ? 'me' : ''),
        due: ct ? (ct.due || refs.dueWord) : refs.dueWord,
        time: refs.time, tags: refs.tags
      });
      db.todos.unshift(newTodo);
      touchPeople(refs.people, Date.now());
      if (refs.created.length) toast('已新建人物：' + refs.created.join('、'));
    } else {
      entry = {
        id: uid(), ts: Date.now(), type: composerType, text: text,
        tags: refs.tags, people: refs.people
      };
      db.events.unshift(entry);
      touchPeople(refs.people, Date.now());
      if (refs.created.length) toast('已新建人物：' + refs.created.join('、'));

      /* 写了「下次怎么做」，就地变成一张卡 */
      if (nextVal) {
        newCard = {
          id: uid(), scene: clamp(stripRefs(text), 48), did: '', result: '',
          next: nextVal, tags: refs.tags, people: refs.people.slice(),
          created: Date.now(), uses: 0, lastUsed: 0
        };
        db.cards.unshift(newCard);
        entry.cardId = newCard.id;
      }
      /* 认出了承诺，顺手记一笔，挂在人身上 */
      if (refs.commitment) {
        newTodo = makeTodo({
          text: refs.commitment.text, personId: refs.commitment.personId,
          dir: refs.commitment.dir, due: refs.commitment.due, time: refs.time, tags: refs.tags
        });
        db.todos.unshift(newTodo);
      }
    }

    draft = '';
    nextDraft = '';
    nextOpen = false;
    dropDraft();
    hitCard = null;
    hitExpanded = false;
    hitDone = '';
    targetDay = '';
    var bottomStick = isStreamBottom();

    saveDB();
    render();

    /* 输入条是常驻的：焦点、光标、键盘都不丢 */
    var t2 = $('#composerText');
    if (t2) {
      t2.value = '';
      autoGrow(t2);
      t2.focus();
      try { t2.setSelectionRange(0, 0); } catch (e) { }
    }
    var n2 = $('#nextText');
    if (n2) n2.value = '';
    updateComposerUI();
    updateSend();
    renderParseBar();
    if (bottomStick) window.scrollTo(0, document.documentElement.scrollHeight);

    /* 刚写下的那句落位，反馈落在内容上 */
    var lastLine = $$('.day--today .line:not(.line--done)');
    if (lastLine.length) lastLine[lastLine.length - 1].classList.add('just-sent');

    /* 回执：到点提醒说清什么时候响；成了卡说清收到了。一行，可点开改 */
    if (newTodo && newTodo.time && newTodo.due) {
      var tid = newTodo.id;
      toast('到点提醒你 · ' + md(parseDue(newTodo.due, newTodo.created)) + ' ' + newTodo.time, '改时间', function () { openTodoSheet(tid); });
    } else if (newCard) {
      var cid = newCard.id;
      toast('收进经验卡 · 下次：' + clamp(newCard.next, 18), '看一眼', function () {
        var c = null;
        db.cards.forEach(function (x) { if (x.id === cid) c = x; });
        if (c) openCardSheet(c);
      });
    }
  }

  function isStreamBottom() { return nearBottom(140); }

  /* 一句话变成待办：原文怎么解析的，待办就怎么长 */
  function eventToTodo(id) {
    var te = null;
    db.events.forEach(function (x) { if (x.id === id) te = x; });
    if (!te) return;
    var pr = parseEntry(te.text);
    var todo = makeTodo({
      text: refsToNames(te.text) || te.text,
      personId: pr.commitment ? pr.commitment.personId : (pr.people[0] || ''),
      dir: pr.commitment ? pr.commitment.dir : (pr.people.length ? 'me' : ''),
      due: pr.commitment ? pr.commitment.due : pr.dueWord,
      time: pr.time, tags: pr.tags
    });
    db.todos.unshift(todo);
    buzz(8); saveDB(); render(); updateDeckDot();
    toast('变成待办了', '撤销', function () {
      var i = db.todos.indexOf(todo);
      if (i >= 0) db.todos.splice(i, 1);
      saveDB(); render(); updateDeckDot();
    });
  }


  var popTodoId = '';

  function deleteTodo(id) {
    var idx = -1, removed = null;
    for (var i = 0; i < db.todos.length; i++) {
      if (db.todos[i].id === id) { idx = i; removed = db.todos[i]; break; }
    }
    if (idx < 0) return;
    db.todos.splice(idx, 1);
    buzz(8);
    saveDB(); render();
    toast('已删除', '撤销', function () {
      db.todos.splice(Math.min(idx, db.todos.length), 0, removed);
      saveDB(); render();
    });
  }

  function toggleTodo(id) {
    var justDone = false;
    for (var i = 0; i < db.todos.length; i++) {
      if (db.todos[i].id === id) {
        db.todos[i].done = !db.todos[i].done;
        db.todos[i].doneAt = db.todos[i].done ? Date.now() : 0;
        justDone = !!db.todos[i].done;
        break;
      }
    }
    popTodoId = justDone ? id : '';
    if (justDone) buzz(10);
    saveDB(); render();
  }

  function dueDateValue(t) {
    if (!t || !t.due) return '';
    var st = dueState(t, Date.now());
    if (!st || !st.at) return '';
    var d = new Date(st.at);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function peopleOptionsHTML(selectedId) {
    var arr = db.people.slice().sort(function (a, b) { return (a.name || '').localeCompare(b.name || '', 'zh'); });
    return '<option value="">不关联人</option>' + arr.map(function (p) {
      return '<option value="' + p.id + '"' + (p.id === selectedId ? ' selected' : '') + '>' + esc(p.name) + '</option>';
    }).join('');
  }

  function openTodoSheet(id) {
    var t = null, idx = -1;
    for (var i = 0; i < db.todos.length; i++) {
      if (db.todos[i].id === id) { t = db.todos[i]; idx = i; break; }
    }
    if (!t) return;

    openSheet(
      '<div class="sheet__title">编辑待办</div>' +
      '<div class="field"><label>要做什么</label>' +
      '<textarea class="textarea" id="tdText" style="min-height:82px">' + esc(t.text) + '</textarea></div>' +
      '<div class="field"><label>哪天 · 可空</label>' +
      '<input class="input" id="tdDue" type="date" value="' + dueDateValue(t) + '"></div>' +
      '<div class="row" style="gap:8px;margin:-4px 0 12px">' +
      '<button class="btn btn--sm" type="button" id="tdTomorrow">明天</button>' +
      '<button class="btn btn--sm" type="button" id="tdWeekend">周末</button>' +
      '<button class="btn btn--sm btn--ghost" type="button" id="tdNoDue">不设日期</button>' +
      '</div>' +
      '<div class="field"><label>几点提醒 · 可空（空＝当天早上 9 点）</label>' +
      '<input class="input" id="tdTime" type="time" value="' + esc(t.time || '') + '">' +
      '<div class="row" style="gap:8px;margin:8px 0 0">' +
      '<button class="btn btn--sm" type="button" id="tdT18">18:00</button>' +
      '<button class="btn btn--sm" type="button" id="tdT12">12:00</button>' +
      '<button class="btn btn--sm btn--ghost" type="button" id="tdNoTime">不限时刻</button>' +
      '</div></div>' +
      '<div class="field"><label>关联人 · 可空</label>' +
      '<select class="input" id="tdPerson">' + peopleOptionsHTML(t.personId || '') + '</select></div>' +
      '<div class="field"><label>方向</label>' +
      '<select class="input" id="tdDir">' +
      '<option value="me"' + (t.dir !== 'them' ? ' selected' : '') + '>我答应 TA</option>' +
      '<option value="them"' + (t.dir === 'them' ? ' selected' : '') + '>TA 答应我</option>' +
      '</select></div>' +
      '<div class="sheet__actions">' +
      (t.dropped
        ? '<button class="btn" type="button" id="tdRestore">恢复这条</button>'
        : '<button class="btn btn--danger" type="button" id="tdDel">删除</button>') +
      '<button class="btn" type="button" id="tdCancel">取消</button>' +
      '<button class="btn btn--primary" type="button" id="tdSave">保存</button></div>',
      function (sh) {
        var personSel = $('#tdPerson', sh), dirSel = $('#tdDir', sh);
        function syncDir() {
          var hasPerson = !!personSel.value;
          dirSel.disabled = !hasPerson;
          if (!hasPerson) dirSel.value = 'me';
        }
        personSel.onchange = syncDir;
        syncDir();

        $('#tdTomorrow', sh).onclick = function () { $('#tdDue', sh).value = dateKeyOffset(1); };
        $('#tdWeekend', sh).onclick = function () { $('#tdDue', sh).value = dayKey(nextWeekendTs()); };
        $('#tdNoDue', sh).onclick = function () { $('#tdDue', sh).value = ''; };
        $('#tdT18', sh).onclick = function () { $('#tdTime', sh).value = '18:00'; };
        $('#tdT12', sh).onclick = function () { $('#tdTime', sh).value = '12:00'; };
        $('#tdNoTime', sh).onclick = function () { $('#tdTime', sh).value = ''; };
        $('#tdCancel', sh).onclick = closeSheet;

        var delBtn = $('#tdDel', sh);
        if (delBtn) delBtn.onclick = function () {
          closeSheet();
          deleteTodo(t.id);
        };
        var restoreBtn = $('#tdRestore', sh);
        if (restoreBtn) restoreBtn.onclick = function () {
          t.dropped = 0;
          dueCache = Object.create(null);
          dueCacheN = 0;
          saveDB(); closeSheet(); render(); toast('已恢复');
        };

        $('#tdSave', sh).onclick = function () {
          var v = $('#tdText', sh).value.trim();
          if (!v) { toast('写一句要做什么'); return; }
          var due = $('#tdDue', sh).value;
          if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) { toast('日期格式不对'); return; }
          if (due && !parseDue(due, Date.now())) { toast('这个日期不成立'); return; }
          var pid = personSel.value;
          var tm = $('#tdTime', sh).value;
          t.text = v;
          t.due = due;
          t.time = /^\d{2}:\d{2}$/.test(tm) ? tm : '';
          if (t.time) t.alerted = 0;
          t.personId = pid;
          t.dir = pid ? (dirSel.value || 'me') : '';
          dueCache = Object.create(null);
          dueCacheN = 0;
          saveDB(); closeSheet(); render(); toast('已保存');
        };
      });
  }

  function pushTodo(id) {
    var t = null;
    for (var i = 0; i < db.todos.length; i++) if (db.todos[i].id === id) { t = db.todos[i]; break; }
    if (!t || t.done || t.dropped) return;
    var old = t.due, oldPushes = t.pushes || 0;
    t.due = dateKeyOffset(1);
    t.pushes = oldPushes + 1;
    dueCache = Object.create(null);
    dueCacheN = 0;
    saveDB(); render();
    if (t.pushes >= 3) {
      /* 推了三次，就不是日期的问题，是不想做。给一个诚实的出口，别让人无限推下去 */
      toast('推了 ' + t.pushes + ' 次了', '放掉', function () { dropTodo(t.id); }, '换日期', function () { openTodoSheet(t.id); });
    } else {
      toast('已推到明天', '撤销', function () {
        t.due = old;
        t.pushes = oldPushes;
        dueCache = Object.create(null);
        dueCacheN = 0;
        saveDB(); render();
      });
    }
  }

  /* 放掉 ≠ 删除：决定不做了，也是一种决定。退出活跃列表，但留在搜索和周报里 */
  function dropTodo(id) {
    var t = null;
    for (var i = 0; i < db.todos.length; i++) if (db.todos[i].id === id) { t = db.todos[i]; break; }
    if (!t || t.dropped) return;
    t.dropped = Date.now();
    dueCache = Object.create(null);
    dueCacheN = 0;
    saveDB(); render();
    toast('放掉了 · 不做也是一种决定', '撤销', function () {
      t.dropped = 0;
      saveDB(); render();
    });
  }

  function recordCardUse(id, followed, text) {
    db.cards.forEach(function (c) {
      if (c.id !== id) return;
      c.uses = (c.uses || 0) + 1;
      var note = clamp(stripRefs(text || ''), 50);
      if (followed) {
        c.follows = (c.follows || 0) + 1;
        if (note) {
          c.wins = c.wins || [];
          c.wins.unshift({ ts: Date.now(), text: note });
          c.wins = c.wins.slice(0, 5);
        }
      } else {
        // 没做到的那一次，把当时写的话留下来——以后才知道自己是怎么又栽进去的
        c.fails = c.fails || [];
        c.fails.unshift({ ts: Date.now(), text: note });
        c.fails = c.fails.slice(0, 5);
      }
      c.lastUsed = Date.now();
    });
    saveDB();
  }

  var popCardId = '';

  function useCard(id) {
    recordCardUse(id, true);
    popCardId = id;
    render();
    var c = null;
    db.cards.forEach(function (x) { if (x.id === id) c = x; });
    toast(c && c.uses ? '做到了 · 第 ' + c.uses + ' 次' : '做到了');
  }

  function deleteEvent(id) {
    var idx = -1;
    for (var i = 0; i < db.events.length; i++) {
      if (db.events[i].id === id) { idx = i; break; }
    }
    if (idx < 0) return;
    var removed = db.events[idx];
    db.events.splice(idx, 1);
    saveDB();
    render();
    toast('已删除', '撤销', function () {
      for (var j = 0; j < db.events.length; j++) if (db.events[j].id === removed.id) return;
      db.events.splice(Math.min(idx, db.events.length), 0, removed);
      saveDB();
      render();
    });
  }

  /* ================= 弹层 ================= */
  var sheetToken = 0;

  function closeSheet() {
    var bd = $('#sheetBackdrop');
    document.body.style.overflow = '';
    if (!bd) return;
    bd.classList.remove('open');
    var my = ++sheetToken;
    setTimeout(function () { if (my === sheetToken) $('#sheetRoot').innerHTML = ''; }, 220);
  }

  function openSheet(html, onMount, cls) {
    sheetToken++;
    var root = $('#sheetRoot');
    /* 弹层一开，键盘收起：牌面和脊是看和滑的，不是打字的 */
    var ae = document.activeElement;
    if (ae && ae !== document.body && ae.blur) ae.blur();
    root.innerHTML = '<div class="sheet-backdrop" id="sheetBackdrop"><div class="sheet' + (cls ? ' ' + cls : '') + '" role="dialog" aria-modal="true">' +
      '<div class="sheet__grab"></div>' + html + '</div></div>';
    var bd = $('#sheetBackdrop');
    void bd.offsetHeight;
    bd.classList.add('open');
    document.body.style.overflow = 'hidden';
    bd.addEventListener('mousedown', function (e) { if (e.target === bd) closeSheet(); });
    bd.addEventListener('touchstart', function (e) { if (e.target === bd) closeSheet(); }, { passive: true });
    if (onMount) onMount($('.sheet', bd));
  }

  /* --- 条目操作 --- */
  function entrySheet(id) {
    var e = null;
    db.events.forEach(function (x) { if (x.id === id) e = x; });
    if (!e) return;
    var names = (e.people || []).map(personName).filter(Boolean);
    openSheet(
      '<div class="sheet__title">这一句</div>' +
      '<div class="muted" style="margin-bottom:14px;white-space:pre-wrap">' + esc(e.text) + '</div>' +
      '<div class="menu-list">' +
      '<button type="button" id="sToTodo">变成待办 <small>定日子，到点提醒</small></button>' +
      '<button type="button" id="sLink">连到人' + (names.length ? ' <small>已连 ' + esc(names.join('、')) + '</small>' : ' <small>这句话是关于谁的</small>') + '</button>' +
      '<button type="button" id="sToCard">' + (e.cardId ? '看看那张卡' : (e.type === 'idea' ? '想法写成经验卡' : '写成经验卡')) + ' <small>下次怎么做</small></button>' +
      '<button type="button" id="sEdit">编辑文字</button>' +
      '<button type="button" id="sDel" class="danger">删除</button>' +
      '</div>',
      function (sh) {
        $('#sToTodo', sh).onclick = function () { closeSheet(); eventToTodo(e.id); };
        $('#sLink', sh).onclick = function () { openLinkSheet(e.id); };
        $('#sToCard', sh).onclick = function () {
          closeSheet();
          if (e.cardId) {
            var c = null;
            db.cards.forEach(function (x) { if (x.id === e.cardId) c = x; });
            if (c) openCardSheet(c);
            return;
          }
          openCardSheet(null, { scene: clamp(stripRefs(e.text), 48), did: e.text, fromEvent: e.id });
        };
        $('#sEdit', sh).onclick = function () {
          closeSheet();
          openSheet(
            '<div class="sheet__title">编辑</div>' +
            '<div class="field"><textarea class="textarea" id="edText" style="min-height:110px">' + esc(e.text) + '</textarea></div>' +
            '<div class="sheet__actions"><button class="btn" type="button" id="edCancel">取消</button>' +
            '<button class="btn btn--primary" type="button" id="edSave">保存</button></div>',
            function (s2) {
              $('#edCancel', s2).onclick = closeSheet;
              $('#edSave', s2).onclick = function () {
                var v = $('#edText', s2).value.trim();
                if (!v) return;
                db.events.forEach(function (x) { if (x.id === e.id) { x.text = v; var r2 = parseEntry(v); x.tags = r2.tags; x.people = r2.people; } });
                saveDB(); closeSheet(); render(); toast('已保存');
              };
            });
        };
        $('#sDel', sh).onclick = function () { closeSheet(); deleteEvent(e.id); };
      });
  }

  /* 连到人：一句话关于谁，连上就有折痕。点一下连上，再点一下解开 */
  function openLinkSheet(id) {
    var e = null;
    db.events.forEach(function (x) { if (x.id === id) e = x; });
    if (!e) return;
    var rows = db.people.slice().sort(function (a, b) { return (b.lastTouch || 0) - (a.lastTouch || 0); }).map(function (p) {
      var on = (e.people || []).indexOf(p.id) >= 0;
      return '<button type="button" data-pid="' + esc(p.id) + '">' + esc(p.name) + '<small>' + (on ? '已连 · 点一下解开' : '') + '</small></button>';
    }).join('');
    openSheet('<div class="sheet__title">这句话，关于谁</div>' +
      '<div class="menu-list">' + rows + '<button type="button" data-pid="__new__">新建一个人</button></div>', function (sh) {
        $$('[data-pid]', sh).forEach(function (b) {
          b.onclick = function () {
            var v = b.getAttribute('data-pid');
            if (v === '__new__') { openPersonSheet(); return; }
            e.people = (e.people || []).slice();
            var i = e.people.indexOf(v);
            if (i >= 0) { e.people.splice(i, 1); toast('解开了'); }
            else { e.people.push(v); touchPeople([v], Date.now()); toast('连上了 · ' + personName(v)); }
            saveDB(); closeSheet(); render();
          };
        });
      });
  }

  /* --- 经验卡编辑 --- */
  function openCardSheet(card, preset) {
    var isNew = !card;
    var c = card || { scene: '', did: '', result: '', next: '', tags: [] };
    var pre = preset || {};
    var scene = pre.scene != null ? pre.scene : c.scene;
    var did = pre.did != null ? pre.did : c.did;

    openSheet(
      '<div class="sheet__title">' + (isNew ? '新建经验卡' : '编辑经验卡') + '</div>' +
      '<div class="field"><label>场景 · 什么情况下</label>' +
      '<textarea class="textarea" id="cScene" style="min-height:60px" placeholder="例：同事临下班让我接个活">' + esc(scene) + '</textarea></div>' +
      '<div class="field"><label>我当时怎么做的</label>' +
      '<textarea class="textarea" id="cDid" style="min-height:60px">' + esc(did) + '</textarea></div>' +
      '<div class="field"><label>结果</label>' +
      '<textarea class="textarea" id="cResult" style="min-height:60px">' + esc(c.result || '') + '</textarea></div>' +
      '<div class="field"><label>下次怎么做 · 一句话，可执行</label>' +
      '<textarea class="textarea" id="cNext" style="min-height:76px;border-color:var(--accent)" placeholder="例：先问截止时间，再说我手上有什么，让对方选">' + esc(c.next || '') + '</textarea></div>' +
      '<div class="field"><label>标签（逗号分隔，可空）</label>' +
      '<input class="input" id="cTags" value="' + esc((c.tags || []).join(',')) + '" placeholder="工作, 沟通"></div>' +
      '<div class="sheet__actions">' +
      (isNew ? '' : '<button class="btn btn--danger" type="button" id="cDel">删除</button>') +
      '<button class="btn" type="button" id="cCancel">取消</button>' +
      '<button class="btn btn--primary" type="button" id="cSave">保存</button></div>',
      function (sh) {
        $('#cScene', sh).focus();
        $('#cCancel', sh).onclick = closeSheet;
        if (!isNew) {
          $('#cDel', sh).onclick = function () {
            db.cards = db.cards.filter(function (x) { return x.id !== c.id; });
            delete gramCache[c.id];
            saveDB(); closeSheet(); render(); toast('已删除');
          };
        }
        $('#cSave', sh).onclick = function () {
          var scene2 = $('#cScene', sh).value.trim();
          var next2 = $('#cNext', sh).value.trim();
          if (!scene2) { toast('场景要写一句'); return; }
          if (!next2) { toast('「下次怎么做」是这张卡的核心'); return; }
          var tags = $('#cTags', sh).value.split(/[,，\s]+/).filter(Boolean);
          if (isNew) {
            var nc = {
              id: uid(), scene: scene2, did: $('#cDid', sh).value.trim(), result: $('#cResult', sh).value.trim(),
              next: next2, tags: tags, people: [], created: Date.now(), uses: 0, lastUsed: 0
            };
            db.cards.unshift(nc);
            if (pre.fromEvent) {
              for (var k = 0; k < db.events.length; k++) {
                if (db.events[k].id === pre.fromEvent) {
                  db.events[k].cardId = nc.id;
                  nc.people = (db.events[k].people || []).slice();
                  break;
                }
              }
            }
          } else {
            c.scene = scene2; c.did = $('#cDid', sh).value.trim(); c.result = $('#cResult', sh).value.trim();
            c.next = next2; c.tags = tags;
          }
          saveDB(); closeSheet(); render(); toast(isNew ? '卡片已建好' : '已保存');
        };
      });
  }

  /* --- 人物 --- */
  function openPersonSheet() {
    openSheet(
      '<div class="sheet__title">新建一个人</div>' +
      '<div class="field"><label>名字</label><input class="input" id="pName" placeholder="怎么称呼"></div>' +
      '<div class="field"><label>关于 TA（可后补）</label><textarea class="textarea" id="pFacts" placeholder="怎么认识的、在意什么、近况"></textarea></div>' +
      '<div class="sheet__actions"><button class="btn" type="button" id="pCancel">取消</button>' +
      '<button class="btn btn--primary" type="button" id="pSave">保存</button></div>',
      function (sh) {
        $('#pName', sh).focus();
        $('#pCancel', sh).onclick = closeSheet;
        $('#pSave', sh).onclick = function () {
          var n = $('#pName', sh).value.trim();
          if (!n) { toast('写个名字'); return; }
          if (findPersonByName(n)) { toast('已经有这个人了'); return; }
          var r = ensurePerson(n);
          r.person.facts = $('#pFacts', sh).value.trim();
          saveDB(); closeSheet(); go('#/person/' + r.person.id);
        };
      });
  }

  function openCommitSheet(pid, dir) {
    openSheet(
      '<div class="sheet__title">' + (dir === 'them' ? 'TA 答应我的事' : '我答应 TA 的事') + '</div>' +
      '<div class="field"><label>什么事</label><input class="input" id="cmText" placeholder="例：把他的简历转发给我"></div>' +
      '<div class="field"><label>哪天 · 必填</label><input class="input" id="cmDue" type="date" value=""></div>' +
      '<div class="row" style="gap:8px;margin:-4px 0 12px">' +
      '<button class="btn btn--sm" type="button" id="cmToday">今天</button>' +
      '<button class="btn btn--sm" type="button" id="cmTomorrow">明天</button>' +
      '<button class="btn btn--sm" type="button" id="cmWeekend">周末</button>' +
      '</div>' +
      '<div class="sheet__actions"><button class="btn" type="button" id="cmCancel">取消</button>' +
      '<button class="btn btn--primary" type="button" id="cmSave">加上</button></div>',
      function (sh) {
        $('#cmText', sh).focus();
        $('#cmCancel', sh).onclick = closeSheet;
        $('#cmToday', sh).onclick = function () { $('#cmDue', sh).value = dateKeyOffset(0); };
        $('#cmTomorrow', sh).onclick = function () { $('#cmDue', sh).value = dateKeyOffset(1); };
        $('#cmWeekend', sh).onclick = function () { $('#cmDue', sh).value = dayKey(nextWeekendTs()); };
        $('#cmSave', sh).onclick = function () {
          var v = $('#cmText', sh).value.trim();
          if (!v) { toast('写一句答应的事'); $('#cmText', sh).focus(); return; }
          var due = $('#cmDue', sh).value;
          if (!due) { toast('承诺要有日期'); $('#cmDue', sh).focus(); return; }
          if (!/^\d{4}-\d{2}-\d{2}$/.test(due) || !parseDue(due, Date.now())) { toast('这个日期不成立'); return; }
          db.todos.unshift({
            id: uid(), created: Date.now(), text: v, done: false,
            personId: pid, dir: dir, due: due
          });
          dueCache = Object.create(null);
          dueCacheN = 0;
          saveDB(); closeSheet(); render();
          var lesson = personLesson(pid, v);
          if (lesson) {
            toast('已记下 · TA 教过你：' + clamp(lesson.next, 16), '看一眼', function () { go('#/person/' + pid); });
          } else {
            toast('已记下');
          }
        };
      });
  }

  function openLogForPerson(pid) {
    var p = getPerson(pid);
    if (!p) return;
    openSheet(
      '<div class="sheet__title">记一笔 · ' + esc(p.name) + '</div>' +
      '<div class="field"><textarea class="textarea" id="lgText" style="min-height:100px" placeholder="今天和他聊了什么、他提到什么事…"></textarea></div>' +
      '<div class="sheet__actions"><button class="btn" type="button" id="lgCancel">取消</button>' +
      '<button class="btn btn--primary" type="button" id="lgSave">保存</button></div>',
      function (sh) {
        $('#lgText', sh).focus();
        $('#lgCancel', sh).onclick = closeSheet;
        $('#lgSave', sh).onclick = function () {
          var v = $('#lgText', sh).value.trim();
          if (!v) return;
          db.events.unshift({ id: uid(), ts: Date.now(), type: 'flow', text: v, tags: [], people: [pid] });
          touchPeople([pid], Date.now());
          saveDB(); closeSheet(); render(); toast('已记录');
        };
      });
  }

  /* --- 菜单 --- */
  /* ================= 回看：一天一副牌 =================
   * 写的地方只写；动手在这里。牌面一天定一次（最多 7 张），处理掉的不补位。
   * 装的是：到日子的事、没兑现的承诺、该翻的卡、久没写到的人、周日那张「给下周留一句」。 */
  var DECK_CAP = 7;

  function todoDue(t, now) {
    if (t.done || t.dropped || !t.due) return false;
    var st = dueState(t, now);
    if (!st || st.days < 0) return false;
    /* 写了时刻的，到点才算压着：18:00 的事不占一上午 */
    var ta = timedAt(t, now);
    if (ta && ta > now) return false;
    return true;
  }

  function buildDeck(now) {
    var out = [], used = {};
    db.todos.forEach(function (t) { if (todoDue(t, now)) { out.push({ k: 'due', id: t.id }); used[t.id] = 1; } });
    /* 承诺：挂了 3 天以上还没兑现的，最多 3 笔 */
    db.todos.filter(function (t) {
      return !used[t.id] && !t.done && !t.dropped && t.personId && now - (t.created || 0) >= 3 * DAYMS;
    }).sort(function (a, b) { return (a.created || 0) - (b.created || 0); }).slice(0, 3)
      .forEach(function (t) { out.push({ k: 'commit', id: t.id }); });
    /* 卡：两周没拿出来用过的，最多 2 张，最久没碰的先 */
    db.cards.filter(function (c) {
      return c.created && (c.lastUsed ? now - c.lastUsed > 14 * DAYMS : now - c.created > 7 * DAYMS);
    }).sort(function (a, b) { return (a.lastUsed || a.created) - (b.lastUsed || b.created); }).slice(0, 2)
      .forEach(function (c) { out.push({ k: 'card', id: c.id }); });
    /* 人：8 天没写到，最多 2 个 */
    db.people.filter(function (p) { return p.lastTouch && now - p.lastTouch >= 8 * DAYMS; })
      .sort(function (a, b) { return (a.lastTouch || 0) - (b.lastTouch || 0); }).slice(0, 2)
      .forEach(function (p) { out.push({ k: 'person', id: p.id }); });
    if (new Date(now).getDay() === 0) out.push({ k: 'week', id: 'w' + dayKey(weekStartOf(now)) });
    return out;
  }

  /* 牌面定稿：第一次算出来是哪几张就是哪几张。只有「今天刚写下的」「今天刚到点的」算新的，接在后面 */
  function deckState() {
    var s = deckSeen(), now = Date.now(), todayIdx = Math.floor(now / DAYMS);
    var built = buildDeck(now);
    var touched = {}, live = {};
    s.done.concat(s.skip).forEach(function (k) { touched[k] = 1; });
    if (s.snooze) Object.keys(s.snooze).forEach(function (k) {
      if (s.snooze[k] > todayIdx) touched[k] = 1; else delete s.snooze[k];
    });
    built.forEach(function (x) { live[x.id] = 1; });
    if (!s.items) {
      s.items = built.filter(function (x) { return !touched[x.k + ':' + x.id]; }).slice(0, DECK_CAP).map(function (x) { return x.k + ':' + x.id; });
    } else {
      var known = {};
      s.items.concat(s.done, s.skip).forEach(function (k) { known[k] = 1; });
      built.forEach(function (x) {
        var k = x.k + ':' + x.id;
        if (known[k] || touched[k] || s.items.length >= DECK_CAP + 4 || x.k !== 'due') return;
        var t = findTodo(x.id);
        if (!t) return;
        var ta = t.time ? timedAt(t, now) : 0;
        var fresh = dayKey(t.created || 0) === dayKey(now) || (ta && dayKey(ta) === dayKey(now));
        if (fresh) { s.items.push(k); known[k] = 1; }
      });
    }
    var items = s.items.filter(function (k) {
      var i = k.indexOf(':'), id = k.slice(i + 1);
      return !touched[k] && live[id];
    }).map(function (k) { var i = k.indexOf(':'); return { k: k.slice(0, i), id: k.slice(i + 1), key: k }; });
    return { s: s, items: items, total: s.items.length };
  }

  function updateDeckDot() {
    var d = $('#deckDot'), shell = $('#composerShell');
    if (!d) return;
    var n = 0;
    try { n = deckState().items.length; } catch (e) { }
    d.hidden = !n;
    d.textContent = n;
    d.setAttribute('aria-label', n ? '往回看 · ' + n + ' 件' : '往回看');
    if (shell) shell.classList.toggle('has-deck', n > 0);
    if (n && !dotHello) {
      dotHello = true;
      d.classList.add('is-hello');
      setTimeout(function () { d.classList.remove('is-hello'); }, 900);
    }
  }

  function deckCard(x) {
    var now = Date.now();
    var c = { key: x.key, kind: '', title: '', body: '', long: false, input: '', primary: null, left: null, acts: [] };
    var t;
    if (x.k === 'due' || x.k === 'commit') {
      t = findTodo(x.id);
      var st = t && !t.done && t.due ? dueState(t, now) : null;
      var who = t.personId ? (t.dir === 'them' ? esc(personName(t.personId)) + ' 答应你' : '我答应 ' + esc(personName(t.personId))) : '';
      if (x.k === 'due') c.kind = st && st.overdue ? '过了 ' + st.days + ' 天' : (t.time ? t.time + ' 到点' : '到日子了');
      else c.kind = (t.dir === 'them' ? 'TA 答应你的' : '你答应过的') + ' · ' + Math.floor((now - (t.created || 0)) / DAYMS) + ' 天';
      c.title = esc(t.text);
      c.body = [who, x.k === 'due' && t.personId ? '记于 ' + esc(md(t.created || 0)) : ''].filter(Boolean).join(' · ');
      c.primary = { label: '做完了', act: 'deck-done' };
      if (t.due) {
        c.left = { label: '推一天', act: 'deck-push', res: 'push' };
        c.acts = [c.left, { label: '放掉', act: 'deck-drop', res: 'drop' }];
      } else {
        c.left = { label: '放掉', act: 'deck-drop', res: 'drop' };
        c.acts = [c.left, { label: '换日期', act: 'deck-edit', res: 'skip' }];
      }
    } else if (x.k === 'card') {
      db.cards.forEach(function (k) { if (k.id === x.id) t = k; });
      var idle = Math.floor((now - (t.lastUsed || t.created)) / DAYMS);
      c.kind = '有张卡 ' + idle + ' 天没翻';
      c.title = '遇到「' + esc(clamp(t.scene, 30)) + '」';
      c.body = '下次：' + esc(t.next);
      c.long = t.next.length > 44;
      c.primary = { label: '用上了', act: 'deck-card-used' };
      c.left = { label: '还没遇到', act: 'deck-skip', res: 'skip' };
      c.acts = [c.left, { label: '看看', act: 'deck-card-open', res: 'skip' }];
    } else if (x.k === 'person') {
      var p = getPerson(x.id);
      var days = Math.floor((now - p.lastTouch) / DAYMS);
      var open = db.todos.filter(function (k) { return !k.done && !k.dropped && k.personId === p.id; });
      c.kind = days + ' 天没写到';
      c.title = esc(p.name);
      c.body = open.length
        ? (open[0].dir === 'them' ? 'TA 答应过你：' : '你答应过 TA：') + esc(clamp(open[0].text, 50))
        : (p.hook || p.facts ? esc(clamp(p.hook || p.facts, 60)) : '写一句提到 TA 就行。');
      c.primary = { label: '写一句', act: 'deck-person-write' };
      c.left = { label: '先不想', act: 'deck-skip', res: 'skip' };
      c.acts = [c.left, { label: '看看 TA', act: 'deck-person-open', res: 'skip' }];
    } else if (x.k === 'week') {
      var ws = weekStartOf(now);
      var n = db.events.filter(function (e) { return e.ts >= ws; }).length;
      var cn = db.cards.filter(function (k) { return k.created >= ws; }).length;
      var r = getReview(x.id);
      c.kind = '这一周 · ' + md(ws) + ' – ' + md(ws + 6 * DAYMS);
      c.title = '写了 ' + n + ' 句' + (cn ? '，攒了 ' + cn + ' 张卡' : '');
      c.input = '<textarea class="deck__in" id="deckNext" rows="2" placeholder="给下周留一句：想改的一件事">' + esc(r && r.next ? r.next : '') + '</textarea>';
      c.primary = { label: '存下来', act: 'deck-week-save' };
      c.left = { label: '先不', act: 'deck-skip', res: 'skip' };
      c.acts = [c.left];
    }
    return c;
  }

  function deckHTML(st) {
    var s = st.s;
    var doneN = st.total - st.items.length;
    if (!st.items.length) {
      if (!st.total) {
        return '<div class="settle" role="status"><b>今天没有要回的</b><span></span>' +
          '<button class="go" type="button" data-act="deck-close-write">记一句</button></div>';
      }
      var c = { done: 0, push: 0, drop: 0, skip: 0 };
      s.items.forEach(function (k) { var r = s.res[k] || 'skip'; c[r] = (c[r] || 0) + 1; });
      var parts = [];
      if (c.done) parts.push('做完 ' + c.done);
      if (c.push) parts.push('推迟 ' + c.push);
      if (c.drop) parts.push('放掉 ' + c.drop);
      if (c.skip) parts.push('跳过 ' + c.skip);
      return '<div class="settle" role="status"><b>今天回过 ' + st.total + ' 件</b><span>' + esc(parts.join(' · ')) + '</span>' +
        '<button class="go" type="button" data-act="deck-close">好了</button></div>';
    }
    var c = deckCard(st.items[0]);
    var pct = st.total ? Math.max(4, Math.round(doneN / st.total * 100)) : 0;
    return '<div class="deck__head"><span>往回看</span><b>' + (doneN + 1) + ' / ' + st.total + '</b>' +
        '<button type="button" class="deck__x" data-act="deck-close" aria-label="先不看了">×</button></div>' +
      '<div class="deck__bar"><i style="width:' + pct + '%"></i></div>' +
      '<div class="deck__stage"><div class="deck__stack"><i class="ghost g2"></i><i class="ghost g1"></i>' +
        '<article class="deck__card" data-kind="' + esc(st.items[0].k) + '" data-key="' + esc(c.key) + '"' +
          ' data-act-primary="' + c.primary.act + '" data-act-left="' + c.left.act + '">' +
          '<div class="deck__kind"><i></i>' + esc(c.kind) + '</div>' +
          '<h3 class="deck__title">' + c.title + '</h3>' +
          (c.body ? '<div class="deck__body">' + c.body + '</div>' : '') +
          (c.long ? '<button class="deck__more" type="button" data-act="deck-expand">展开</button>' : '') +
          (c.input ? c.input : '') +
          '<button class="go" type="button" data-act="' + c.primary.act + '" data-key="' + esc(c.key) + '">' + esc(c.primary.label) + '</button>' +
          '<div class="deck__acts">' + c.acts.map(function (a) {
            return '<button type="button" data-act="' + a.act + '" data-key="' + esc(c.key) + '">' + esc(a.label) + '</button>';
          }).join('') + '</div>' +
        '</article></div></div>' +
      (doneN === 0 && st.total > 1
        ? '<p class="deck__coach">右滑＝' + esc(c.primary.label) + '　左滑＝' + esc(c.left.label) + '　上滑＝展开</p>'
        : '') +
      '<p class="sr" role="status" aria-live="polite">还剩 ' + st.items.length + ' 件</p>';
  }

  function renderDeck() {
    var box = $('#deckBox');
    if (!box) return;
    box.innerHTML = deckHTML(deckState());
  }

  function openDeck() {
    if ($('#deckBox')) return;
    openSheet('<div id="deckBox"></div>', function (sh) { bindDeck(sh); renderDeck(); }, 'sheet--deck');
    deckState();
    saveDB();          // 牌面定稿：今天这副写下来，重开不重算
    buzz(6);
  }

  /* 一个动作一条路：按钮和手势都走这里。做完向右飞，推掉/跳过向左飞，飞完再落数据 */
  function deckRun(act, key, dir) {
    var st = deckState(), x = st.items[0];
    if (!x || x.key !== key) return;
    var c = deckCard(x), s = deckSeen();
    var res = 'skip';
    if (act === c.primary.act) res = 'done';
    c.acts.concat([c.left]).forEach(function (a) { if (a && a.act === act && a.res) res = a.res; });
    var card = $('.deck__card');
    if (card) card.classList.add(dir === 'l' ? 'is-out-l' : 'is-out-r');
    buzz(8);
    setTimeout(function () {
      var id = x.id;
      s.res[key] = res;
      if (res === 'skip') {
        s.skip.push(key);
        s.snooze = s.snooze || {};
        s.snooze[key] = Math.floor(Date.now() / DAYMS) + 3;   // 跳过的歇三天再回来，不天天问
      } else s.done.push(key);
      switch (act) {
        case 'deck-done': toggleTodo(id); break;
        case 'deck-push': pushTodo(id); break;
        case 'deck-drop': dropTodo(id); break;
        case 'deck-card-used': recordCardUse(id, true, ''); break;
        case 'deck-week-save': {
          var el = $('#deckNext');
          var v = el ? el.value.trim() : '';
          setWeekNext(id, v);
          toast(v ? '留好了' : '没留，也行');
          break;
        }
        default: break;
      }
      saveDB(); render(); renderDeck(); updateDeckDot();
      /* 离开牌面的三个动作 */
      if (act === 'deck-card-open') {
        var cc = null;
        db.cards.forEach(function (k) { if (k.id === id) cc = k; });
        if (cc) openCardSheet(cc);
      } else if (act === 'deck-person-open') {
        closeSheet();
        go('#/person/' + id);
      } else if (act === 'deck-person-write' || act === 'deck-edit') {
        var who = getPerson(id), td = findTodo(id);
        closeSheet();
        setTimeout(function () {
          if (act === 'deck-person-write') setComposerText('@' + (who ? who.name : '') + ' ');
          else if (td) openTodoSheet(id);
        }, 220);
      }
    }, still() ? 0 : 200);
  }

  /* 手势是捷径：右滑＝主动作，左滑＝左上角写的那个，上滑＝展开。每张牌上都有等价的按钮 */
  function bindDeck(sh) {
    var st = null, swallowed = false;
    /* 从按钮上起手也算：轻点是按钮，划出去才是手势。划过之后补的那次 click 要吞掉 */
    sh.addEventListener('click', function (e) {
      if (!swallowed) return;
      swallowed = false;
      e.stopPropagation(); e.preventDefault();
    }, true);
    sh.addEventListener('pointerdown', function (e) {
      var card = e.target.closest ? e.target.closest('.deck__card') : null;
      if (!card) return;
      if (e.target.closest && e.target.closest('textarea')) return;   // 输入框要能选字
      st = { card: card, x: e.clientX, y: e.clientY, t: Date.now(), dx: 0, dy: 0, axis: '' };
    });
    sh.addEventListener('pointermove', function (e) {
      var s = st;
      if (!s) return;
      var dx = e.clientX - s.x, dy = e.clientY - s.y;
      if (!s.axis) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        s.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
        if (s.axis === 'x') s.card.classList.add('dragging');
      }
      s.dx = dx; s.dy = dy;
      if (s.axis === 'x') {
        s.card.style.transform = 'translateX(' + dx + 'px) rotate(' + (dx * 0.04) + 'deg)';
        if (e.cancelable) e.preventDefault();
      }
    });
    function end() {
      var s = st;
      st = null;
      if (!s) return;
      if (s.axis === 'y') {
        if (s.dy < -50) { s.card.classList.toggle('is-open'); buzz(6); }
        return;
      }
      if (s.axis !== 'x') return;
      var w = s.card.offsetWidth || 300, v = Math.abs(s.dx) / Math.max(1, Date.now() - s.t);
      s.card.classList.remove('dragging');
      var fire = Math.abs(s.dx) > Math.max(96, w * 0.4) || (Math.abs(s.dx) > 36 && v > 0.3);
      if (fire) {
        swallowed = true;
        setTimeout(function () { swallowed = false; }, 500);
        deckRun(s.dx > 0 ? s.card.getAttribute('data-act-primary') : s.card.getAttribute('data-act-left'), s.card.getAttribute('data-key'), s.dx > 0 ? 'r' : 'l');
      } else {
        s.card.classList.add('settling');
        sh.classList.add('settling');
        s.card.style.transform = '';
        setTimeout(function () { s.card.classList.remove('settling'); sh.classList.remove('settling'); }, 240);
      }
    }
    sh.addEventListener('pointerup', end);
    sh.addEventListener('pointercancel', end);
  }

  function deletePerson(id) {
    var idx = -1, removed = null, touched = [];
    for (var i = 0; i < db.people.length; i++) if (db.people[i].id === id) { idx = i; removed = db.people[i]; break; }
    if (!removed) return;
    db.people.splice(idx, 1);
    db.todos.forEach(function (x) { if (x.personId === id) { touched.push([x, x.dir]); x.personId = ''; x.dir = ''; } });
    invalidatePeople();
    saveDB(); render();
    if (parseRoute().name === 'person' && parseRoute().arg === id) go('#/people');
    toast('删掉了 ' + (removed.name || '这个人'), '撤销', function () {
      db.people.splice(Math.min(idx, db.people.length), 0, removed);
      touched.forEach(function (p) { p[0].personId = id; p[0].dir = p[1]; });
      invalidatePeople(); saveDB(); render();
    });
  }

  /* ================= 线路（4.9：版本 / 开发事件 / 我的记录 一条线） ================= */
  var ROUTE_DATA = {
 "versions": [
  {
   "v": "1.9",
   "date": "2026-11-30",
   "title": "补上到期拦截 + 修打字卡点，顺手提速",
   "note": "这一版没有加新页面，只把「记了之后怎么真的拦住你」补上，同时把打字时那几个卡点修掉。",
   "kw": "到期"
  },
  {
   "v": "2.0",
   "date": "2026-11-30",
   "title": "只改外观和手感，逻辑没动",
   "note": "这一版只改外观和手感，逻辑没动（app.js 只多了一处「未来日期也显示到期 chip」）。",
   "kw": "外观"
  },
  {
   "v": "2.1",
   "date": "2026-11-30",
   "title": "待办能改能推、承诺带日期、到期本地通知",
   "note": "这一版不加页面，只补「记得住、但拦不住你」的断点：待办能改、能推、承诺必须带日期、三种模式都认人/日期、到期有本地通知。",
   "kw": "拦截"
  },
  {
   "v": "2.2",
   "date": "2026-11-30",
   "title": "字号阶梯收紧 + 云端恢复迁移修顺",
   "note": "这一版只做两件事：把字号阶梯收紧，把云端恢复后的迁移路径修顺。",
   "kw": "收紧"
  },
  {
   "v": "3.0",
   "date": "2026-12-01",
   "title": "全量重构：信息架构、内容模块、视觉系统",
   "note": "全量重构：信息架构、内容模块、视觉系统一起重做。核心判断是——这个产品的毛病不在 CSS，在结构；但结构理顺之后，原来那套「米黄大圆角 + 楷体正文」的表现力已经撑不住这个层级，所以要一起换掉。",
   "kw": "重构"
  },
  {
   "v": "3.1",
   "date": "2026-12-01",
   "title": "手感与材质：磨砂只给浮层，卡片实白",
   "note": "上一版把结构和视觉立起来了，这一版只做手感和材质。判断依据：磨砂不是装饰，是「谁浮在谁上面」的信号，所以只用在该浮起来的层，内容卡片一律实白——这产品的隐喻是纸稿，卡片做成毛玻璃等于给稿子套塑料膜，既难读也假。",
   "kw": "材质"
  },
  {
   "v": "3.2",
   "date": "2026-12-01",
   "title": "手机删待办不走弹层 + 原地刷新不回顶",
   "note": "这一版动两件事：手机上删待办不再走弹层，以及原地刷新不再把视口顶回去。",
   "kw": "顺手"
  },
  {
   "v": "3.3",
   "date": "2026-12-01",
   "title": "手机端专项（真 390 宽）",
   "note": "这一版是手机端专项，起因是发现之前所有标着「390」的截图都不是真 390。",
   "kw": "真机"
  },
  {
   "v": "3.4",
   "date": "2026-12-02",
   "title": "整套视觉规则重写",
   "note": "这一版不是再调参数，是把整套视觉规则重写了一遍。起因是三句反馈：模块 UI 不融洽、没特色、删除按钮突兀。",
   "kw": "重写"
  },
  {
   "v": "3.5",
   "date": "2026-12-02",
   "title": "经验卡跟着人走，待办有诚实的出口",
   "note": "这一版不动视觉，动的是产品的两条核心链路：经验卡跟着人走，待办有了诚实的出口。方向由用户拍板（A+B），诊断依据是代码事实：pushTodo 没有计数、待办只有完成/删除两个出口、人物详情页一张卡都没有。",
   "kw": "跟人"
  },
  {
   "v": "2.5",
   "date": "2026-12-02",
   "title": "每小时催一句",
   "note": "起因是用户的原话：「我没有毅力每天去看这个事情」「每一个小时早八到晚八弹窗横幅提醒我要记录了」。这不是加一个开关，是补上这款产品一直缺的那一半——它只在你想起来的时候有用，而它最该做的正是在你想不起来的时候推你一下。",
   "kw": "催一句"
  },
  {
   "v": "2.6",
   "date": "2026-12-02",
   "title": "桌面三栏",
   "note": "起因是用户一句：「电脑端微信主界面那种 UI 好看」。他选的是三栏结构：左窄导航、中列表、右内容。这条不是配色问题，是屏幕够宽的时候，一块 780 宽居中的单栏把两边全浪费掉了，页签还压在顶上——手机的做法搬到了桌面。",
   "kw": "三栏"
  },
  {
   "v": "2.7",
   "date": "2026-12-02",
   "title": "手机端：左滑删除终于能点；桌面出链接",
   "note": "用户一句话把方向拨回来了：「主要是侧重手机端」，随后补一句「桌面的你做个链接，或者放在github上跑」。所以这一版不碰桌面三栏（保留、不加投入），只做手机端那个一直被记在账上的真缺陷，然后把 Web 版挂上公网。",
   "kw": "上线"
  },
  {
   "v": "3.0",
   "date": "2026-12-03",
   "title": "回声：和自己对话。骨架换掉，逻辑原样",
   "note": "用户原话：「这一版我连使用的感觉都没有，想点新思路，UI 交互方面下点功夫」。七版打磨皮肤都没解决的事，这次承认了：问题不在配色，在骨架——旧版是「讨债系统」：到期的账、逾期红字、每周作业、每小时催记，只有推力没有拉力，打开它像上班。方向经用户拍板：「回声 · 和自己对话」。",
   "kw": "回声"
  },
  {
   "v": "3.1",
   "date": "2026-12-03",
   "title": "手感：尾巴、纸纹、到达、开白、震动。方向不动",
   "note": "用户试用 3.0 后一句：「还是差点感觉，不过方向还可以」。方向留住，差的是手感层——3.0 像概念稿：气泡飘在纸面上、纸是平的、回声开口是系统标签、当天没记录时顶上一片空白。这一版只改手感，不加一个功能。",
   "kw": "手感"
  },
  {
   "v": "3.2",
   "date": "2026-12-03",
   "title": "模块重排：对话层能动手、周报回弹层、总账、月末回声",
   "note": "用户看了 3.1：「再优化一下，模块还是不行，感觉交互还是少，而且周报相关的没了，可以弄个总的记载」。诊断：主页只有发/长按/勾三个动作，回声是只读卡；周报其实在，埋在档案抽屉 → 周复盘页底，周日回声「过一遍」跳的是整页表格，等于没有；档案是五个平铺入口，没有总览。方案四块经用户拍板「四个全做」。",
   "kw": "模块"
  },
  {
   "v": "3.3",
   "date": "2026-12-03",
   "title": "回声勤一点：六种新回声 + 周中开口 + 发送后关联",
   "note": "用户原话：「最好回声弄频繁点，让我别忘了，尽量都关联起来」。做法：加频率，但每条回声都挂在用户自己写过的东西上（人 / 卡 / 想法 / 做完的事），而且都能点；一天最多 5 条，多的压到明天，不变成红榜。",
   "kw": "勤一点"
  },
  {
   "v": "3.4",
   "date": "2026-12-03",
   "title": "到点提醒：「提醒我 18 点去拿快递」直接定闹钟",
   "note": "用户问：「我能不能输入：提醒我等会下班18点去楼下拿个快递，然后它自动设置待办到点后会提醒我」。之前差三段：不认「18点」这类时刻、待办没有时间字段、提醒固定早上 9 点。这版补齐。",
   "kw": "到点"
  },
  {
   "v": "4.0",
   "date": "2026-12-04",
   "title": "只留三面：今天写、圆点回看、日期找时间",
   "note": "用户原话：「开放你的想象…不要刻板印象什么墨水风格、固定版本、固定板块」「我要 Apple 软件那种风格，简单高级，好使用人性化」「大胆操作细腻思考」。所以这次不是换皮，是把 3.x 的「对话流」拆掉重搭：气泡、十种回声卡、档案抽屉、月历、周报弹层、总账全部删除，只留三个动作——写、回看、找。",
   "kw": "三面"
  },
  {
   "v": "4.1",
   "date": "2026-12-04",
   "title": "字体换成苹果的骨相，颜色分出层次",
   "note": "用户原话：「字体也太丑了，颜色能做分明突出一点吗？我想要 MacBook 那种苹果字体的撞色」。丑的根子不在样式，在字体落在 Microsoft YaHei 上——-apple-system 在 Windows 和安卓上根本不生效，PingFang SC 只活在苹果设备里。所以这次不调字号，直接把字…",
   "kw": "字体"
  },
  {
   "v": "4.2",
   "date": "2026-12-04",
   "title": "按 Telegram 的排印重排：密度、灰阶、胶囊",
   "note": "用户原话：「UI 字体啥的都很一般，给我看无语了」「能不能做到和 Telegram 一样呢？他的交互、UI、设计都很棒我超级喜欢」。判断：不是字体文件的问题（4.1 已把 Inter + 思源装进包），是排得太松、灰阶发糊、行没有形状。Telegram 好看的地方在于密度和信息层级，不在聊天气泡——…",
   "kw": "排印"
  },
  {
   "v": "4.3",
   "date": "2026-12-04",
   "title": "列表收口：分组头、通栏行、收起的两组有形状",
   "note": "用户原话：「也按按 Telegram来，我需要你做的更好点，我要定最后一版了，要求最完美，bug 等需要你全面测试，效果尽量倾斜到按 Telegram来」。4.2 把排印和灰阶换掉了，但列表页还是「文档感」：待办页标题像标签、行与行靠 1px 线切、收起的两组是两行裸文字。这版只收这些，不动结构。",
   "kw": "收口"
  },
  {
   "v": "结构",
   "date": "2026-12-04",
   "title": "结构清理：只动目录，不动代码和线上",
   "note": "用户原话：「清掉吧，我要求最完美，项目结构等」。只动目录，不动一行代码、不动线上。",
   "kw": "清理"
  },
  {
   "v": "4.4",
   "date": "2026-12-04",
   "title": "时刻解析：中文数字与裸点数",
   "note": "用户原话：「在待办中：我说的是等会下午三点提醒我 / app直接帮我定了一个明天的晚上 3 点的提醒！！！逻辑上有很大的错误」。这不是显示错，是两处解析缺陷叠在一起：CLOCK_RE 只认阿拉伯数字（\\d{1,2}），中文「三点」一个字都不匹配（理解条空着、也不会设提醒）；而裸「3 点」没有时段词时…",
   "kw": "时刻"
  },
  {
   "v": "4.5",
   "date": "2026-12-04",
   "title": "时间规则扩表 + 到点真的响",
   "note": "用户原话：「时间规则能不能多弄点，只能一点，然后待办到了时间点，待办需要提醒！响铃、弹窗、横幅」。两件事：一是只会认「N 点」一种写法，二是到了点其实只有一条安静的通知栏消息——没有横幅、没有响铃，App 开着时也只是底部一条 toast。",
   "kw": "响铃"
  },
  {
   "v": "4.6",
   "date": "2026-12-04",
   "title": "时刻「点的时候」认不出 + 待办正文把 @人 删掉",
   "note": "用户场景：编辑待办里写「等会儿下午 5 点的时候，给 @胡洁媛 说想去上网」，报了三件事——① 没理解成下午五点；② 到点不提醒；③ 「要做什么」里直接把胡洁媛删没了。",
   "kw": "留名"
  },
  {
   "v": "4.7",
   "date": "2026-12-04",
   "title": "真浏览器逐句实测，修 3 个真机才撞见的问题",
   "note": "用户原话：「你逻辑方面能不能具体实际自检一下告诉我，每次我用起来一堆 bug，你在网页上先实测一下」。所以这版不是补单测，是把真 Chrome 拉起来（390×844、触屏模拟、注入 AndroidBridge 捕获原生 syncReminders），逐句喂进输入框、真的点发送，看理解条 / 落库 …",
   "kw": "实测"
  },
  {
   "v": "4.8",
   "date": "2026-12-19",
   "title": "关闭云同步改纯本地 + 开场手写「底稿」",
   "note": "用户两件事：「暂时不用云端了，存在本地」、「https://chimneys.ai/ 参考这个入场动画做个」。",
   "kw": "开场"
  }
 ],
 "dev": [
  {
   "date": "2026-11-30",
   "kind": "say",
   "short": "「我没有毅力每天去看这个事情」「每个小时早八到晚八弹窗提醒我要记录了」",
   "full": "我没有毅力每天去看这个事情；每一个小时早八到晚八弹窗横幅提醒我要记录了"
  },
  {
   "date": "2026-12-02",
   "kind": "say",
   "short": "「电脑端微信主界面那种 UI 好看」",
   "full": "电脑端微信主界面那种 UI 好看"
  },
  {
   "date": "2026-12-02",
   "kind": "say",
   "short": "「主要是侧重手机端」「桌面的做个链接，或者放 github 上跑」",
   "full": "主要是侧重手机端；桌面的你做个链接，或者放在 github 上跑"
  },
  {
   "date": "2026-12-02",
   "kind": "ship",
   "short": "Web 版挂上公网：dibao-ah9.pages.dev",
   "full": "底稿 Web 版第一次挂上公网，手机浏览器可以直接打开"
  },
  {
   "date": "2026-12-03",
   "kind": "say",
   "short": "「这一版我连使用的感觉都没有，想点新思路，UI 交互方面下点功夫」",
   "full": "这一版我连使用的感觉都没有，想点新思路，UI 交互方面下点功夫"
  },
  {
   "date": "2026-12-03",
   "kind": "pick",
   "short": "方向拍板：「回声 · 和自己对话」",
   "full": "把「讨债系统」拆掉，方向经用户拍板：「回声 · 和自己对话」"
  },
  {
   "date": "2026-12-03",
   "kind": "say",
   "short": "「还是差点感觉，不过方向还可以」",
   "full": "还是差点感觉，不过方向还可以"
  },
  {
   "date": "2026-12-03",
   "kind": "say",
   "short": "「模块还是不行，感觉交互还是少，周报相关的没了，弄个总的记载」",
   "full": "再优化一下，模块还是不行，感觉交互还是少，而且周报相关的没了，可以弄个总的记载"
  },
  {
   "date": "2026-12-03",
   "kind": "say",
   "short": "「最好回声弄频繁点，让我别忘了，尽量都关联起来」",
   "full": "最好回声弄频繁点，让我别忘了，尽量都关联起来"
  },
  {
   "date": "2026-12-03",
   "kind": "say",
   "short": "「能不能输入：提醒我下班 18 点去楼下拿个快递，到点提醒我」",
   "full": "我能不能输入：提醒我等会下班 18 点去楼下拿个快递，然后它自动设置待办到点后会提醒我"
  },
  {
   "date": "2026-12-04",
   "kind": "say",
   "short": "「不要刻板印象什么墨水风格」「我要 Apple 那种风格，简单高级」",
   "full": "开放你的想象…不要刻板印象什么墨水风格、固定版本、固定板块；我要 Apple 软件那种风格，简单高级，好使用人性化"
  },
  {
   "date": "2026-12-04",
   "kind": "say",
   "short": "「字体也太丑了，颜色能做分明突出一点吗？」",
   "full": "字体也太丑了，颜色能做分明突出一点吗？我想要 MacBook 那种苹果字体的撞色"
  },
  {
   "date": "2026-12-04",
   "kind": "say",
   "short": "「UI 字体啥的都很一般，给我看无语了」「能不能做到和 Telegram 一样」",
   "full": "UI 字体啥的都很一般，给我看无语了；能不能做到和 Telegram 一样呢？他的交互、UI、设计都很棒我超级喜欢"
  },
  {
   "date": "2026-12-04",
   "kind": "say",
   "short": "「我要定最后一版了，要求最完美，全面测试」",
   "full": "也按按 Telegram 来，我需要你做的更好点，我要定最后一版了，要求最完美，bug 等需要你全面测试"
  },
  {
   "date": "2026-12-04",
   "kind": "say",
   "short": "「清掉吧，我要求最完美，项目结构等」",
   "full": "清掉吧，我要求最完美，项目结构等"
  },
  {
   "date": "2026-12-04",
   "kind": "say",
   "short": "「我说的是等会下午三点提醒我 / app 直接给我定了个明天晚上 3 点！！！」",
   "full": "在待办中：我说的是等会下午三点提醒我，app 直接帮我定了一个明天的晚上 3 点的提醒！！！逻辑上有很大的错误"
  },
  {
   "date": "2026-12-04",
   "kind": "say",
   "short": "「时间规则多弄点…待办到了时间点需要提醒！响铃、弹窗、横幅」",
   "full": "时间规则能不能多弄点，只能一点，然后待办到了时间点，待办需要提醒！响铃、弹窗、横幅"
  },
  {
   "date": "2026-12-04",
   "kind": "bug",
   "short": "「5 点的时候」认不出 · 「@人」被剥成空白",
   "full": "用户场景报了三件事：① 没理解成下午五点；② 到点不提醒；③「要做什么」里直接把 @胡洁媛 删没了。根因：时刻被排除词误杀、人名被 stripRefs 整段剥掉。4.6 修掉"
  },
  {
   "date": "2026-12-04",
   "kind": "say",
   "short": "「每次我用起来一堆 bug，你在网页上先实测一下」",
   "full": "你逻辑方面能不能具体实际自检一下告诉我，每次我用起来一堆 bug，你在网页上先实测一下"
  },
  {
   "date": "2026-12-04",
   "kind": "bug",
   "short": "真 Chrome 逐句实测：撞出 3 个真机才撞见的 bug",
   "full": "真浏览器逐句喂 12+4+1 组，撞出 3 个：①「下午 5 点的时候」摘出残渣；② 句尾「提醒我」把整句吃光；③ 不写「提醒我」就完全不响。4.7 修掉"
  },
  {
   "date": "2026-12-19",
   "kind": "say",
   "short": "「暂时不用云端了，存在本地」",
   "full": "暂时不用云端了，存在本地"
  },
  {
   "date": "2026-12-19",
   "kind": "say",
   "short": "「参考 chimneys.ai 的入场动画做个？？？」",
   "full": "参考 https://chimneys.ai/ 的入场动画给底稿做一个"
  },
  {
   "date": "2026-12-19",
   "kind": "ship",
   "short": "4.8 发布：断云存本地 + 开场手写「底稿」",
   "full": "4.8：关闭云同步改纯本地；开场手写「底稿」两字，一天一次、可跳过"
  },
  {
   "date": "2026-12-19",
   "kind": "ship",
   "short": "4.9 前夜：把线路图做成可拖动的「线路」",
   "full": "版本线路 + 开发事件 + 我的记录，三层挂在同一条时间轴上；按住线拖动，沿路走"
  }
 ]
};

  /* RouteCore：与独立页 route.html 同一份，别单独改 */
/* 线路核心 —— 底稿 · 路线：版本 / 开发事件 / 我的记录 三层挂同一条墨线，按住线拖动
   API: var rt = RouteCore.mount({ root, versions, dev, myEvents });
        rt.start(); rt.setMyEvents(list); rt.rebuild(true); rt.closeDetail(); */
var RouteCore = (function () {
  'use strict';
  var WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function ymd(ts) { var d = new Date(ts); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function dnum(s) { var p = s.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }
  function dsUTC(t) { var d = new Date(t); return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()); }
  function md(s) { return (+s.slice(5, 7)) + '.' + s.slice(8, 10); }
  function ymdDot(s) { return s.slice(0, 4) + '.' + s.slice(5, 7) + '.' + s.slice(8, 10); }
  function weekday(s) { return WEEK[new Date(dnum(s)).getUTCDay()]; }
  function hhmm(ts) { var d = new Date(ts); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&quot;'; }); }
  function rng(seed) { var s = (seed >>> 0) || 1; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  function normMy(list) {
    var out = [], lim = Date.now() + 86400000;
    (list || []).forEach(function (e) {
      if (!e) return;
      var ts = +e.ts;
      var text = e.text == null ? '' : String(e.text).trim();
      if (!ts || !isFinite(ts) || ts > lim || !text) return;
      out.push({ ts: ts, day: ymd(ts), text: text });
    });
    return out;
  }

  /* 一笔墨：中心线轻抖 + 粗细起伏 + 起笔顿、收笔出锋 + 毛边 */
  function inkStroke(x0, x1, y, thick, seed) {
    var r = rng(seed), top = [], bot = [], span = x1 - x0, step = 4;
    for (var x = x0; x <= x1; x += step) {
      var t = (x - x0) / span;
      var yc = y + Math.sin(x * 0.0042 + seed * 0.37) * 2.1 + Math.sin(x * 0.0105 + 1.3) * 1.1;
      var w = thick * (0.88 + 0.20 * Math.sin(x * 0.012 + 0.6) + 0.09 * Math.sin(x * 0.033 + 2.0));
      if (t < 0.028) { var u = t / 0.028; w *= 0.42 + 0.95 * Math.sin(u * Math.PI * 0.62); }
      if (t > 0.962) { var v = (t - 0.962) / 0.038; w *= Math.pow(Math.max(0, 1 - v), 1.25); }
      if (w < 0.5) w = 0.5;
      top.push(x.toFixed(1) + ' ' + (yc - w / 2 + (r() - 0.5) * 1.7).toFixed(1));
      bot.push(x.toFixed(1) + ' ' + (yc + w / 2 + (r() - 0.5) * 1.7).toFixed(1));
    }
    bot.reverse();
    return 'M' + top.concat(bot).join('L') + 'Z';
  }

  function mount(cfg) {
    var root = cfg.root;
    var stage = root.querySelector('.rt-stage');
    var track = root.querySelector('.rt-track');
    var svg = root.querySelector('.rt-svg');
    var layer = root.querySelector('.rt-layer');
    var rangeEl = root.querySelector('.rt-range');
    var hint = root.querySelector('.rt-hint');
    var mapWin = root.querySelector('.rt-map__win');
    var sheetWrap = root.querySelector('.rt-sheetWrap');
    var sheet = root.querySelector('.rt-sheet');
    if (!stage || !track || !svg || !layer) return null;
    var isApp = root.classList.contains('rt--app');

    var versions = (cfg.versions || []).map(function (v, i) { return { v: v, i: i }; })
      .sort(function (a, b) { return a.v.date < b.v.date ? -1 : a.v.date > b.v.date ? 1 : a.i - b.i; })
      .map(function (o) { return o.v; });
    var dev = (cfg.dev || []).slice();
    var my = normMy(cfg.myEvents);
    var reduced = false;
    try { reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e0) {}

    var emptyEl = document.createElement('div');
    emptyEl.className = 'rt-empty';
    emptyEl.style.display = 'none';
    stage.appendChild(emptyEl);

    var tx = 0, minTx = 0, maxTx = 0, vw = 0, vh = 0, totalW = 0, days = [], dayMap = {}, built = false, sheetOpen = false;
    var vByDay = {}, dByDay = {}, mByDay = {};

    function mk(tag, cls, txt) {
      var n = document.createElement(tag);
      if (cls) n.className = cls;
      if (txt != null) n.textContent = txt;
      return n;
    }

    /* ---------- 布局 ---------- */
    function build(keep) {
      vw = stage.clientWidth; vh = stage.clientHeight;
      if (!vw || !vh) return false; // jsdom / 隐藏状态量不到宽高：跳过，不报错
      layer.innerHTML = '';
      svg.innerHTML = '';
      emptyEl.style.display = 'none';
      vByDay = {}; dByDay = {}; mByDay = {};
      versions.forEach(function (v, i) { (vByDay[v.date] = vByDay[v.date] || []).push(i); });
      dev.forEach(function (d, i) { (dByDay[d.date] = dByDay[d.date] || []).push(i); });
      my.forEach(function (e) { (mByDay[e.day] = mByDay[e.day] || []).push(e); });
      var all = Object.keys(vByDay).concat(Object.keys(dByDay), Object.keys(mByDay)).sort();
      if (!all.length) return false;

      var PAD_L = 86, PAD_R = 96, NODE_W = 96;
      days = []; dayMap = {};
      var cur = PAD_L;
      for (var t = dnum(all[0]); t <= dnum(all[all.length - 1]); t += 86400000) {
        var ds = dsUTC(t);
        var vn = (vByDay[ds] || []).length, dn = (dByDay[ds] || []).length, mn = (mByDay[ds] || []).length;
        var w = Math.max(vn ? vn * NODE_W + 26 : 0, dn ? dn * NODE_W + 20 : 0, mn ? 128 : 0, 58);
        var d = { date: ds, start: cur, end: cur + w, w: w, cx: cur + w / 2, vn: vn, dn: dn, mn: mn };
        days.push(d); dayMap[ds] = d; cur += w;
      }
      totalW = Math.round(cur + PAD_R);
      track.style.width = totalW + 'px';   // 必须定宽：否则绝对定位标签的可用宽度是 0，会被挤成竖条

      var small = window.innerWidth < 640;
      var lineY = 150;
      var devY = lineY + 58;
      var kwStep = small ? 8 : 10;

      // 版本：关键词 + 版本号 + 墨点（先按基准线放，再整体垂直居中）
      var kwItems = [], kwH = 40;
      versions.forEach(function (v, i) {
        var d = dayMap[v.date]; if (!d) return;
        var k = vByDay[v.date].indexOf(i);
        var x = d.start + d.w * (k + 0.5) / d.vn;
        var now = i === versions.length - 1;
        var kw = mk('button', 'rt-kw', v.kw); kw.type = 'button'; kw.setAttribute('data-k', 'v' + i);
        kw.style.left = x + 'px'; kw.style.top = (lineY - 38 - 46) + 'px';
        layer.appendChild(kw);
        if (i === 0) kwH = kw.offsetHeight || 40;
        kwItems.push({ x: x, w: kw.offsetWidth, el: kw });
        var chip = mk('button', 'rt-ver' + (now ? ' is-now' : ''), v.v); chip.type = 'button'; chip.setAttribute('data-k', 'v' + i);
        chip.style.left = x + 'px'; chip.style.top = (lineY - 34) + 'px';
        layer.appendChild(chip);
        var dot = mk('button', 'rt-dot' + (now ? ' is-now' : '')); dot.type = 'button'; dot.setAttribute('data-k', 'v' + i);
        dot.style.left = x + 'px'; dot.style.top = lineY + 'px';
        layer.appendChild(dot);
      });
      // 关键词分通道，避免压字
      var kwEnd = [];
      kwItems.forEach(function (it) {
        var l = 0;
        for (; l < kwEnd.length; l++) { if (it.x - it.w / 2 >= kwEnd[l] + 12) break; }
        if (l === kwEnd.length) kwEnd.push(-1e9);
        kwEnd[l] = it.x + it.w / 2;
        it.el.style.top = (lineY - 38 - kwH - l * (kwH + kwStep)) + 'px';
      });
      var topLane = lineY - 38 - kwH - Math.max(0, kwEnd.length - 1) * (kwH + kwStep);
      var dateTop = topLane - 46;

      // 日期站名（行书）
      days.forEach(function (d) {
        if (!d.vn && !d.dn && !d.mn) return;
        var n = mk('div', 'rt-date');
        n.style.left = d.cx + 'px'; n.style.top = dateTop + 'px';
        n.innerHTML = '<span class="d">' + md(d.date) + '</span><span class="w">' + weekday(d.date) + '</span>';
        layer.appendChild(n);
      });

      // 开发事件：小墨点 + 标签（按通道排）
      var devItems = [];
      dev.forEach(function (dv, j) {
        var d = dayMap[dv.date]; if (!d) return;
        var k = dByDay[dv.date].indexOf(j);
        var x = d.start + d.w * (k + 0.5) / d.dn;
        var kind = dv.kind || 'say';
        var dot = mk('button', 'rt-devd k-' + kind); dot.type = 'button'; dot.setAttribute('data-k', 'd' + j);
        dot.style.left = x + 'px'; dot.style.top = devY + 'px';
        layer.appendChild(dot);
        var lab = mk('button', 'rt-devt k-' + kind, dv.short); lab.type = 'button'; lab.setAttribute('data-k', 'd' + j);
        lab.style.left = x + 'px'; lab.style.top = (devY + 13) + 'px';
        layer.appendChild(lab);
        devItems.push({ x: x, w: lab.offsetWidth, h: lab.offsetHeight, el: lab });
      });
      devItems.sort(function (a, b) { return a.x - b.x; });
      var laneEnd = [], laneH = [];
      devItems.forEach(function (it) {
        var l = 0;
        for (; l < laneEnd.length; l++) { if (it.x - it.w / 2 >= laneEnd[l] + 14) break; }
        if (l === laneEnd.length) { laneEnd.push(-1e9); laneH.push(0); }
        laneEnd[l] = it.x + it.w / 2;
        if (it.h > laneH[l]) laneH[l] = it.h;
        it.lane = l;
      });
      var laneTop = [], acc = devY + 12;
      for (var l = 0; l < laneH.length; l++) { laneTop.push(acc); acc += laneH[l] + 6; }
      devItems.forEach(function (it) { it.el.style.top = laneTop[it.lane] + 'px'; });
      var devBottom = laneH.length ? acc : devY + 8;

      // 我的记录：按天聚合墨点
      var myY = devBottom + 26;
      days.forEach(function (d) {
        if (!d.mn) return;
        var list = mByDay[d.date];
        var r = 3.4 + Math.min(5, list.length) * 0.85;
        var b = mk('button', 'rt-my'); b.type = 'button'; b.setAttribute('data-k', 'm' + d.date);
        b.style.left = d.cx + 'px'; b.style.top = (myY - r) + 'px';
        b.innerHTML = '<i class="rt-my__dot" style="width:' + (r * 2).toFixed(1) + 'px;height:' + (r * 2).toFixed(1) + 'px"></i>' +
          '<span class="rt-my__t">' + md(d.date) + ' · ' + list.length + ' 条</span>';
        layer.appendChild(b);
      });
      // 整体垂直居中（从日期站名到我的记录一条轨）
      var totalH = (myY + 34) - dateTop;
      var shift = Math.max(0, Math.round((vh - totalH) * 0.44 - dateTop));
      layer.style.top = shift + 'px';
      svg.style.top = shift + 'px';

      if (!my.length) {
        emptyEl.style.top = (shift + myY + 18) + 'px';
        emptyEl.style.display = '';
        emptyEl.textContent = isApp ? '这里会出现你记下的每一句 · 写几条再回来看看'
          : '「我的记录」还空着 · 点右上角读入底稿备份（dibao-日期.json），你记过的每一句会按天挂在这条线上';
      }

      // 左侧竖排轨名
      [['版本', lineY], ['开发事件', devY], ['我的记录', myY]].forEach(function (p) {
        var z = mk('div', 'rt-zlab', p[0]);
        z.style.left = '26px'; z.style.top = p[1] + 'px';
        z.style.transform = 'translate(-50%,-50%)';
        layer.appendChild(z);
      });

      // SVG：主墨线 + 两条细轨
      svg.setAttribute('width', totalW); svg.setAttribute('height', vh);
      svg.setAttribute('viewBox', '0 0 ' + totalW + ' ' + vh);
      var s = '';
      s += '<line class="rt-rail rt-rail--dev" x1="' + (PAD_L - 34) + '" x2="' + (totalW - 44) + '" y1="' + devY + '" y2="' + devY + '"/>';
      s += '<line class="rt-rail rt-rail--my" x1="' + (PAD_L - 34) + '" x2="' + (totalW - 44) + '" y1="' + myY + '" y2="' + myY + '"/>';
      s += '<path class="rt-inkline" d="' + inkStroke(PAD_L - 46, totalW - 48, lineY, small ? 10.5 : 12, 7) + '"/>';
      svg.innerHTML = s;

      if (!keep) tx = 0;
      clamp(); apply();
      built = true;
      return true;
    }

    /* ---------- 平移 ---------- */
    function clamp() {
      if (totalW <= vw) { minTx = maxTx = (vw - totalW) / 2; }
      else { maxTx = 0; minTx = vw - totalW; }
      if (tx < minTx) tx = minTx;
      if (tx > maxTx) tx = maxTx;
    }
    function dayAtX(x) {
      if (!days.length) return '';
      if (x <= days[0].start) return days[0].date;
      for (var i = days.length - 1; i >= 0; i--) if (x >= days[i].start) return days[i].date;
      return days[0].date;
    }
    function apply() {
      track.style.transform = 'translate3d(' + tx.toFixed(2) + 'px,0,0)';
      if (rangeEl && days.length) rangeEl.textContent = md(dayAtX(-tx)) + ' — ' + md(dayAtX(-tx + vw));
      if (mapWin) {
        var wPct = totalW > 0 ? Math.max(4, Math.min(100, vw / totalW * 100)) : 100;
        var lPct;
        if (totalW > vw) lPct = (1 - (-tx) / (totalW - vw)) * (100 - wPct);
        else lPct = (100 - wPct) / 2;
        mapWin.style.left = lPct + '%';
        mapWin.style.width = wPct + '%';
      }
    }

    var drag = null, moved = 0, vel = 0, raf = 0, downTarget = null;
    function stopInertia() { if (raf) { cancelAnimationFrame(raf); raf = 0; } }
    function hideHint() { if (hint) hint.classList.add('off'); }

    function onDown(e) {
      if (e.button != null && e.button !== 0 && e.pointerType === 'mouse') return;
      stopInertia();
      drag = { id: e.pointerId, x: e.clientX, t: (window.performance && performance.now) ? performance.now() : Date.now() };
      moved = 0; vel = 0; downTarget = e.target;
      try { stage.setPointerCapture(e.pointerId); } catch (er) {}
      stage.classList.add('is-drag');
    }
    function onMove(e) {
      if (!drag || (e.pointerId != null && e.pointerId !== drag.id)) return;
      var now = (window.performance && performance.now) ? performance.now() : Date.now();
      var dx = e.clientX - drag.x;
      drag.x = e.clientX;
      var dt = Math.max(1, now - drag.t); drag.t = now;
      vel = vel * 0.72 + (dx / dt) * 0.28;
      tx += dx; moved += Math.abs(dx);
      if (moved > 7) hideHint();
      clamp(); apply();
    }
    function onUp(e) {
      if (!drag || (e && e.pointerId != null && e.pointerId !== drag.id)) return;
      var wasMoved = moved, v = vel, tgt = downTarget;
      drag = null;
      stage.classList.remove('is-drag');
      if (wasMoved <= 7) {
        if (e && e.type === 'pointerup') tap(tgt);
        return;
      }
      if (reduced || Math.abs(v) < 0.06) return;
      var last = (window.performance && performance.now) ? performance.now() : Date.now();
      function fling(now) {
        raf = 0;
        if (drag) return;
        var dt = Math.min(32, Math.max(0, now - last)); last = now;
        tx += v * dt;
        v *= Math.pow(0.995, dt);
        var before = tx;
        clamp();
        apply();
        if (tx !== before) v = 0; // 撞到边界就停
        if (Math.abs(v) > 0.02) raf = requestAnimationFrame(fling);
      }
      raf = requestAnimationFrame(fling);
    }
    function nudge(dx) {
      stopInertia();
      tx += dx; clamp(); apply();
      hideHint();
    }

    stage.addEventListener('pointerdown', onDown);
    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('pointerup', onUp);
    stage.addEventListener('pointercancel', onUp);
    stage.addEventListener('wheel', function (e) {
      if (root.classList.contains('hide')) return;
      var d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (!d) return;
      e.preventDefault();
      nudge(-d);
    }, { passive: false });

    /* ---------- 点开详情 ---------- */
    var KNAME = { say: '原话', bug: '实测', ship: '发布', pick: '拍板' };
    var CLOSE_BTN = '<button type="button" class="rt-sheet__close" aria-label="关闭">×</button>';

    function openHtml(html) {
      if (!sheet || !sheetWrap) return;
      sheet.innerHTML = html;
      sheet.scrollTop = 0;
      sheetWrap.classList.add('on');
      sheetOpen = true;
      var c = sheet.querySelector('.rt-sheet__close');
      if (c) c.onclick = closeDetail;
    }
    function closeDetail() {
      if (!sheetWrap) return;
      sheetWrap.classList.remove('on');
      sheetOpen = false;
    }
    if (sheetWrap) sheetWrap.addEventListener('pointerdown', function (e) { if (e.target === sheetWrap) closeDetail(); });

    function tap(target) {
      if (sheetOpen) return;
      var n = target && target.closest ? target.closest('[data-k]') : null;
      if (!n) return;
      var key = n.getAttribute('data-k');
      if (key.charAt(0) === 'v') openVersion(+key.slice(1));
      else if (key.charAt(0) === 'd') openDev(+key.slice(1));
      else if (key.charAt(0) === 'm') openDay(key.slice(1));
    }
    function openVersion(i) {
      var v = versions[i]; if (!v) return;
      var now = i === versions.length - 1;
      openHtml(CLOSE_BTN +
        '<div class="rt-sheet__k">' + esc(v.kw) + '</div>' +
        '<div class="rt-sheet__meta">' + esc(v.v) + ' · ' + ymdDot(v.date) + ' ' + weekday(v.date) + (now ? ' · 最新' : '') + '</div>' +
        '<div class="rt-sheet__t">' + esc(v.title) + '</div>' +
        '<p class="rt-sheet__p">' + esc(v.note || '') + '</p>');
    }
    function openDev(j) {
      var d = dev[j]; if (!d) return;
      openHtml(CLOSE_BTN +
        '<div class="rt-sheet__k rt-sheet__k--sm">' + esc(KNAME[d.kind] || '事件') + '</div>' +
        '<div class="rt-sheet__meta">' + ymdDot(d.date) + ' ' + weekday(d.date) + '</div>' +
        '<p class="rt-sheet__p">' + esc(d.full || d.short || '') + '</p>');
    }
    function openDay(day) {
      var list = (mByDay[day] || []).slice().sort(function (a, b) { return a.ts - b.ts; });
      var html = CLOSE_BTN +
        '<div class="rt-sheet__k rt-sheet__k--sm">' + md(day) + '</div>' +
        '<div class="rt-sheet__meta">' + weekday(day) + ' · 这天记了 ' + list.length + ' 条</div><ul class="rt-sheet__list">';
      list.slice(0, 12).forEach(function (e) {
        html += '<li><time>' + hhmm(e.ts) + '</time><span>' + esc(e.text) + '</span></li>';
      });
      html += '</ul>';
      if (list.length > 12) html += '<div class="rt-sheet__more">还有 ' + (list.length - 12) + ' 条没列出来</div>';
      openHtml(html);
    }

    /* ---------- 键盘 / 缩放 ---------- */
    window.addEventListener('keydown', function (e) {
      if (root.classList.contains('hide') || !built) return;
      if (e.key === 'Escape') {
        if (sheetOpen) { closeDetail(); e.preventDefault(); }
        else if (cfg.onEscape) cfg.onEscape();
        return;
      }
      if (sheetOpen) return;
      var step = Math.min(260, Math.max(90, vw * 0.3));
      if (e.key === 'ArrowLeft') { nudge(step); e.preventDefault(); }
      else if (e.key === 'ArrowRight') { nudge(-step); e.preventDefault(); }
      else if (e.key === 'Home') { stopInertia(); tx = maxTx; clamp(); apply(); hideHint(); e.preventDefault(); }
      else if (e.key === 'End') { stopInertia(); tx = minTx; clamp(); apply(); hideHint(); e.preventDefault(); }
    });
    var rz = 0;
    window.addEventListener('resize', function () {
      if (!built || root.classList.contains('hide')) return;
      clearTimeout(rz);
      rz = setTimeout(function () { build(true); }, 160);
    });

    /* ---------- 启动 ---------- */
    var started = false;
    function start() {
      if (started) { if (!built) build(true); return built; }
      started = true;
      var ok = build(false);
      if (ok && document.fonts && document.fonts.load) {
        // 行书字体懒加载：加载完再重排一遍，关键词宽度才准
        try {
          document.fonts.load('40px ZM', '底稿线路').then(function () { if (built) build(true); }, function () {});
        } catch (er) {}
      }
      return ok;
    }

    return {
      start: start,
      rebuild: function (keep) { return build(keep !== false); },
      isBuilt: function () { return built; },
      setMyEvents: function (list) { my = normMy(list); return build(true); },
      myCount: function () { return my.length; },
      closeDetail: closeDetail,
      stop: stopInertia,
      getTx: function () { return tx; },
      setTx: function (v) { stopInertia(); tx = +v || 0; clamp(); apply(); },
      getMetrics: function () { return { tx: tx, minTx: minTx, maxTx: maxTx, vw: vw, totalW: totalW, built: built }; }
    };
  }

  return { mount: mount, inkStroke: inkStroke, ymd: ymd, normMy: normMy };
})();

  var routeInst = null;
  function routeMyEvents() {
    var out = [];
    (db.events || []).forEach(function (e) { if (e && e.ts && e.text) out.push({ ts: e.ts, text: e.text }); });
    return out;
  }
  function openRoute() {
    var rv = $('#routeView');
    if (!rv || !rv.classList.contains('hide')) return;
    rv.classList.remove('hide');
    rv.setAttribute('aria-hidden', 'false');
    if (!routeInst) {
      routeInst = RouteCore.mount({ root: rv, versions: ROUTE_DATA.versions, dev: ROUTE_DATA.dev, myEvents: routeMyEvents(), onEscape: closeRoute });
      var bk = $('#rtBack', rv);
      if (bk) bk.onclick = closeRoute;
    } else {
      routeInst.setMyEvents(routeMyEvents());
    }
    routeInst.start();
  }
  function closeRoute() {
    var rv = $('#routeView');
    if (!rv) return;
    if (routeInst) routeInst.closeDetail();
    rv.classList.add('hide');
    rv.setAttribute('aria-hidden', 'true');
  }

  function openMenu() {
    var days = backupAgeDays();
    var signed = hasCloud() && Cloud.signedIn();
    var cloudBtns = '';

    if (!hasCloud()) {
      cloudBtns = '<div class="menu-note">本地模式 · 数据只在这台设备上</div>';
    } else if (!signed) {
      cloudBtns = '<button type="button" id="mCloud">登录云端 <small>已连上，但还没登录</small></button>';
    } else {
      cloudBtns =
        '<button type="button" id="mSync">立即同步 <small>' + esc(Cloud.email() || '') + '</small></button>' +
        '<button type="button" id="mHist">历史版本 <small>每天一份</small></button>' +
        '<button type="button" id="mOut">退出登录</button>';
    }

    openSheet(
      '<div class="sheet__title">底稿</div>' +
      '<div class="menu-list">' +
      cloudBtns +
      '<button type="button" id="mRoute">线路 <small>可拖动 · 一条线走完 11.30 到 12.19</small></button>' +
      '<button type="button" id="mNudge">每小时催一句 <small>' + nudgeMenuNote() + '</small></button>' +
      '<button type="button" id="mExport">导出备份 <small>' + (days === 999 ? '从未备份' : days === 0 ? '今天备份过' : days + ' 天前') + '</small></button>' +
      '<button type="button" id="mImport">从文件恢复</button>' +
      '<button type="button" id="mHelp">怎么用 <small>一分钟看完</small></button>' +
      '<button type="button" id="mClear" class="danger">清空所有数据</button>' +
      '</div>' +
      '<div class="menu-foot">你的底稿只属于你 · 本地优先 · 随时导出，随时清空</div>',
      function (sh) {
        if ($('#mCloud', sh)) {
          $('#mCloud', sh).onclick = function () {
            closeSheet();
            authMode = 'in';
            updateAuthGate();
          };
        }
        if ($('#mSync', sh)) $('#mSync', sh).onclick = function () { closeSheet(); doPush(); toast('开始同步…'); };
        if ($('#mHist', sh)) $('#mHist', sh).onclick = function () { closeSheet(); openHistory(); };
        if ($('#mOut', sh)) $('#mOut', sh).onclick = function () { closeSheet(); doSignOut(); };

        $('#mRoute', sh).onclick = function () { closeSheet(); openRoute(); };

        $('#mNudge', sh).onclick = function () {
          if (!nativeNudgeReady()) {
            closeSheet();
            toast('网页版弹不出后台通知，装上安装版才会每小时响');
            return;
          }
          var n = db.meta.nudge || (db.meta.nudge = {});
          n.on = !nudgeOn();
          saveDB();
          syncNudge();
          closeSheet();
          if (n.on) {
            if (!nudgeAllowed()) {
              toast('系统没允许通知：设置 > 通知 > 底稿 > 允许');
            } else {
              toast('已开 · 每天 8–20 点整点提醒你写一句');
            }
          } else {
            toast('已关掉每小时提醒', '再开', function () {
              n.on = true; saveDB(); syncNudge(); toast('已开 · 每天 8–20 点');
            });
          }
        };

        $('#mExport', sh).onclick = function () { closeSheet(); exportBackup(); };
        $('#mImport', sh).onclick = function () { closeSheet(); $('#importFile').click(); };
        $('#mClear', sh).onclick = function () {
          if (!confirm('清空所有数据？建议先导出备份。')) return;
          if (!confirm('再确认一次：这一步不可撤销。' + (signed ? '\n云端的记录也会一起清空。' : ''))) return;
          var rev = Number(db.meta.rev) || 0;
          db = emptyDB();
          db.meta.rev = rev;      // 清空的是内容，不是云端那一行：版本号留着，下一次同步才不会 409
          invalidatePeople();
          gramCache = Object.create(null);
          streamWindow = 5; echoMemSel = null; foldOpen = {}; targetDay = ''; deckSeen();
          saveDB(); closeSheet(); render(); toast('已清空');
        };
        $('#mHelp', sh).onclick = function () { closeSheet(); openHelp(); };
      });
  }

  function openHelp() {
    openSheet(
      '<div class="sheet__title">怎么用</div>' +
      '<div class="help">' +
      '<p><b>1. 今天这一页只有你写的句子。</b>想到就写一句，回车就存下。@名字、#标签、「周五」「明天」、18点，都认得。</p>' +
      '<p><b>2. 右下角那个数字，是等你回的事。</b>到日子的事、没兑现的承诺、该翻的卡、久没写到的人，一天最多 7 张，回完就完，不会再冒出来。</p>' +
      '<p><b>3. 句尾的小数字是折痕。</b>点开，就是和这句有关的人和话。写到谁，谁就在那儿。</p>' +
      '<p><b>4. 点最上面的日期，是一条脊。</b>一天一刻，找哪天点哪天，右侧的轨可以拖着走。</p>' +
      '<p><b>5. 写「下次怎么做」，就地成卡。</b>下次写到类似的场景，它会自己回到输入条上方。</p>' +
      '<p><b>6. 轻点或按住一句，出动作。</b>变成待办、连到人、写成卡、编辑、删除。</p>' +
      '<p><b>7. 找东西用放大镜，空着搜一下就是全部。</b>人、经验卡、想法、待办各有多少，一行看清，点进去就是列表。</p>' +
      '<p><b>8. 每周导出一次备份，或开云同步。</b>数据只在本机，不清缓存就丢不了。</p>' +
      '</div>' +
      '<div class="sheet__actions"><button class="btn btn--primary" type="button" id="hOk">知道了</button></div>',
      function (sh) { $('#hOk', sh).onclick = closeSheet; });
  }

  /* --- 备份 --- */
  function exportBackup() {
    db.meta.lastBackup = Date.now();
    saveDB();
    var data = JSON.stringify(db, null, 2);
    var name = 'dibao-' + dayKey(Date.now()) + '.json';

    // 安卓 App 里 WebView 处理不了 blob 下载，交给原生写进「下载」目录
    if (window.AndroidBridge && typeof window.AndroidBridge.saveFile === 'function') {
      try {
        window.AndroidBridge.saveFile(name, data);
        render();
        return;
      } catch (e) { }
    }

    try {
      var blob = new Blob([data], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      toast('已导出 ' + name);
    } catch (e) {
      toast('导出失败，试试换个浏览器');
    }
    render();
  }

  function importBackup(file) {
    var reader = new FileReader();
    reader.onload = function () {
      var data;
      try { data = JSON.parse(String(reader.result)); }
      catch (e) { toast('文件读不出来，可能不是备份文件'); return; }
      if (!data || typeof data !== 'object') { toast('文件格式不对'); return; }
      if (!confirm('导入会覆盖当前所有数据，确定？')) return;
      try { localStorage.setItem(BAK, JSON.stringify(db)); } catch (e) { }
      var rev = Number(db.meta.rev) || 0;
      db = normalize(data);
      db.meta.rev = rev;          // 云端那一行还在，版本号不能丢，否则下次上传会被当成新行撞 409
      invalidatePeople();
      gramCache = Object.create(null);
      saveDB();
      weekOffset = 0;
      streamWindow = 4; flashEcho = null; echoMemSel = null; replyNote = null; seenEcho = {};
      render();
      toast('已恢复');
    };
    reader.readAsText(file);
  }

  /* ================= 事件绑定 ================= */
  function bindEvents() {
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && $('#sheetBackdrop')) closeSheet();
      });

      document.addEventListener('click', function (e) {
      var t = e.target.closest('[data-act]');
      if (!t) return;
      var act = t.getAttribute('data-act');
      var id = t.getAttribute('data-id');

      switch (act) {
        case 'send': commitComposer(); break;
        case 'to-todo': {
          var prevType = composerType;
          composerType = 'todo';
          commitComposer();
          composerType = prevType;
          updateComposerUI();
          renderParseBar();
        } break;
        case 'composer-type': composerType = t.getAttribute('data-type'); saveDraftSoon(); updateComposerUI(); renderParseBar(); {
          var ta = $('#composerText'); if (ta) ta.focus();
        } break;
        case 'toggle-next':
          nextOpen = true;
          saveDraftSoon();
          updateComposerUI();
          var nEl = $('#nextText');
          if (nEl) { nEl.value = nextDraft; nEl.focus(); }
          break;
        case 'toggle-next-off':
          nextOpen = false;
          saveDraftSoon();
          updateComposerUI();
          break;
        case 'hit-open':
          hitExpanded = true;
          renderHitBar();
          break;
        case 'hit-close':
          if (hitCard) hitDone = hitCard.id;
          hitCard = null;
          hitExpanded = false;
          renderHitBar();
          break;
        case 'hit-yes':
        case 'hit-no':
          if (hitCard) {
            recordCardUse(hitCard.id, act === 'hit-yes', draft);
            hitDone = hitCard.id;
            hitCard = null;
            hitExpanded = false;
            renderHitBar();
            toast(act === 'hit-yes' ? '记下了：这次做到了' : '记下了：这次没做到');
          }
          break;
        case 'hit-skip':
          if (hitCard) {
            db.cards.forEach(function (c) {
              if (c.id === hitCard.id) c.skips = (c.skips || 0) + 1;
            });
            saveDB();
            hitDone = hitCard.id;
            hitCard = null;
            hitExpanded = false;
            renderHitBar();
          }
          break;
        case 'load-earlier': {
          var prevH = document.documentElement.scrollHeight;
          var prevY = window.scrollY || document.documentElement.scrollTop || 0;
          streamWindow += 10;
          render();
          window.scrollTo(0, document.documentElement.scrollHeight - prevH + prevY);
          break;
        }
        case 'open-todos': go('#/todos'); break;
        case 'toggle-dropped': showDropped = !showDropped; render(); break;
        case 'index-go':
          if (t.getAttribute('data-mode')) { cardsMode = t.getAttribute('data-mode'); cardsQuery = ''; }
          go(t.getAttribute('data-to'));
          break;
        case 'search-tag': searchQuery = t.getAttribute('data-q'); go('#/search'); break;
        case 'echo-mem-x': deckSeen().mem = deckSeen().day; saveDB(); render(); break;
        case 'fold':
          foldOpen[id] = !foldOpen[id];
          buzz(5);
          render();
          break;
        case 'entry': entrySheet(id); break;
        case 'toggle-todo': toggleTodo(id); break;
        case 'edit-todo': openTodoSheet(id); break;
        case 'del-todo': deleteTodo(id); break;
        case 'push-todo': pushTodo(id); break;
        case 'toggle-done': showDone = !showDone; render(); break;
        case 'open-person': go('#/person/' + id); break;
        case 'add-person': openPersonSheet(); break;
        case 'add-commit': openCommitSheet(t.getAttribute('data-pid'), t.getAttribute('data-dir')); break;
        case 'log-for-person': openLogForPerson(id); break;
        case 'del-person': deletePerson(id); break;
        case 'add-card': openCardSheet(null); break;
        case 'edit-card': {
          var c = null;
          db.cards.forEach(function (x) { if (x.id === id) c = x; });
          if (c) openCardSheet(c);
          break;
        }
        case 'use-card': useCard(id); break;
        case 'event-to-todo': eventToTodo(id); break;
        case 'event-to-card': {
          var ev = null;
          db.events.forEach(function (x) { if (x.id === id) ev = x; });
          if (ev) openCardSheet(null, { scene: clamp(stripRefs(ev.text), 48), did: ev.text, fromEvent: ev.id });
          break;
        }
        case 'idea-to-card': {
          var iv = null;
          db.events.forEach(function (x) { if (x.id === id) iv = x; });
          if (iv) openCardSheet(null, { scene: clamp(iv.text, 60), did: '', fromEvent: iv.id });
          break;
        }
        case 'del-event': deleteEvent(id); break;
        case 'cards-mode': cardsMode = t.getAttribute('data-mode'); cardsQuery = ''; render(); break;
        case 'backup': exportBackup(); break;
        case 'sync-now': doPush(); toast('开始同步…'); break;
        case 'import': $('#importFile').click(); break;
        case 'pick-person': openPersonPick(t.getAttribute('data-name')); break;
        case 'pick-date': openDatePick(t.getAttribute('data-word')); break;
        case 'open-week': openSpine(String(t.getAttribute('data-week') || '').replace(/^w/, '')); break;

        /* ---------- 回看：一天一副牌 ---------- */
        case 'deck-close': closeSheet(); updateDeckDot(); break;
        case 'deck-close-write': closeSheet(); setTimeout(function () { focusComposer(true); }, 220); break;
        case 'deck-expand': {
          var dc = $('.deck__card');
          if (dc) dc.classList.toggle('is-open');
          break;
        }
        case 'deck-done': case 'deck-push': case 'deck-drop': case 'deck-card-used':
        case 'deck-card-open': case 'deck-person-open': case 'deck-person-write':
        case 'deck-week-save': case 'deck-skip': case 'deck-edit':
          deckRun(act, t.getAttribute('data-key'), 'r');
          break;

        /* ---------- 脊 ---------- */
        case 'spine-prev': spineShift(-1); break;
        case 'spine-next': spineShift(1); break;
        case 'spine-today': closeSheet(); setTimeout(function () { jumpToDay(dayKey(Date.now())); }, 200); break;
        case 'spine-jump': {
          var sdk = t.getAttribute('data-day');
          closeSheet();
          setTimeout(function () { jumpToDay(sdk); }, 200);
          break;
        }
      }
    });

    document.addEventListener('input', function (e) {
      var el = e.target;
      if (el.id === 'composerText') {
        draft = el.value;
        autoGrow(el);
        updateSend();
        renderParseBar();
        runHitCheck();
        saveDraftSoon();
      } else if (el.id === 'nextText') {
        nextDraft = el.value;
        saveDraftSoon();
      } else if (el.id === 'peopleSearch') {
        peopleQuery = el.value;
        if (!e.isComposing) runPeopleFilter();
      } else if (el.id === 'cardsSearch') {
        cardsQuery = el.value;
        if (!e.isComposing) runCardsFilter();
      } else if (el.id === 'globalSearch') {
        searchQuery = el.value;
        if (!e.isComposing) runSearch();
      } else if (el.id === 'personFacts' || el.id === 'personHook') {
        var p = getPerson(el.getAttribute('data-pid'));
        if (p) {
          if (el.id === 'personFacts') p.facts = el.value; else p.hook = el.value;
          saveSoon();
        }
      }
    });

    document.addEventListener('change', function (e) {
      if (e.target.id === 'cardSort') { cardSort = e.target.value; render(); }
      if (e.target.id === 'importFile') {
        var f = e.target.files && e.target.files[0];
        if (f) importBackup(f);
        e.target.value = '';
      }
    });

    document.addEventListener('keydown', function (e) {
      if (!e.target) return;
      if (e.target.id === 'composerText') {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          commitComposer();
        }
      } else if (e.target.id === 'nextText') {
        if (e.key === 'Enter' && !e.isComposing) {
          e.preventDefault();
          commitComposer();
        }
      }
    });

    /* 主屏点日期 → 脊：一天一刻，找日子用 */
    $('.title-wrap').addEventListener('click', function () {
      if (parseRoute().name === 'today') openSpine();
    });
    $('#deckDot').addEventListener('click', openDeck);
    $('#jumpBtn').addEventListener('click', function () { targetDay = ''; scrollToBottom(true); });

    $('#menuBtn').addEventListener('click', openMenu);
    $('#searchBtn').addEventListener('click', function () {
      if (parseRoute().name === 'search') { var si = $('#globalSearch'); if (si) si.focus(); }
      else go('#/search');
    });
    $('#backBtn').addEventListener('click', function () {
      if (history.length > 1) history.back();
      else go('#/today');
    });

    window.addEventListener('hashchange', function () { render(); });

    /* 长按气泡：像微信一样按住出动作。轻点也走同一张弹层，长按只是更顺手的那条路 */
    var lpTimer = 0, lpRow = null, lpX = 0, lpY = 0, lpFired = false;
    document.addEventListener('pointerdown', function (e) {
      var b = e.target.closest ? e.target.closest('[data-lp]') : null;
      if (!b) return;
      lpRow = b; lpX = e.clientX; lpY = e.clientY; lpFired = false;
      lpTimer = setTimeout(function () {
        if (!lpRow) return;
        lpFired = true;
        lpRow.classList.add('holding');
        setTimeout(function () { if (lpRow) lpRow.classList.remove('holding'); }, 160);
        try { if (navigator.vibrate) navigator.vibrate(8); } catch (err) { }
        var id = lpRow.getAttribute('data-id');
        if (lpRow.getAttribute('data-lp') === 'todo') openTodoSheet(id);
        else entrySheet(id);
      }, 480);
    }, { passive: true });
    document.addEventListener('pointermove', function (e) {
      if (!lpTimer) return;
      if (Math.abs(e.clientX - lpX) > 10 || Math.abs(e.clientY - lpY) > 10) {
        clearTimeout(lpTimer); lpTimer = 0; lpRow = null;
      }
    }, { passive: true });
    function lpEnd() { if (lpTimer) { clearTimeout(lpTimer); lpTimer = 0; } lpRow = null; }
    document.addEventListener('pointerup', lpEnd, { passive: true });
    document.addEventListener('pointercancel', lpEnd, { passive: true });
    /* 长按已经开了弹层，抬手补的那次 click 不能再开一次 */
    document.addEventListener('click', function (e) {
      if (lpFired) {
        lpFired = false;
        if (e.target.closest && e.target.closest('[data-lp]')) { e.stopPropagation(); e.preventDefault(); }
      }
    }, true);

    /* 左滑删除：只有明确横向的位移才接管，纵向照常滚动页面 */
    var swipeState = null;
    var openSwipe = null;
    var lastSwipeAt = 0;

    document.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      var row = e.target.closest ? e.target.closest('.swipe__row') : null;
      if (!row) return;
      if (e.target.closest('.todo__check')) return;  /* 勾选框不参与滑动 */
      swipeState = { row: row, x: e.clientX, y: e.clientY, dx: 0, lock: false };
    }, { passive: true });

    document.addEventListener('pointermove', function (e) {
      var s = swipeState;
      if (!s) return;
      var dx = e.clientX - s.x;
      var dy = e.clientY - s.y;
      if (!s.lock) {
        if (Math.abs(dx) < 10) return;
        if (Math.abs(dx) <= Math.abs(dy)) { swipeState = null; return; }
        s.lock = true;
        s.row.classList.add('dragging');
        if (s.row.parentElement) s.row.parentElement.classList.add('is-swiping');
      }
      s.dx = Math.min(0, dx);
      s.row.style.transform = 'translateX(' + s.dx + 'px)';
      if (e.cancelable) e.preventDefault();
    });

    function endSwipe() {
      var s = swipeState;
      swipeState = null;
      if (!s || !s.lock) return;
      lastSwipeAt = Date.now();
      s.row.classList.remove('dragging');
      s.row.classList.add('settling');
      if (s.dx >= -44 && s.row.parentElement) s.row.parentElement.classList.remove('is-swiping');
      /* 滑开就停住，等手指点「删除」。滑到位直接删太容易误伤 ——
         「删除」这两个字原来只是块装饰，点它没有任何反应。 */
      if (s.dx < -44) {
        s.row.style.transform = 'translateX(-' + (Number(s.row.getAttribute('data-swipe')) || 88) + 'px)';
        if (openSwipe && openSwipe !== s.row) closeSwipe();
        openSwipe = s.row;
        if (s.row.parentElement) s.row.parentElement.classList.add('is-swiping');
      } else {
        s.row.style.transform = '';
        if (openSwipe === s.row) openSwipe = null;
        setTimeout(function () { s.row.classList.remove('settling'); }, 240);
      }
    }

    /* 一次只开一条：开第二条就把第一条收回去 */
    function closeSwipe() {
      var r = openSwipe;
      openSwipe = null;
      if (!r) return;
      r.classList.add('settling');
      if (r.parentElement) r.parentElement.classList.remove('is-swiping');
      r.style.transform = '';
      setTimeout(function () { r.classList.remove('settling'); }, 240);
    }

    document.addEventListener('pointerup', endSwipe);
    document.addEventListener('pointercancel', endSwipe);

    /* 滑开的那一行，点一下就收回去；点别处也收回。
       点「删除」要放行，不然收回和删除会打架。
       另外：滑完手一抬，浏览器还会补一次 click（鼠标必然有，触屏也常有），
       那不是「点行收回」，是手势的余波 —— 300ms 内一律吞掉。 */
    document.addEventListener('click', function (e) {
      if (!e.target.closest) return;
      if (e.target.closest('.swipe__del') || e.target.closest('.bswipe__acts')) return;
      if (Date.now() - lastSwipeAt < 300) {
        if (e.target.closest('.bswipe__acts')) return;
        e.stopPropagation(); e.preventDefault();
        return;
      }
      var row = e.target.closest('.swipe__row');
      if (!row) {
        if (openSwipe) { if (document.contains(openSwipe)) closeSwipe(); else openSwipe = null; }
        return;
      }
      if (openSwipe && !document.contains(openSwipe)) openSwipe = null;
      if (openSwipe === row) {
        var isCheck = !!e.target.closest('.todo__check');
        closeSwipe();
        /* 勾选圈照常可用：收回去，但这一下仍然算勾选 */
        if (!isCheck) { e.stopPropagation(); e.preventDefault(); }
        return;
      }
      if (row.style.transform) { e.stopPropagation(); e.preventDefault(); }
    }, true);

    /* 回滚：行已经推出去了但用户点了撤销 */

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', onScroll);
    }
  }

  /* ================= 启动 ================= */
  function focusComposer(openKeyboard) {
    var gate = $('#authGate');
    if (gate && !gate.classList.contains('hide')) return false;
    var ta = $('#composerText');
    if (!ta) return false;
    ta.focus();
    try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (e) { }
    if (openKeyboard) {
      setTimeout(function () {
        if (window.AndroidBridge && typeof window.AndroidBridge.openKeyboard === 'function') {
          try { window.AndroidBridge.openKeyboard(); } catch (e) { }
        }
      }, 80);
    }
    return true;
  }

  /* 安卓桌面长按「记一句」会走这里；冷启动则由 ?quick=1 触发 */
  if (typeof window !== 'undefined') {
    window.DIBAO_QUICK = function () {
      var gate = $('#authGate');
      if (gate && !gate.classList.contains('hide')) return;
      var goFocus = function () { setTimeout(function () { focusComposer(true); }, 60); };
      if (parseRoute().name !== 'today') {
        go('#/today');
        setTimeout(goFocus, 120);
      } else {
        if ($('#sheetBackdrop')) { closeSheet(); setTimeout(goFocus, 240); }
        else goFocus();
      }
    };

    /* 点到期通知进来：收起弹层、回到主屏、落到最新 */
    window.DIBAO_TODAY = function () {
      if ($('#sheetBackdrop')) closeSheet();
      if (parseRoute().name !== 'today') go('#/today');
      setTimeout(function () { scrollToBottom(); }, 120);
    };
  }

  /* ---------- 开场：手写「底稿」，写完散场 ----------
   * 规则：一天只播一次（localStorage dibao.intro 记当天日期）；点一下立刻跳过；
   * 系统开了「减弱动态效果」不播；?intro=1 强制重播，?intro=0 / ?quick=1 跳过。
   * 时间线：260ms 起笔 → 2100ms 写完两个字（底 46% / 稿 54%，右下 000→100）
   *        → 停 420ms 看全字（小标和计数淡出）→ 620ms 整张淡出露出已渲染的主界面。
   * 跑在真正的 DOM 上；拿不到 SVG 几何接口（jsdom）就直接跳过，不留半截。
   */
  function introDayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }

  function playIntro() {
    var el = $('#intro');
    if (!el) return;
    var s = location.search || '';
    if (/(?:^|[?&])intro=0(?:&|$)/.test(s) || /(?:^|[?&])quick=1(?:&|$)/.test(s)) return;
    var force = /(?:^|[?&])intro=1(?:&|$)/.test(s);
    if (!force) {
      try {
        if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        if (localStorage.getItem('dibao.intro') === introDayKey()) return;
      } catch (e) { }
    }
    var b1 = $('#introB1'), b2 = $('#introB2'), pen = $('#introPen'), cnt = $('#introCount');
    if (!b1 || !b2 || !pen || !cnt) return;
    if (typeof b1.getTotalLength !== 'function') return;
    var L1 = 0, L2 = 0;
    try { L1 = b1.getTotalLength(); L2 = b2.getTotalLength(); } catch (e) { return; }
    if (!L1 || !L2) return;

    var T0 = 260, DRAW = 2100, HOLD = 420, FADE = 620, SPLIT = 0.46;
    var raf = 0, start = 0, timer = 0, over = false;
    b1.style.strokeDasharray = L1; b1.style.strokeDashoffset = L1;
    b2.style.strokeDasharray = L2; b2.style.strokeDashoffset = L2;
    try { localStorage.setItem('dibao.intro', introDayKey()); } catch (e) { }
    el.classList.add('is-on');

    function seek(ms) {
      var p = Math.max(0, Math.min(1, (ms - T0) / DRAW));
      var p1 = Math.max(0, Math.min(1, p / SPLIT));
      var p2 = Math.max(0, Math.min(1, (p - SPLIT) / (1 - SPLIT)));
      b1.style.strokeDashoffset = L1 * (1 - p1);
      b2.style.strokeDashoffset = L2 * (1 - p2);
      cnt.textContent = String(Math.round(p * 100)).replace(/^(\d)$/, '00$1').replace(/^(\d\d)$/, '0$1');
      if (p > 0 && p < 1) {
        var pt = p < SPLIT ? b1.getPointAtLength(L1 * p1) : b2.getPointAtLength(L2 * p2);
        pen.setAttribute('r', '5');
        pen.setAttribute('cx', pt.x.toFixed(1));
        pen.setAttribute('cy', pt.y.toFixed(1));
      } else {
        pen.setAttribute('r', '0');
      }
    }

    function end(fast) {
      if (over) return;
      over = true;
      if (raf) cancelAnimationFrame(raf);
      clearTimeout(timer);
      el.removeEventListener('pointerdown', skip);
      el.removeEventListener('touchstart', skip);
      el.removeEventListener('click', skip);
      el.removeEventListener('keydown', skip);
      if (fast) el.style.transitionDuration = '.18s';
      el.classList.add('is-out');
      setTimeout(function () {
        el.classList.remove('is-on', 'is-out', 'is-lift');
        el.style.transitionDuration = '';
        pen.setAttribute('r', '0');
      }, fast ? 240 : FADE + 40);
    }
    function skip() { end(true); }

    el.addEventListener('pointerdown', skip);
    el.addEventListener('touchstart', skip, { passive: true });
    el.addEventListener('click', skip);
    el.addEventListener('keydown', skip);

    function tick(now) {
      if (over) return;
      if (!start) start = now;
      var t = now - start;
      if (t < T0 + DRAW) { seek(t); raf = requestAnimationFrame(tick); return; }
      seek(T0 + DRAW);
      el.classList.add('is-lift');
      timer = setTimeout(function () { end(false); }, HOLD);
    }
    seek(0);
    raf = requestAnimationFrame(tick);
  }

  function boot() {
    var quick = /(?:^|[?&])quick=1(?:&|$)/.test(location.search);
    bindEvents();
    loadDB();
    loadDraft();
    dailySnapshot();
    if (!location.hash) history.replaceState(null, '', '#/today');
    wireAuth();
    /* 常驻输入条：草稿只在这里灌一次，之后焦点和光标归用户 */
    var ta0 = $('#composerText');
    if (ta0) { ta0.value = draft; autoGrow(ta0); }
    var n0 = $('#nextText');
    if (n0) n0.value = nextDraft;
    updateComposerUI();
    updateSend();
    renderParseBar();
    render();
    if (draft) runHitCheck();
    syncNativeReminders();
    syncNudge();
    if (quick) setTimeout(function () { focusComposer(true); }, 120);
    cloudBoot();
    playIntro();

    window.addEventListener('online', function () {
      if (hasCloud() && Cloud.signedIn()) doPush();
    });

    // 用户第一次碰屏幕就把音频解锁，到点那一声才响得出来（Web Audio 的自动播放限制）
    ['pointerdown', 'touchstart', 'keydown'].forEach(function (ev) {
      window.addEventListener(ev, unlockDing, { passive: true });
    });

    // 应用开着：每 30 秒看一眼有没有到点的事
    setInterval(checkTimedAlerts, 30000);
    checkTimedAlerts();
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') checkTimedAlerts(); });

    // 被系统回收/直接关掉时，最后保一次草稿和提醒
    window.addEventListener('pagehide', function () {
      saveDraftNow();
      syncNativeReminders();
    });

    // 回到前台时：有本地改动就补传，没有就看看云端有没有更新
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible') { saveDraftNow(); return; }
      if (!hasCloud() || !Cloud.signedIn()) return;
      if (db.meta.dirty) { doPush(); return; }
      Cloud.pull().then(function (remote) {
        if (!remote) return;
        var localRev = Number(db.meta.rev) || 0;
        if (remote.rev > localRev && !db.meta.dirty) adoptRemote(remote);
      }).catch(function () { });
    });

    /* 注册 service worker（只在 http/https 下有效，file:// 打开时会跳过） */
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && location.hostname.indexOf('appassets') < 0) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () { });
      });
    }
  }

  if (typeof document !== 'undefined') boot();

  /* 纯函数导出：给 test/core.test.js 做离线自测，浏览器里不会走到这里 */
  if (typeof module === 'object' && module.exports) {
    module.exports = {
      parseDue: parseDue,
      dueState: dueState,
      futureDueLabel: futureDueLabel,
      reminderAt: reminderAt,
      parseClock: parseClock,
      nextWeekendTs: nextWeekendTs,
      cardScore: cardScore,
      stripRefs: stripRefs,
      refsToNames: refsToNames,
      parseEntry: parseEntry,
      topWords: topWords,
      splitTerms: splitTerms,
      hl: hl,
      snip: snip,
      dayKey: dayKey,
      weekStartOf: weekStartOf,
      endOfDay: endOfDay,
      normalize: normalize
    };
  }
})();
