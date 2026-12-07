/* 债市题库 · 单页应用逻辑 */
(function () {
  'use strict';
  var DATA = window.QUESTION_DATA || [];
  var KEY = 'zzsq.v1';
  var byId = {};
  DATA.forEach(function (q) { byId[q.i] = q; });

  var SUBJECT = { 1: '中债', 2: '上清' };
  var DAY = 86400000;

  /* ---------- 状态 ---------- */
  var ST = { rec: {}, fav: {}, days: {}, exams: [], set: { theme: 'auto', fs: '16', fSubject: 0, fSource: '', fType: '', mode: 'seq', pos: {} } };
  try {
    var raw = localStorage.getItem(KEY);
    if (raw) { var o = JSON.parse(raw); ST.rec = o.rec || {}; ST.fav = o.fav || {}; ST.days = o.days || {}; ST.exams = o.exams || []; ST.set = Object.assign(ST.set, o.set || {}); }
  } catch (e) { }
  /* 套题细分已取消，清掉旧存档里的套题筛选，避免范围与实际显示不符 */
  ST.set.fSource = ''; ST.set.rSource = '';
  if (!ST.set.pos || typeof ST.set.pos !== 'object') ST.set.pos = {};
  function save() { try { localStorage.setItem(KEY, JSON.stringify(ST)); } catch (e) { toast('存储空间不足'); } }
  function today() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function dayRec() { var k = today(); if (!ST.days[k]) ST.days[k] = { n: 0, r: 0 }; return ST.days[k]; }
  function recOf(id) { if (!ST.rec[id]) ST.rec[id] = { r: 0, w: 0, st: 0, last: 0, due: 0 }; return ST.rec[id]; }

  /* ---------- DOM 助手 ---------- */
  function $(s) { return document.querySelector(s); }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function esc(s) { return (s || '').replace(/[&<>]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]; }); }

  var toastTimer;
  function toast(msg) {
    var t = $('#toast'); t.textContent = msg; t.classList.add('on');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('on'); }, 1600);
  }

  /* ---------- 主题 ---------- */
  function applyTheme() {
    var m = ST.set.theme, dark = false;
    if (m === 'dark') dark = true;
    else if (m === 'auto') dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    document.documentElement.style.setProperty('--fs', ST.set.fs + 'px');
    var meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.setAttribute('content', dark ? '#0f141b' : '#16447a');
  }

  /* ---------- 视图切换 ---------- */
  var TITLES = { practice: '刷题', recite: '背诵', wrong: '错题本', exam: '模拟考试', me: '我的', search: '搜索题库', quiz: '答题', examrun: '考试中', result: '成绩' };
  function showView(name, tab) {
    document.querySelectorAll('.view').forEach(function (v) { v.classList.remove('on'); });
    var v = document.getElementById('v-' + name);
    if (v) v.classList.add('on');
    document.querySelectorAll('nav button').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === (tab || name)); });
    $('#hTitle').textContent = TITLES[name] || '债市题库';
    window.scrollTo(0, 0);
  }

  /* ---------- 池子 ---------- */
  function pool(subject, source, type) {
    return DATA.filter(function (q) {
      if (subject && q.j !== subject) return false;
      if (source && q.s !== source) return false;
      if (type && q.t !== type) return false;
      return true;
    });
  }
  function sourcesOf(subject) {
    var set = {};
    DATA.forEach(function (q) { if (!subject || q.j === subject) set[q.s] = (set[q.s] || 0) + 1; });
    return Object.keys(set);
  }

  function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }

  /* 是否练过：答过任意一次即算 */
  function practiced(id) { var r = ST.rec[id]; return !!(r && (r.r + r.w) > 0); }

  /* 顺序模式的进度键：科目+题型 各记各的 */
  function posKey() { return ST.set.fSubject + '|' + ST.set.fType; }

  /* 随机队列：没练过的优先排前面，练过的按约 10% 比例跟在后面 */
  function buildRandomQueue(ids) {
    var fresh = [], seen = [];
    ids.forEach(function (id) { (practiced(id) ? seen : fresh).push(id); });
    fresh = shuffle(fresh);
    seen = shuffle(seen);
    if (!fresh.length) return seen;                  /* 全练过了，就整池复习 */
    var quota = Math.round(fresh.length / 9);        /* 让旧题约占 10% */
    if (quota > seen.length) quota = seen.length;
    var q = fresh.concat(seen.slice(0, quota));
    /* 新题不多了就把剩下的旧题补进来，避免一轮只有几道 */
    if (q.length < 20) {
      var rest = seen.slice(quota);
      while (q.length < Math.min(20, ids.length) && rest.length) q.push(rest.pop());
    }
    return q;
  }

  /* 顺序队列：返回 { ids, start }，start 为上次刷到的位置（0 表示从头） */
  function buildSeqQueue(ids) {
    var key = posKey(), last = ST.set.pos[key];
    if (!last) return { ids: ids, start: 0 };
    var idx = ids.indexOf(last);
    if (idx < 0) return { ids: ids, start: 0 };      /* 上次那题已不在当前范围 */
    return { ids: ids, start: idx };
  }

  function shortName(s) {
    return s.replace('中债真题2022.', '真题').replace('中债题库', '中债·').replace('上清题库', '上清·');
  }

  /* ---------- 刷题设置 ---------- */
  function renderFilters() {
    var fs = $('#fSubject'); fs.innerHTML = '';
    [[0, '全部'], [1, '中债'], [2, '上清']].forEach(function (p) {
      var b = el('button', 'chip sm' + (ST.set.fSubject === p[0] ? ' on' : ''), p[1]);
      b.onclick = function () { ST.set.fSubject = p[0]; ST.set.fSource = ''; save(); renderFilters(); };
      fs.appendChild(b);
    });
    var ft = $('#fType'); ft.innerHTML = '';
    [['', '全部题型'], ['单选', '单选'], ['多选', '多选'], ['判断', '判断']].forEach(function (p) {
      var b = el('button', 'chip sm' + (ST.set.fType === p[0] ? ' on' : ''), p[1]);
      b.onclick = function () { ST.set.fType = p[0]; save(); renderFilters(); };
      ft.appendChild(b);
    });
    document.querySelectorAll('#fMode .chip').forEach(function (b) {
      b.classList.toggle('on', b.dataset.mode === ST.set.mode);
      b.onclick = function () { ST.set.mode = b.dataset.mode; save(); renderFilters(); };
    });
    var p = pool(ST.set.fSubject, ST.set.fSource, ST.set.fType);
    var info = '当前范围共 ' + p.length + ' 题';
    if (ST.set.mode === 'seq') {
      var sq = buildSeqQueue(p.map(function (q) { return q.i; }));
      if (sq.start > 0) info = '共 ' + p.length + ' 题 · 上次刷到第 ' + (sq.start + 1) + ' 题，开始即接着刷';
    } else {
      var freshN = p.filter(function (q) { return !practiced(q.i); }).length;
      info = '共 ' + p.length + ' 题 · 未练过 ' + freshN + ' 题，随机优先出新题';
    }
    $('#poolInfo').textContent = info;
    renderToday();
  }

  function renderToday() {
    var d = ST.days[today()] || { n: 0, r: 0 };
    var due = wrongList(true).length;
    var wrong = wrongList(false, 0, true).length;
    $('#todayCard').innerHTML =
      '<h3>今日进度</h3>' +
      '<div class="stat">' +
      '<div><div class="n">' + d.n + '</div><div class="l">今日做题</div></div>' +
      '<div><div class="n">' + (d.n ? Math.round(d.r / d.n * 100) : 0) + '%</div><div class="l">今日正确率</div></div>' +
      '<div><div class="n">' + wrong + '</div><div class="l">错题本</div></div>' +
      '</div>' +
      (due > 0 ? '<p class="tiny" style="margin:10px 0 0;color:var(--accent)">有 ' + due + ' 道错题到复习时间了</p>' : '<p class="tiny" style="margin:10px 0 0">' + (d.n ? '保持节奏，继续加油' : '今天还没开始，先来 10 道热身') + '</p>');
  }

  /* ---------- 刷题会话 ---------- */
  var P = { ids: [], i: 0, sel: [], graded: false, wrongCount: 0, done: 0, right: 0, trackKey: null };

  function startPractice(ids, title, startAt, trackKey) {
    if (!ids.length) { toast('该范围没有题目'); return; }
    var s = Math.max(0, Math.min(startAt || 0, ids.length - 1));
    P = { ids: ids, i: s, sel: [], graded: false, wrongCount: 0, done: 0, right: 0, trackKey: trackKey || null };
    $('#hBadge').textContent = title || (ids.length + ' 题');
    showView('quiz', 'practice');
    renderQ();
  }

  function renderQ() {
    var q = byId[P.ids[P.i]];
    if (!q) return;
    $('#qBar').style.width = ((P.i + 1) / P.ids.length * 100) + '%';
    /* 顺序模式记住刷到哪一题，下次接着来；往回翻不倒退进度 */
    if (P.trackKey) {
      var mark = ST.set.pos[P.trackKey];
      var at = mark ? P.ids.indexOf(mark) : -1;
      if (at < 0 || P.i > at) { ST.set.pos[P.trackKey] = q.i; save(); }
    }
    var fav = ST.fav[q.i] ? '★ 已收藏' : '☆ 收藏';
    $('#btnFav').textContent = fav;
    $('#btnFav').style.color = ST.fav[q.i] ? 'var(--fav)' : '';
    $('#qMeta').innerHTML =
      '<span class="tag">' + (P.i + 1) + ' / ' + P.ids.length + '</span>' +
      '<span class="tag type">' + q.t + '</span>' +
      '<span class="tag">' + SUBJECT[q.j] + ' · ' + q.s + '</span>' +
      (q.t === '多选' ? '<span class="tag">多选需点选后提交</span>' : '');
    $('#qStem').textContent = q.q;

    var box = $('#qOpts'); box.innerHTML = '';
    var ans = q.a.split('');
    q.o.forEach(function (text, idx) {
      var k = String.fromCharCode(65 + idx);
      var b = el('button', 'opt');
      b.innerHTML = '<span class="k">' + k + '</span><span class="v">' + esc(text) + '</span>';
      if (P.graded) {
        if (ans.indexOf(k) > -1) b.classList.add('right');
        else if (P.sel.indexOf(k) > -1) b.classList.add('wrong');
        else b.classList.add('dim');
      } else if (P.sel.indexOf(k) > -1) b.classList.add('sel');
      b.onclick = function () { pick(k); };
      box.appendChild(b);
    });

    var fb = $('#qFb');
    if (P.graded) {
      var ok = sameSet(P.sel, ans);
      fb.className = 'fb ' + (ok ? 'ok' : 'no');
      fb.innerHTML = '<b>' + (ok ? '✓ 回答正确' : '✗ 回答错误') + '</b><br>正确答案：' + q.a +
        (ok ? '' : '<br>你的选择：' + (P.sel.join('') || '未作答')) +
        (q.t === '多选' ? '<br><span style="opacity:.75">多选题少选、多选均不得分</span>' : '');
      fb.classList.remove('hide');
    } else {
      fb.classList.add('hide');
    }

    $('#btnNext').textContent = P.graded ? (P.i + 1 >= P.ids.length ? '完成' : '下一题')
      : (q.t === '多选' ? '提交答案' : '下一题');
    $('#btnPrev').classList.toggle('hide', P.i === 0);
  }

  function sameSet(a, b) {
    if (a.length !== b.length) return false;
    var x = a.slice().sort().join(''), y = b.slice().sort().join('');
    return x === y;
  }

  function pick(k) {
    if (P.graded) return;
    var q = byId[P.ids[P.i]];
    if (q.t === '多选') {
      var idx = P.sel.indexOf(k);
      if (idx > -1) P.sel.splice(idx, 1); else P.sel.push(k);
      renderQ();
    } else {
      P.sel = [k];
      grade();
    }
  }

  function grade() {
    var q = byId[P.ids[P.i]];
    var ans = q.a.split('');
    var ok = sameSet(P.sel, ans);
    P.graded = true;
    var r = recOf(q.i);
    r.last = Date.now();
    if (ok) {
      r.r++; r.st = (r.st || 0) + 1;
      var gap = [1, 3, 7, 15][Math.min(r.st - 1, 3)];
      r.due = Date.now() + gap * DAY;
      P.right++;
    } else {
      r.w++; r.st = 0; r.wb = true;
      r.due = Date.now() + DAY;
      P.wrongCount++;
    }
    P.done++;
    var d = dayRec(); d.n++; if (ok) d.r++;
    save();
    renderQ();
    var fb = $('#qFb');
    if (fb) fb.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function nextQ() {
    if (!P.graded) { if (!P.sel.length) { toast('先选一个答案'); return; } grade(); return; }
    if (P.i + 1 >= P.ids.length) { finishPractice(true); return; }
    P.i++; P.sel = []; P.graded = false; renderQ(); window.scrollTo(0, 0);
  }
  function prevQ() {
    if (P.i === 0) return;
    P.i--; P.sel = []; P.graded = false; renderQ(); window.scrollTo(0, 0);
  }
  function finishPractice(natural) {
    /* 顺序模式刷完一整轮，把进度清掉，下次从第一章重新开始 */
    if (natural && P.trackKey) { delete ST.set.pos[P.trackKey]; save(); }
    var rate = P.done ? Math.round(P.right / P.done * 100) : 0;
    $('#hBadge').textContent = '已完成';
    showView('result', 'practice');
    $('#resCard').innerHTML = '<h3>本轮小结</h3>' +
      '<div class="stat" style="margin-bottom:10px">' +
      '<div><div class="n">' + P.done + '</div><div class="l">作答</div></div>' +
      '<div><div class="n">' + P.right + '</div><div class="l">答对</div></div>' +
      '<div><div class="n">' + rate + '%</div><div class="l">正确率</div></div></div>' +
      '<p class="tiny">答错的题已自动进入错题本，会在 1 天后安排复习。</p>';
    $('#resList').innerHTML = '';
    $('#btnResList').classList.add('hide');
    document.querySelectorAll('#v-result .actions').forEach(function (x) { x.remove(); });
    var acts = el('div', 'actions');
    var b1 = el('button', 'btn', '继续刷题'); b1.onclick = function () { showView('practice', 'practice'); };
    var b2 = el('button', 'btn soft', '回到首页'); b2.onclick = function () { showView('practice', 'practice'); };
    acts.appendChild(b1); acts.appendChild(b2);
    $('#resList').appendChild(acts);
  }

  /* ---------- 背诵 ---------- */
  var R = { ids: [], i: 0, shown: false };
  function renderReciteFilters() {
    var rs = $('#rSubject'); rs.innerHTML = '';
    [[0, '全部'], [1, '中债'], [2, '上清']].forEach(function (p) {
      var b = el('button', 'chip sm' + (ST.set.rSubject === p[0] ? ' on' : ''), p[1]);
      b.onclick = function () { ST.set.rSubject = p[0]; ST.set.rSource = ''; save(); renderReciteFilters(); };
      rs.appendChild(b);
    });
    $('#rPoolInfo').textContent = '当前范围共 ' + pool(ST.set.rSubject || 0, '', '').length + ' 题';
  }

  function startRecite(sub, src) {
    var ids = pool(sub, src, '').map(function (q) { return q.i; });
    if (!ids.length) { toast('该范围没有题目'); return; }
    R = { ids: shuffle(ids), i: 0, shown: false };
    $('#reciteArea').classList.remove('hide');
    renderFlash();
    $('#reciteArea').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function renderFlash() {
    var q = byId[R.ids[R.i]];
    if (!q) return;
    $('#rBar').style.width = ((R.i + 1) / R.ids.length * 100) + '%';
    var opHtml = '<div class="ansline" style="margin-top:12px">' + q.o.map(function (t, idx) {
      var k = String.fromCharCode(65 + idx);
      var hit = q.a.indexOf(k) > -1;
      return '<div style="' + (R.shown && hit ? 'color:var(--ok);font-weight:600' : '') + '">' + k + '. ' + esc(t) + '</div>';
    }).join('') + '</div>';
    $('#flashCard').innerHTML =
      '<div class="tiny" style="margin-bottom:8px">' + (R.i + 1) + ' / ' + R.ids.length + ' · ' + SUBJECT[q.j] + ' · ' + q.s + ' · ' + q.t + '</div>' +
      '<div style="font-size:calc(var(--fs) + 1px);line-height:1.8">' + esc(q.q) + '</div>' +
      '<div class="ans">' + (R.shown ? opHtml + '<div class="ansline" style="margin-top:10px"><b>答案：' + q.a + '</b></div>' : '<div class="tiny">想好了再点“显示答案”</div>') + '</div>';

    var acts = $('#rActions'); acts.innerHTML = '';
    if (!R.shown) {
      var b = el('button', 'btn', '显示答案');
      b.onclick = function () { R.shown = true; renderFlash(); };
      acts.appendChild(b);
    } else {
      var b1 = el('button', 'btn ghost', '不会');
      b1.onclick = function () { markFlash(false); };
      var b2 = el('button', 'btn', '会了');
      b2.onclick = function () { markFlash(true); };
      acts.appendChild(b1); acts.appendChild(b2);
    }
  }

  function markFlash(ok) {
    var q = byId[R.ids[R.i]];
    var r = recOf(q.i);
    r.last = Date.now();
    if (ok) { r.r++; r.st = (r.st || 0) + 1; r.due = Date.now() + [1, 3, 7, 15][Math.min(r.st - 1, 3)] * DAY; }
    else { r.w++; r.st = 0; r.wb = true; r.due = Date.now() + DAY; }
    var d = dayRec(); d.n++; if (ok) d.r++;
    save();
    if (R.i + 1 >= R.ids.length) {
      toast('本轮背诵完成');
      R.i = 0; R.shown = false;
      $('#reciteArea').classList.add('hide');
      return;
    }
    R.i++; R.shown = false; renderFlash();
  }

  /* ---------- 错题 ---------- */
  /* includeMastered=true 时连"已经答对"的也一起返回；错题本只认手动移除 */
  function wrongList(dueOnly, subject, includeMastered) {
    var out = [];
    for (var id in ST.rec) {
      var r = ST.rec[id];
      if (!r.w) continue;
      if (r.wb === false) continue;
      if (!includeMastered && r.st >= 2) continue;
      if (dueOnly && r.due > Date.now()) continue;
      var q = byId[id];
      if (!q) continue;
      if (subject && q.j !== subject) continue;
      out.push({ id: +id, due: r.due, w: r.w, st: r.st || 0 });
    }
    out.sort(function (a, b) { return a.due - b.due; });
    return out;
  }
  function masteredCount() {
    var n = 0;
    for (var id in ST.rec) { var r = ST.rec[id]; if (r.w && r.wb !== false && r.st >= 2) n++; }
    return n;
  }
  function dropWrong(id) {
    var r = ST.rec[id];
    if (!r) return;
    r.wb = false;
    save();
    renderWrong();
    renderToday();
    toast('已从错题本移除');
  }

  function renderWrong() {
    var wl = wrongList(false, ST.set.wSubject || 0, true);
    $('#wTotal').textContent = wl.length;
    $('#wDue').textContent = wrongList(true, ST.set.wSubject || 0, false).length;
    $('#wFixed').textContent = masteredCount();
    var wf = $('#wFilter'); wf.innerHTML = '';
    [[0, '全部'], [1, '中债'], [2, '上清']].forEach(function (p) {
      var b = el('button', 'chip sm' + ((ST.set.wSubject || 0) === p[0] ? ' on' : ''), p[1]);
      b.onclick = function () { ST.set.wSubject = p[0]; save(); renderWrong(); };
      wf.appendChild(b);
    });
    var list = $('#wList'); list.innerHTML = '';
    if (!wl.length) { list.innerHTML = '<p class="tiny" style="padding:10px 0">还没有错题。答错的题会自动进这里，只能手动移除；答对后仍保留，标注为已答对。</p>'; return; }
    wl.slice(0, 60).forEach(function (x, idx) {
      var q = byId[x.id];
      var item = el('div', 'item');
      var overdue = x.due <= Date.now();
      var fixed = x.st >= 2;
      item.innerHTML = '<div class="no">' + (idx + 1) + '</div><div class="txt">' +
        '<div>' + esc(q.q.length > 80 ? q.q.slice(0, 80) + '…' : q.q) + '</div>' +
        '<div class="tiny" style="margin-top:4px">' + SUBJECT[q.j] + ' · ' + q.s + ' · 错 ' + x.w + ' 次 · ' +
        (fixed
          ? '<span style="color:var(--ok);font-weight:600">已答对 ' + x.st + ' 次</span>'
          : (overdue ? '该复习了' : '已排复习')) +
        '</div></div>';
      var del = el('button', 'chip sm', '移除');
      del.style.alignSelf = 'center';
      del.onclick = function (ev) {
        ev.stopPropagation();
        if (!confirm('把这题从错题本移除？')) return;
        dropWrong(x.id);
      };
      item.appendChild(del);
      item.onclick = function () { startPractice([x.id], '错题'); };
      list.appendChild(item);
    });
    if (wl.length > 60) list.appendChild(el('p', 'tiny', '仅显示前 60 条，共 ' + wl.length + ' 条'));
  }

  /* ---------- 考试 ---------- */
  var E = null, etimer = null;
  var PRESETS = [
    { k: 'quick', name: '快速小测 20 题', n: 20, min: 20 },
    { k: 'std', name: '标准卷 60 题', n: 60, min: 60 },
    { k: 'full', name: '全套 100 题', n: 100, min: 100 }
  ];
  function renderExam() {
    var es = $('#eSubject'); es.innerHTML = '';
    [[0, '中债+上清'], [1, '中债'], [2, '上清']].forEach(function (p) {
      var b = el('button', 'chip sm' + ((ST.set.eSubject || 0) === p[0] ? ' on' : ''), p[1]);
      b.onclick = function () { ST.set.eSubject = p[0]; save(); renderExam(); };
      es.appendChild(b);
    });
    var ep = $('#ePreset'); ep.innerHTML = '';
    PRESETS.forEach(function (p) {
      var b = el('button', 'chip sm' + ((ST.set.ePreset || 'std') === p.k ? ' on' : ''), p.name);
      b.onclick = function () { ST.set.ePreset = p.k; save(); renderExam(); };
      ep.appendChild(b);
    });
    var cfg = PRESETS.filter(function (p) { return p.k === (ST.set.ePreset || 'std'); })[0];
    var p2 = pool(ST.set.eSubject || 0, '', '');
    $('#eInfo').textContent = '范围 ' + p2.length + ' 题，将抽取 ' + Math.min(cfg.n, p2.length) + ' 题，限时 ' + cfg.min + ' 分钟';
    var hist = $('#examHistory');
    if (!ST.exams.length) { hist.innerHTML = '<h3>历史成绩</h3><p class="tiny">还没有考试记录</p>'; return; }
    hist.innerHTML = '<h3>历史成绩</h3>' + ST.exams.slice(-6).reverse().map(function (e) {
      var d = new Date(e.ts);
      return '<div class="item"><div class="txt">' + d.getMonth() + 1 + '月' + d.getDate() + '日 ' + (e.subject || '') +
        '<div class="tiny">' + e.total + ' 题 · 用时 ' + e.used + ' 分 · 正确率 ' + e.rate + '%</div></div>' +
        '<div style="font-weight:700;color:' + (e.rate >= 60 ? 'var(--ok)' : 'var(--bad)') + '">' + e.score + '</div></div>';
    }).join('');
  }

  function startExam() {
    var sub = ST.set.eSubject || 0;
    var cfg = PRESETS.filter(function (p) { return p.k === (ST.set.ePreset || 'std'); })[0];
    var p1 = pool(sub, '', '');
    if (p1.length < 5) { toast('题量太少'); return; }
    var n = Math.min(cfg.n, p1.length);
    // 按题型配比抽题：单选 55% 多选 25% 判断 20%
    var ratio = { '单选': 0.55, '多选': 0.25, '判断': 0.2 };
    var picked = [];
    ['单选', '多选', '判断'].forEach(function (t) {
      var bucket = p1.filter(function (q) { return q.t === t; });
      var want = Math.round(n * ratio[t]);
      picked = picked.concat(shuffle(bucket.slice()).slice(0, Math.min(want, bucket.length)));
    });
    if (picked.length < n) {
      var rest = shuffle(p1.filter(function (q) { return picked.indexOf(q) < 0; }));
      picked = picked.concat(rest.slice(0, n - picked.length));
    }
    E = { ids: picked.slice(0, n).map(function (q) { return q.i; }), i: 0, ans: {}, end: Date.now() + cfg.min * 60000, min: cfg.min, started: Date.now(), subject: sub === 1 ? '中债' : sub === 2 ? '上清' : '全部' };
    $('#hBadge').textContent = '限时 ' + cfg.min + ' 分钟';
    showView('examrun', 'exam');
    renderExamQ();
    clearInterval(etimer);
    etimer = setInterval(tickExam, 1000);
    tickExam();
  }
  function tickExam() {
    if (!E) return;
    var left = Math.max(0, E.end - Date.now());
    var m = Math.floor(left / 60000), s = Math.floor(left % 60000 / 1000);
    $('#eTimer').textContent = (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
    if (left <= 0) { clearInterval(etimer); toast('时间到，自动交卷'); submitExam(); }
  }
  function renderExamQ() {
    var q = byId[E.ids[E.i]];
    $('#eIdx').textContent = (E.i + 1) + ' / ' + E.ids.length + ' · ' + q.t;
    $('#eStem').textContent = q.q;
    var box = $('#eOpts'); box.innerHTML = '';
    var cur = E.ans[q.i] || [];
    q.o.forEach(function (text, idx) {
      var k = String.fromCharCode(65 + idx);
      var b = el('button', 'opt' + (cur.indexOf(k) > -1 ? ' sel' : ''));
      b.innerHTML = '<span class="k">' + k + '</span><span class="v">' + esc(text) + '</span>';
      b.onclick = function () {
        var arr = E.ans[q.i] || [];
        if (q.t === '多选') {
          var i2 = arr.indexOf(k);
          if (i2 > -1) arr.splice(i2, 1); else arr.push(k);
        } else { arr = [k]; }
        E.ans[q.i] = arr;
        renderExamQ();
      };
      box.appendChild(b);
    });
    $('#eNext').textContent = E.i + 1 >= E.ids.length ? '最后一题' : '下一题';
    $('#ePrev').classList.toggle('hide', E.i === 0);
  }
  function submitExam() {
    clearInterval(etimer);
    var right = 0, byType = {};
    E.ids.forEach(function (id) {
      var q = byId[id], mine = (E.ans[id] || []).slice().sort().join('');
      var ok = mine === q.a.split('').sort().join('');
      if (ok) right++;
      byType[q.t] = byType[q.t] || { n: 0, r: 0 };
      byType[q.t].n++; if (ok) byType[q.t].r++;
      var r = recOf(id); r.last = Date.now();
      if (ok) { r.r++; r.st = (r.st || 0) + 1; r.due = Date.now() + [1, 3, 7, 15][Math.min(r.st - 1, 3)] * DAY; }
      else { r.w++; r.st = 0; r.wb = true; r.due = Date.now() + DAY; }
    });
    var total = E.ids.length;
    var rate = Math.round(right / total * 100);
    var score = Math.round(right / total * 100);
    var used = Math.max(1, Math.round((Date.now() - E.started) / 60000));
    var d = dayRec(); d.n += total; d.r += right;
    ST.exams.push({ ts: Date.now(), total: total, right: right, rate: rate, score: score, used: used, subject: E.subject });
    save();
    showView('result', 'exam');
    $('#resCard').innerHTML = '<h3>考试成绩</h3>' +
      '<div style="text-align:center;padding:8px 0 14px"><div style="font-size:44px;font-weight:800;line-height:1.1;color:' + (rate >= 60 ? 'var(--ok)' : 'var(--bad)') + '">' + score + '</div>' +
      '<div class="tiny">得分（满分 100）</div></div>' +
      '<div class="stat">' +
      '<div><div class="n">' + right + '/' + total + '</div><div class="l">答对</div></div>' +
      '<div><div class="n">' + used + '′</div><div class="l">用时</div></div>' +
      '<div><div class="n" style="font-size:16px;padding-top:3px">' + E.subject + '</div><div class="l">范围</div></div>' +
      '</div>' +
      '<div style="margin-top:12px">' + Object.keys(byType).map(function (t) {
        var b = byType[t];
        return '<div class="bar"><div class="nm">' + t + '</div><div class="tr"><i style="width:' + Math.round(b.r / b.n * 100) + '%"></i></div><div class="pc">' + b.r + '/' + b.n + '</div></div>';
      }).join('') + '</div>';
    var list = $('#resList'); list.innerHTML = '';
    $('#btnResList').classList.remove('hide');
    var wrongIds = E.ids.filter(function (id) {
      var q = byId[id], mine = (E.ans[id] || []).slice().sort().join('');
      return mine !== q.a.split('').sort().join('');
    });
    if (wrongIds.length) {
      list.appendChild(el('h3', 'tiny', '错题回顾（' + wrongIds.length + ' 题，已自动进入错题本）'));
      wrongIds.forEach(function (id) {
        var q = byId[id];
        var card = el('div', 'card');
        card.innerHTML = '<div class="tiny">' + q.t + ' · ' + SUBJECT[q.j] + ' · ' + q.s + '</div>' +
          '<div style="margin:6px 0">' + esc(q.q) + '</div>' +
          q.o.map(function (t, idx) {
            var k = String.fromCharCode(65 + idx);
            var isA = q.a.indexOf(k) > -1, isMine = (E.ans[id] || []).indexOf(k) > -1;
            return '<div class="ansline" style="' + (isA ? 'color:var(--ok);font-weight:600' : (isMine ? 'color:var(--bad);text-decoration:line-through' : 'color:var(--sub)')) + '">' + k + '. ' + esc(t) + '</div>';
          }).join('') +
          '<div class="tiny" style="margin-top:6px">正确答案 ' + q.a + ' · 你选 ' + ((E.ans[id] || []).join('') || '未答') + '</div>';
        list.appendChild(card);
      });
    } else {
      list.appendChild(el('p', 'tiny', '全对，漂亮。'));
    }
    var acts = el('div', 'actions');
    var b1 = el('button', 'btn', '再来一次'); b1.onclick = function () { showView('exam', 'exam'); };
    acts.appendChild(b1);
    list.appendChild(acts);
    $('#hBadge').textContent = '已完成';
    E = null;
  }

  /* ---------- 我的 ---------- */
  function renderMe() {
    var done = 0, right = 0;
    for (var id in ST.rec) { done += ST.rec[id].r + ST.rec[id].w; right += ST.rec[id].r; }
    $('#mDone').textContent = done;
    $('#mAcc').textContent = (done ? Math.round(right / done * 100) : 0) + '%';
    $('#mDays').textContent = streakDays();
    $('#mTotal').textContent = DATA.length;

    var bars = [[1, '中债'], [2, '上清']].map(function (p) {
      var qs = DATA.filter(function (q) { return q.j === p[0]; });
      var master = qs.filter(function (q) { var r = ST.rec[q.i]; return r && r.w && r.st >= 2; }).length;
      var pct = Math.round(master / qs.length * 100);
      return '<div class="bar"><div class="nm">' + p[1] + '</div>' +
        '<div class="tr"><i style="width:' + pct + '%"></i></div><div class="pc">' + pct + '%</div></div>';
    });
    $('#mBars').innerHTML = bars.join('');

    var wk = '';
    for (var i6 = 6; i6 >= 0; i6--) {
      var dd = new Date(Date.now() - i6 * DAY);
      var k = dd.getFullYear() + '-' + pad(dd.getMonth() + 1) + '-' + pad(dd.getDate());
      var v = ST.days[k] || { n: 0, r: 0 };
      var maxN = 60;
      var h = Math.max(3, Math.min(100, v.n / maxN * 100));
      wk += '<div style="display:flex;flex-direction:column;align-items:center;gap:4px;flex:1">' +
        '<div style="font-size:10px;color:var(--sub)">' + (v.n || '') + '</div>' +
        '<div style="height:' + h + 'px;width:60%;background:' + (v.n ? 'var(--primary)' : 'var(--line)') + ';border-radius:4px"></div>' +
        '<div style="font-size:10px;color:var(--sub)">' + (dd.getMonth() + 1) + '/' + dd.getDate() + '</div></div>';
    }
    $('#mWeek').innerHTML = '<div style="display:flex;gap:4px;align-items:flex-end;height:120px">' + wk + '</div>';

    var th = $('#mTheme'); th.innerHTML = '';
    [['auto', '跟随系统'], ['light', '浅色'], ['dark', '深色']].forEach(function (p) {
      var b = el('button', 'chip sm' + (ST.set.theme === p[0] ? ' on' : ''), p[1]);
      b.onclick = function () { ST.set.theme = p[0]; save(); applyTheme(); renderMe(); };
      th.appendChild(b);
    });
    var sz = $('#mSize'); sz.innerHTML = '';
    [['15', '小字'], ['16', '标准'], ['18', '大字']].forEach(function (p) {
      var b = el('button', 'chip sm' + (ST.set.fs === p[0] ? ' on' : ''), p[1]);
      b.onclick = function () { ST.set.fs = p[0]; save(); applyTheme(); renderMe(); };
      sz.appendChild(b);
    });

    var cnt = {};
    DATA.forEach(function (q) { cnt[q.s] = (cnt[q.s] || 0) + 1; });
    $('#mSrcs').innerHTML = Object.keys(cnt).map(function (s) { return s + ' ' + cnt[s] + ' 题'; }).join(' · ');

    var bd = window.BUILD || { v: '未标注', t: '--' };
    $('#mVer').innerHTML = '当前版本 <b>' + bd.v + '</b><br>上传时间 ' + bd.t +
      '<br><span id="mVerTip" style="color:var(--sub)">正在核对线上最新版…</span>';
    checkLatest();
  }

  function checkLatest() {
    fetch('./version.js?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.text(); }).then(function (txt) {
      var mv = /v:\s*'([^']+)'/.exec(txt), mt = /t:\s*'([^']+)'/.exec(txt);
      var tip = document.getElementById('mVerTip');
      if (!tip) return;
      if (mv && window.BUILD && mv[1] !== window.BUILD.v) {
        tip.style.color = 'var(--accent)';
        tip.textContent = '线上已有新版 ' + mv[1] + '（' + (mt ? mt[1] : '') + '），下拉刷新即可更新';
      } else {
        tip.style.color = 'var(--ok)';
        tip.textContent = '已是最新版本';
      }
    }).catch(function () {
      var tip = document.getElementById('mVerTip');
      if (tip) tip.textContent = '离线状态，无法核对线上版本';
    });
  }

  function streakDays() {
    var n = 0, d = new Date();
    for (; ;) {
      var k = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
      if (ST.days[k] && ST.days[k].n > 0) { n++; d = new Date(d.getTime() - DAY); }
      else break;
      if (n > 999) break;
    }
    return n;
  }

  /* ---------- 搜索 ---------- */
  function doSearch() {
    var kw = ($('#sInput').value || '').trim();
    var list = $('#sList'); list.innerHTML = '';
    if (!kw) return;
    var res = DATA.filter(function (q) { return q.q.indexOf(kw) > -1 || q.o.join(' ').indexOf(kw) > -1; }).slice(0, 60);
    $('#sResult').innerHTML = '<span class="tiny">找到 ' + res.length + ' 题</span>';
    if (!res.length) { list.innerHTML = '<p class="tiny">没有匹配的题目，换个关键词试试</p>'; return; }
    res.forEach(function (q) {
      var card = el('div', 'card');
      card.innerHTML = '<div class="tiny">' + q.t + ' · ' + SUBJECT[q.j] + ' · ' + q.s + '</div>' +
        '<div style="margin:6px 0">' + esc(q.q) + '</div>' +
        q.o.map(function (t, idx) {
          var k = String.fromCharCode(65 + idx);
          return '<div class="ansline" style="' + (q.a.indexOf(k) > -1 ? 'color:var(--ok);font-weight:600' : 'color:var(--sub)') + '">' + k + '. ' + esc(t) + '</div>';
        }).join('');
      card.onclick = function () { startPractice([q.i], '搜索结果'); };
      list.appendChild(card);
    });
  }

  /* ---------- 答题卡 ---------- */
  function openSheet() {
    if (!E) return;
    var html = '<h3 style="margin:0 0 12px;font-size:15px">答题卡 · 已答 ' + Object.keys(E.ans).filter(function (k) { return E.ans[k] && E.ans[k].length; }).length + '/' + E.ids.length + '</h3><div class="sheet">';
    E.ids.forEach(function (id, idx) {
      var done = E.ans[id] && E.ans[id].length;
      html += '<b class="' + (done ? 'done' : '') + (idx === E.i ? ' cur' : '') + '" data-i="' + idx + '">' + (idx + 1) + '</b>';
    });
    html += '</div>';
    $('#sheetBox').innerHTML = html;
    $('#sheetBox').classList.add('on');
    $('#sheetMask').classList.add('on');
    $('#sheetBox').querySelectorAll('b').forEach(function (b) {
      b.onclick = function () { E.i = +b.dataset.i; closeSheet(); renderExamQ(); window.scrollTo(0, 0); };
    });
  }
  function closeSheet() { $('#sheetBox').classList.remove('on'); $('#sheetMask').classList.remove('on'); }

  /* ---------- 导出导入 ---------- */
  function exportData() {
    var blob = new Blob([JSON.stringify(ST)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '债市题库进度-' + today() + '.json';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    toast('已导出');
  }

  /* ---------- 事件绑定 ---------- */
  function bind() {
    document.querySelectorAll('nav button').forEach(function (b) {
      b.onclick = function () {
        var t = b.dataset.tab;
        showView(t, t);
        if (t === 'practice') renderFilters();
        if (t === 'recite') renderReciteFilters();
        if (t === 'wrong') renderWrong();
        if (t === 'exam') renderExam();
        if (t === 'me') renderMe();
        $('#hBadge').textContent = '';
      };
    });
    $('#hRight').onclick = function () { showView('search', ''); $('#sInput').focus(); };
    $('#sInput').oninput = doSearch;

    $('#btnStart').onclick = function () {
      var raw = pool(ST.set.fSubject, ST.set.fSource, ST.set.fType).map(function (q) { return q.i; });
      if (!raw.length) { toast('该范围没有题目'); return; }
      if (ST.set.mode === 'rand') {
        var rq = buildRandomQueue(raw);
        var freshN = rq.filter(function (id) { return !practiced(id); }).length;
        startPractice(rq, '随机 ' + rq.length + ' 题 · 新 ' + freshN);
      } else {
        var sq = buildSeqQueue(raw);
        var left = sq.ids.length - sq.start;
        startPractice(sq.ids, sq.start > 0 ? '顺序 · 剩 ' + left + ' 题' : '顺序 ' + sq.ids.length + ' 题', sq.start, posKey());
      }
    };
    $('#btnNext').onclick = nextQ;
    $('#btnPrev').onclick = prevQ;
    $('#btnExit').onclick = function () { finishPractice(); };
    $('#btnFav').onclick = function () {
      var id = P.ids[P.i];
      if (ST.fav[id]) delete ST.fav[id]; else ST.fav[id] = 1;
      save(); renderQ(); toast(ST.fav[id] ? '已收藏' : '已取消收藏');
    };

    $('#btnRecite').onclick = function () { startRecite(ST.set.rSubject || 0, ST.set.rSource || ''); };

    $('#btnWReview').onclick = function () {
      var ids = wrongList(true, ST.set.wSubject || 0).map(function (x) { return x.id; });
      if (!ids.length) { toast('暂无到期错题'); return; }
      startPractice(ids, '待复习 ' + ids.length + ' 题');
    };
    $('#btnWAll').onclick = function () {
      var ids = wrongList(false, ST.set.wSubject || 0, true).map(function (x) { return x.id; });
      if (!ids.length) { toast('错题本是空的'); return; }
      startPractice(shuffle(ids), '错题 ' + ids.length + ' 题');
    };

    $('#btnExamStart').onclick = startExam;
    $('#ePrev').onclick = function () { if (E && E.i > 0) { E.i--; renderExamQ(); window.scrollTo(0, 0); } };
    $('#eNext').onclick = function () { if (E && E.i + 1 < E.ids.length) { E.i++; renderExamQ(); window.scrollTo(0, 0); } else toast('已经是最后一题'); };
    $('#eSubmit').onclick = function () {
      if (!E) return;
      var un = E.ids.filter(function (id) { return !(E.ans[id] && E.ans[id].length); }).length;
      if (un > 0 && !confirm('还有 ' + un + ' 题未作答，确定交卷吗？')) return;
      submitExam();
    };
    $('#btnSheet').onclick = openSheet;
    $('#sheetMask').onclick = closeSheet;
    $('#btnResList').onclick = function () { $('#resList').scrollIntoView({ behavior: 'smooth' }); };

    $('#btnExport').onclick = exportData;
    $('#btnImport').onclick = function () { $('#fileImport').click(); };
    $('#fileImport').onchange = function (e) {
      var f = e.target.files[0]; if (!f) return;
      var fr = new FileReader();
      fr.onload = function () {
        try {
          var o = JSON.parse(fr.result);
          if (!o || typeof o !== 'object') throw 0;
          if (o.rec) ST.rec = o.rec;
          if (o.fav) ST.fav = o.fav;
          if (o.days) ST.days = o.days;
          if (o.exams) ST.exams = o.exams;
          save(); toast('导入成功'); renderMe(); renderFilters();
        } catch (err) { toast('文件格式不对'); }
      };
      fr.readAsText(f);
      e.target.value = '';
    };
    $('#btnReset').onclick = function () {
      if (!confirm('将清空所有做题记录、错题和收藏，确定？')) return;
      ST.rec = {}; ST.fav = {}; ST.days = {}; ST.exams = [];
      save(); toast('已清空'); renderMe();
    };

    // 左右滑动手势
    var sx = 0, sy = 0, tracking = false;
    document.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) return;
      if (!$('#v-quiz').classList.contains('on')) return;
      sx = e.touches[0].clientX; sy = e.touches[0].clientY; tracking = true;
    }, { passive: true });
    document.addEventListener('touchend', function (e) {
      if (!tracking) return; tracking = false;
      var t = e.changedTouches[0];
      var dx = t.clientX - sx, dy = t.clientY - sy;
      if (Math.abs(dx) > 70 && Math.abs(dy) < 50) {
        if (dx < 0) nextQ(); else prevQ();
      }
    }, { passive: true });

    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () {
      if (ST.set.theme === 'auto') applyTheme();
    });
  }

  /* ---------- 启动 ---------- */
  applyTheme();
  bind();
  renderFilters();
  renderReciteFilters();
  renderExam();
  renderMe();
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(function (reg) {
        /* 每次打开都主动检查一次是否有新版 */
        reg.update().catch(function () { });
      }).catch(function () { });
    });
  }
})();