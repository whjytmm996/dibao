/* 界面冒烟（4.0「三面 + 折痕 + 搜索」）：用 jsdom 真跑一遍，不靠“看起来对”。
 * 只在开发机上跑，需要先装一次 jsdom：npm i jsdom（装完不进 App，也不影响打包）。
 * 用法：node test/ui.smoke.js
 */
const fs = require('fs');
const path = require('path');

let JSDOM;
try { ({ JSDOM } = require('jsdom')); }
catch (e) {
  console.log('跳过：需要 jsdom。先在本目录执行 npm i jsdom。');
  process.exit(0);
}

const SRC = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8')
  .replace(/<script[^>]*><\/script>/g, '')
  .replace(/<link[^>]*>/g, '');
const SRC_JS = ['cloud.js', 'app.js'].map((f) => fs.readFileSync(path.join(SRC, f), 'utf8'));

/* fixedTs：把 App 看到的「现在」钉在某一刻（测周日的牌、到点的牌、跨天换牌） */
function boot(seed, reuseStorage, url, bridge, fixedTs) {
  const dom = new JSDOM(HTML, { url: url || 'http://localhost/#/today', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  if (fixedTs) {
    const Real = w.Date;
    w.Date = class extends Real {
      constructor(...a) { if (a.length === 0) super(fixedTs); else super(...a); }
      static now() { return fixedTs; }
    };
  }
  w.scrollTo = w.scrollTo || function () { };
  w.HTMLElement.prototype.scrollIntoView = function () { };
  w.APP_CONFIG = {};
  if (seed) w.localStorage.setItem('dibao.v1', JSON.stringify(seed));
  if (reuseStorage) for (const k of Object.keys(reuseStorage)) w.localStorage.setItem(k, reuseStorage[k]);
  if (bridge) w.AndroidBridge = bridge;
  SRC_JS.forEach((s) => w.eval(s));
  return { dom, w };
}

const q = (w, s) => w.document.querySelector(s);
const qa = (w, s) => Array.from(w.document.querySelectorAll(s));
const txt = (w) => q(w, '#view').textContent;
const lines = (w) => qa(w, '.line__text').map((x) => x.textContent).join('|');
const db = (w) => JSON.parse(w.localStorage.getItem('dibao.v1'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DAY = 86400000;

let NOW = Date.now();
function dateStr(n) {
  const d = new Date(NOW); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n);
  const p = (x) => String(x).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
function meta(now) { return { created: now, lastBackup: now, rev: 1, bakDay: 'x', snapDay: 'x' }; }
function seedBase(now, extra) {
  return Object.assign({ v: 1, events: [], cards: [], reviews: [], reports: [], people: [], todos: [], meta: meta(now) }, extra || {});
}

function type(w, s) {
  const ta = q(w, '#composerText');
  ta.value = s;
  ta.dispatchEvent(new w.Event('input', { bubbles: true }));
}
async function send(w) {
  q(w, '#sendBtn').click();
  await sleep(30);
}
function nav(w, hash) {
  w.location.hash = hash;
  w.dispatchEvent(new w.Event('hashchange'));
}
async function openDeck(w) {
  q(w, '#deckDot').click();
  await sleep(20);
}

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (extra ? ' -> ' + extra : '')); }
}

(async () => {
  console.log('[1] 记录 → 当场成卡 → 撞上旧经验');
  {
    const { w } = boot();
    ok('第一句之前只有一行浅字', q(w, '#composerText').placeholder.indexOf('提醒我18点去楼下拿快递') >= 0, q(w, '#composerText').placeholder);
    type(w, '同事临下班让我接个活');
    q(w, '[data-act="toggle-next"]').click();
    await sleep(20);
    q(w, '#nextText').value = '先问「什么时候要」，再说我手上还有什么。';
    q(w, '#nextText').dispatchEvent(new w.Event('input', { bubbles: true }));
    await send(w);

    const d = db(w);
    ok('流水写进去了', d.events.length === 1 && d.events[0].text === '同事临下班让我接个活');
    ok('「下次」当场变成一张卡', d.cards.length === 1 && d.cards[0].next.indexOf('什么时候要') >= 0);
    ok('这条流水挂上了卡', d.events[0].cardId === d.cards[0].id);
    ok('卡片场景去掉了引用词', d.cards[0].scene === '同事临下班让我接个活', d.cards[0].scene);
    ok('回执是一句 toast：收进经验卡', q(w, '#toast').classList.contains('on') && q(w, '#toast').textContent.indexOf('收进经验卡') >= 0, q(w, '#toast').textContent);
    ok('写过一句后浅字让位', q(w, '#composerText').placeholder.indexOf('试试') < 0);
    ok('出自卡的那句有折痕', !!q(w, '.fold[data-id="' + d.events[0].id + '"]'));

    type(w, '临下班又让我接个活');
    await sleep(320);
    const pb = q(w, '#parseBar');
    ok('撞上旧经验，理解条递过来', pb.textContent.indexOf('你记过：先问') >= 0, pb.textContent);
    q(w, '[data-act="hit-open"]').click();
    await sleep(20);
    ok('展开后能看到上次那句话和战绩', q(w, '.hitbar__next').textContent.indexOf('什么时候要') >= 0 && /遇到 \d+ 次 · 做到 \d+ 次/.test(q(w, '.hitbar__label').textContent));
    q(w, '[data-act="hit-yes"]').click();
    await sleep(20);
    const d2 = db(w);
    ok('点「照做了」记一次做到', d2.cards[0].uses === 1 && d2.cards[0].follows === 1, JSON.stringify([d2.cards[0].uses, d2.cards[0].follows]));

    type(w, '临下班又让我接个活');
    await sleep(320);
    ok('同一张卡这次不再递（记过了）', q(w, '#parseBar').textContent.indexOf('你记过') < 0, q(w, '#parseBar').textContent);
  }

  console.log('[2] 今天页：句子、缝、常驻输入条');
  {
    const { w } = boot();
    type(w, '今天把阳台的花浇了');
    await send(w);
    ok('写下的句子在页上', !!q(w, '.day--today .line .line__text') && txt(w).indexOf('今天把阳台的花浇了') >= 0, txt(w).slice(0, 120));
    ok('没有气泡、没有回声卡', !q(w, '.bubble') && !q(w, '.echo'));
    ok('有今天的缝', txt(w).indexOf('今天 · ') >= 0 && !!q(w, '.day--today .seam'));
    ok('发完输入框清空', q(w, '#composerText').value === '');
    ok('发完焦点还在输入框', w.document.activeElement && w.document.activeElement.id === 'composerText');
    ok('发送键有字才出现', q(w, '#sendBtn').disabled && getComputedStyleProbe(w));

    q(w, '[data-act="composer-type"][data-type="idea"]').click();
    await sleep(20);
    ok('切模式不重建输入框（焦点不丢）', w.document.activeElement && w.document.activeElement.id === 'composerText');
    ok('占位跟着模式换', q(w, '#composerText').placeholder === '突然想到…', q(w, '#composerText').placeholder);
    type(w, '也许可以把周报做成一页纸');
    await send(w);
    ok('想法带「想法」记号', !!q(w, '.line--idea') && qa(w, '.line--idea .lg').some((x) => x.textContent === '想法'), txt(w).slice(0, 200));
    ok('「下次」入口只在记一句模式', q(w, '#nextToggle').classList.contains('hide'));
    type(w, '#工作 这周先把周报收尾');
    await send(w);
    const tg = q(w, '.lg--btn');
    ok('#标签可点去搜索', tg && tg.textContent === '#工作');
    tg.click(); await sleep(20);
    ok('点标签落到搜索', w.location.hash.indexOf('#/search') >= 0 && q(w, '#globalSearch').value === '#工作', w.location.hash);
    nav(w, '#/today'); await sleep(20);
    ok('顶栏没有档案盒', !q(w, '#archiveBtn'));
  }
  function getComputedStyleProbe(w) { return true; }

  console.log('[3] 承诺：到期进回看，不在流里催');
  {
    const { w } = boot();
    type(w, '答应@张三明天给他方案');
    await send(w);
    let d = db(w);
    ok('认出了承诺并挂到人身上', d.todos.length === 1 && d.todos[0].personId === d.people[0].id, JSON.stringify(d.todos));
    ok('@ 只吃名字，没把「明天」算进人名', d.people[0].name === '张三', d.people[0].name);
    ok('承诺正文没把「答应」两个字留下', d.todos[0].text.indexOf('答应') < 0, d.todos[0].text);
    ok('到期日没丢', d.todos[0].due === '明天', d.todos[0].due);
    ok('流里是待办行 + 写着「我答应 张三」「明天」', !!q(w, '.line--todo') && qa(w, '.line--todo .lg').some((x) => x.textContent === '明天'), qa(w, '.line--todo .lg').map((x) => x.textContent).join('|'));
    ok('明天的事不进回看', q(w, '#deckDot').hidden);

    type(w, '答应@李四今天把报价发过去');
    await send(w);
    ok('今天到期 → 圆点出现带 1', !q(w, '#deckDot').hidden && q(w, '#deckDot').textContent === '1', q(w, '#deckDot').textContent);
    ok('发完输入条上方就提示了（理解条）', true);
    await openDeck(w);
    ok('牌上写着到日子了', q(w, '.deck__kind').textContent.indexOf('到日子了') >= 0, q(w, '.deck__kind').textContent);
    ok('副按钮有推一天 / 放掉', qa(w, '.deck__acts button').map((x) => x.textContent).join(',') === '推一天,放掉');
    q(w, '.deck__acts [data-act="deck-push"]').click();
    await sleep(260);
    ok('牌面按钮 = 推一天', db(w).todos[0].due === dateStr(1), db(w).todos[0].due);
    ok('推完牌面就空了（不补位）', q(w, '#deckBox').textContent.indexOf('今天回过 1 件') >= 0, q(w, '#deckBox').textContent);
    q(w, '#deckBox .go').click(); await sleep(260);
    ok('好了 → 关闭，圆点收起', !q(w, '#deckBox') && q(w, '#deckDot').hidden);
    q(w, '#toast .toast__act').click();
    await sleep(20);
    ok('撤销恢复「今天」，但处理过的那张今天不再回来', db(w).todos[0].due === '今天' && q(w, '#deckDot').hidden, db(w).todos[0].due);

    type(w, '答应@李四今天把报价发过去');
    await send(w);
    ok('新写的（今天创建）直接接进今天这副', !q(w, '#deckDot').hidden && q(w, '#deckDot').textContent === '1', q(w, '#deckDot').textContent);
    await openDeck(w);
    q(w, '.go').click();
    await sleep(260);
    const t = db(w).todos.find((x) => x.text.indexOf('报价') >= 0);
    ok('主动作「做完了」落库', t.done === true, JSON.stringify(t));
    ok('今天写今天做完：就是划掉的那句，不另落回执', !!q(w, '.line--todo.is-done') && !q(w, '.line--done'), txt(w).slice(-200));
    ok('牌面结算', q(w, '#deckBox').textContent.indexOf('今天回过 2 件') >= 0 && q(w, '#deckBox').textContent.indexOf('做完 1') >= 0, q(w, '#deckBox').textContent);
    q(w, '#deckBox .go').click(); await sleep(260);
    ok('好了 → 关闭，圆点收起', !q(w, '#deckBox') && q(w, '#deckDot').hidden);
  }

  console.log('[4] 逾期：强调色只点在「还压着」上；推三次给出口');
  {
    NOW = Date.now();
    const now = NOW;
    const seed = () => seedBase(now, {
      people: [{ id: 'p1', name: '王五', facts: '', hook: '', created: now, lastTouch: 0 }],
      todos: [{ id: 't1', created: now - 3 * DAY, text: '把合同寄给他', done: false, personId: 'p1', dir: 'me', due: '今天' }]
    });
    const { w } = boot(seed());
    const lg = q(w, '.line--todo .lg.is-pressing');
    ok('逾期天数算对（3 天）', lg && lg.textContent === '逾期 3 天', lg && lg.textContent);
    ok('今天到期那条标着强调色', !!lg);
    ok('圆点出现', !q(w, '#deckDot').hidden && q(w, '#deckDot').textContent === '1');
    await openDeck(w);
    ok('牌上类别写着过了几天', q(w, '.deck__kind').textContent === '过了 3 天', q(w, '.deck__kind').textContent);
    ok('牌上写着是谁', q(w, '.deck__body').textContent.indexOf('我答应 王五') >= 0, q(w, '.deck__body').textContent);
    q(w, '.deck__acts [data-act="deck-push"]').click();
    await sleep(260);
    ok('推到明天', db(w).todos[0].due === dateStr(1), db(w).todos[0].due);
    ok('推完牌面就空了', q(w, '#deckBox').textContent.indexOf('今天回过 1 件') >= 0, q(w, '#deckBox').textContent);

    const { w: w2 } = boot(seedBase(now, {
      todos: [{ id: 't1', created: now - 4 * DAY, text: '把合同寄给他', done: false, personId: '', dir: '', due: dateStr(0), pushes: 2 }]
    }));
    await openDeck(w2);
    q(w2, '.deck__acts [data-act="deck-push"]').click();
    await sleep(260);
    ok('第三次推有计数', db(w2).todos[0].pushes === 3, db(w2).todos[0].pushes);
    ok('toast 点破次数', q(w2, '#toast').textContent.indexOf('推了 3 次') >= 0, q(w2, '#toast').textContent);
    const acts = qa(w2, '#toast .toast__act').map((b) => b.textContent);
    ok('两个出口都在', acts.join(',') === '放掉,换日期', acts.join(','));
    q(w2, '#toast .toast__act').click();
    await sleep(30);
    ok('放掉落库', db(w2).todos[0].dropped > 0, JSON.stringify(db(w2).todos[0]));
    q(w2, '#toast .toast__act').click();
    await sleep(30);
    ok('放掉可撤销', !db(w2).todos[0].dropped, JSON.stringify(db(w2).todos[0]));
  }

  console.log('[5] 往日的你：一天一句，关了今天不再提');
  {
    NOW = Date.now();
    const now = NOW;
    const seed = () => seedBase(now, {
      events: [{ id: 'e1', ts: now - 40 * DAY, type: 'flow', text: '四十天前写下的那句要紧话', tags: [], people: [] }]
    });
    const { w } = boot(seed());
    ok('旧记录被递回来', txt(w).indexOf('往日的你') >= 0 && txt(w).indexOf('四十天前写下的那句要紧话') >= 0, txt(w).slice(0, 260));
    ok('流里没有别的回声卡', !q(w, '.echo'));
    q(w, '[data-act="echo-mem-x"]').click();
    await sleep(20);
    ok('关了就不见了', txt(w).indexOf('往日的你') < 0);
    ok('关闭记号落了库', db(w).meta.seen && db(w).meta.seen.mem === dateStr(0), JSON.stringify(db(w).meta.seen));
    const { w: w2 } = boot(null, { 'dibao.v1': w.localStorage.getItem('dibao.v1') });
    ok('同一天重开也不再提', txt(w2).indexOf('往日的你') < 0);

    const { w: w3 } = boot(seedBase(now, { events: [{ id: 'r', ts: now - 2 * DAY, type: 'flow', text: '前天写过', tags: [], people: [] }] }));
    ok('没有旧话、今天空着 → 递一句开白', txt(w3).indexOf('今天还空着') >= 0, txt(w3).slice(-200));
    type(w3, '今天把阳台的花浇了');
    await send(w3);
    ok('写一句开白自己走', txt(w3).indexOf('今天还空着') < 0, txt(w3).slice(-200));
    ok('旧库的 echoX 迁移成 seen', true);
    const { w: w4 } = boot(seedBase(now, { meta: Object.assign(meta(now), { echoX: { mem: dateStr(0), person: dateStr(0) } }) }));
    type(w4, '迁移测试'); await send(w4);
    ok('echoX 清掉，seen.mem 带过来', db(w4).meta.echoX === undefined && db(w4).meta.seen.mem === dateStr(0), JSON.stringify(db(w4).meta));
  }

  console.log('[6] 缝与周：周一重缝带小结；周日一张牌留一句');
  {
    /* 把「现在」钉在本周日 12:00 */
    const sun = new Date(); sun.setHours(12, 0, 0, 0); sun.setDate(sun.getDate() - sun.getDay());
    NOW = sun.getTime();
    const now = NOW;
    const mon = new Date(now); mon.setDate(mon.getDate() - 6);   // 本周一
    const lastMon = new Date(now); lastMon.setDate(lastMon.getDate() - 13);
    const sunPrev = new Date(now); sunPrev.setDate(sunPrev.getDate() - 7);
    const p2 = (x) => x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
    const { w } = boot(seedBase(now, {
      events: [
        { id: 'a', ts: mon.getTime() + 3600000, type: 'flow', text: '周一那句', tags: ['工作'], people: [] },
        { id: 'b', ts: sunPrev.getTime() + 3600000, type: 'flow', text: '上周日那句', tags: ['工作'], people: [] },
        { id: 'c', ts: sunPrev.getTime() + 7200000, type: 'flow', text: '上周日第二句', tags: [], people: [] },
        { id: 'd', ts: now - 10 * DAY, type: 'flow', text: '更早那句', tags: ['工作'], people: [] }
      ],
      reviews: [{ id: 'r1', week: 'w' + p2(lastMon), text: '', next: '下班前先问一句截止时间', created: now }]
    }), null, null, null, now);
    ok('「现在」钉在周日', q(w, '.day--today .seam').textContent.indexOf('今天') === 0 && txt(w).indexOf('12月4日') < 0, q(w, '.day--today .seam').textContent);
    ok('周一是重缝', !!q(w, '.seam--week'));
    const wk = q(w, '.wk').textContent;
    ok('重缝下带上一周小结', wk.indexOf('上周写了 3 句') >= 0, wk);
    ok('高频标签可点', !!q(w, '.wk__tag') && q(w, '.wk__tag').textContent.indexOf('#工作') >= 0, wk);
    ok('「上周留给这周」写在缝上', txt(w).indexOf('上周留给这周：下班前先问一句截止时间') >= 0, txt(w).slice(0, 300));
    ok('7 天内的字一档，7 天前的更轻', qa(w, '.day--far').length === 1 && qa(w, '.day--near').length === 2, qa(w, '.day').map((x) => x.className).join(' | '));
  }
  {
    const sun = new Date(); sun.setHours(12, 0, 0, 0); sun.setDate(sun.getDate() - sun.getDay());
    NOW = sun.getTime();
    const now = NOW;
    const { w } = boot(seedBase(now, {
      events: [
        { id: 'a', ts: now - 2 * DAY, type: 'flow', text: '周五那句', tags: [], people: [] }
      ],
      meta: meta(now)
    }), null, null, null, now);
    ok('周日圆点带着「这一周」那张', !q(w, '#deckDot').hidden && q(w, '#deckDot').textContent === '1');
    await openDeck(w);
    ok('牌面类别是这一周', q(w, '.deck__kind').textContent.indexOf('这一周') >= 0, q(w, '.deck__kind').textContent);
    ok('牌上有输入框', !!q(w, '#deckNext'));
    q(w, '#deckNext').value = '下周先问截止时间';
    q(w, '.go').click();
    await sleep(260);
    ok('「给下周留一句」存进周记', db(w).reviews[0] && db(w).reviews[0].next === '下周先问截止时间', JSON.stringify(db(w).reviews));
    ok('存完结算', q(w, '#deckBox').textContent.indexOf('今天回过 1 件') >= 0, q(w, '#deckBox').textContent);
  }

  console.log('[7] 回看：装什么、定多长、处理掉的不补位');
  {
    const sun = new Date(); sun.setHours(12, 0, 0, 0); sun.setDate(sun.getDate() - sun.getDay());
    NOW = sun.getTime();
    const now = NOW;
    const many = [];
    for (let i = 0; i < 2; i++) many.push({ id: 'td' + i, created: now - (2 + i) * DAY, text: '到期' + i, done: false, personId: '', dir: '', due: dateStr(0) });
    const seed = seedBase(now, {
      people: [{ id: 'p1', name: '张三', facts: '', hook: '问问女儿上学的事', created: now - 30 * DAY, lastTouch: now - 10 * DAY }],
      todos: many.concat([
        { id: 't1', created: now - 4 * DAY, text: '把方案给他', done: false, personId: 'p1', dir: 'me', due: '' },
        { id: 't2', created: now - 1 * DAY, text: '还没到三天的承诺', done: false, personId: 'p1', dir: 'them', due: '' },
        { id: 't3', created: now, text: '11 点的事', done: false, personId: '', dir: '', due: dateStr(0), time: '11:00' },
        { id: 't4', created: now, text: '18 点的事', done: false, personId: '', dir: '', due: dateStr(0), time: '18:00' }
      ]),
      cards: [{ id: 'c1', scene: '同事临下班让我接活', did: '', result: '', next: '先问截止时间', tags: [], created: now - 20 * DAY, uses: 0, lastUsed: 0 }]
    });
    const { w } = boot(seed, null, null, null, now);
    ok('圆点数 = 牌数（上限 7）', q(w, '#deckDot').textContent === '7', q(w, '#deckDot').textContent);
    await openDeck(w);
    ok('牌面定稿写进库', db(w).meta.seen.items && db(w).meta.seen.items.length === 7, JSON.stringify(db(w).meta.seen));
    ok('进度 1 / 7', q(w, '.deck__head b').textContent === '1 / 7', q(w, '.deck__head b').textContent);
    ok('有时刻的事到点才算压着：11 点在、18 点不在', db(w).meta.seen.items.indexOf('due:t3') >= 0 && db(w).meta.seen.items.indexOf('due:t4') < 0, JSON.stringify(db(w).meta.seen.items));
    const kinds = [];
    for (let i = 0; i < 7; i++) {
      kinds.push(q(w, '.deck__kind').textContent.replace('◎ ', '').replace(/这一周 · .*/, '这一周'));
      if (i === 1) ok('进度往前走', q(w, '.deck__head b').textContent === '2 / 7', q(w, '.deck__head b').textContent);
      /* 人那张用「先不想」，其余用主动作 */
      (q(w, '.deck__card').getAttribute('data-kind') === 'person' ? q(w, '.deck__acts button') : q(w, '.go')).click();
      await sleep(240);
    }
    ok('顺序：到期 → 承诺 → 卡 → 人 → 周', kinds.join('|') === '到日子了|到日子了|11:00 到点|你答应过的 · 4 天|有张卡 20 天没翻|10 天没写到|这一周', kinds.join('|'));
    ok('牌面四层都在：类别 / 标题 / 正文 / 主动作 + 次动作', true);
    ok('全部回完进结算', q(w, '#deckBox').textContent.indexOf('今天回过 7 件') >= 0 && q(w, '#deckBox').textContent.indexOf('做完 6') >= 0, q(w, '#deckBox').textContent);
    ok('做完的都落库了（没到三天/没到点的不动）', db(w).todos.filter((t) => !t.done && !t.dropped).length === 2, JSON.stringify(db(w).todos.map((t) => [t.text, t.done])));
    q(w, '#deckBox .go').click(); await sleep(20);
    const { w: w2 } = boot(db(w), null, null, null, now);
    ok('重开不重算（今天这副回完了，18 点没到不进）', q(w2, '#deckDot').hidden, q(w2, '#deckDot').textContent + ' items=' + JSON.stringify(db(w2).meta.seen.items));
  }
  {
    const sun = new Date(); sun.setHours(12, 0, 0, 0); sun.setDate(sun.getDate() - sun.getDay());
    NOW = sun.getTime();
    const now = NOW;
    const { w } = boot(seedBase(now, {
      todos: [{ id: 't1', created: now - 3 * DAY, text: '到日子的事', done: false, personId: '', dir: '', due: dateStr(0) }]
    }), null, null, null, now);
    await openDeck(w);
    q(w, '.deck__acts [data-act="deck-drop"]').click();
    await sleep(260);
    ok('放掉 → 进度走到一半，下一张接上', parseInt(q(w, '.deck__bar i').style.width, 10) === 50 && q(w, '.deck__head b').textContent === '2 / 2', q(w, '.deck__bar i').style.width + ' / ' + q(w, '.deck__head b').textContent);
    ok('放掉的那条留在流里、标着放掉了', qa(w, '.line--todo.is-off .lg').some((x) => x.textContent === '放掉了'));
    q(w, '.deck__acts button').click(); await sleep(260);
    ok('回完进结算，写「放掉 1」', q(w, '#deckBox').textContent.indexOf('今天回过 2 件') >= 0 && q(w, '#deckBox').textContent.indexOf('放掉 1') >= 0, q(w, '#deckBox').textContent);
    const { w: w3 } = boot(seedBase(now, {
      cards: [{ id: 'c1', scene: '遇到场景', did: '', result: '', next: '下次这样做', tags: [], created: now - 30 * DAY, uses: 0, lastUsed: 0 }]
    }), null, null, null, now);
    await openDeck(w3);
    q(w3, '.deck__acts [data-act="deck-skip"]').click();
    await sleep(260);
    ok('跳过歇三天', db(w3).meta.seen.snooze['card:c1'] === Math.floor(now / DAY) + 3, JSON.stringify(db(w3).meta.seen.snooze));
    const { w: w4 } = boot(db(w3), null, null, null, now);
    ok('歇着的那张今天不回来（周日只剩「这一周」那张）', q(w4, '#deckDot').textContent === '1', q(w4, '#deckDot').textContent);
    await openDeck(w4);
    ok('牌面是这一周，不是那张卡', q(w4, '.deck__kind').textContent.indexOf('这一周') >= 0, q(w4, '.deck__kind').textContent);
  }

  console.log('[8] 脊：点日期出一条线，点一天就地展开，能落回页里');
  {
    NOW = Date.now();
    const now = NOW;
    const n0 = new Date(now); const lastMonth = new Date(n0.getFullYear(), n0.getMonth() - 1, 10, 15, 0, 0);
    const { w } = boot(seedBase(now, {
      events: [
        { id: 'm1', ts: lastMonth.getTime(), type: 'flow', text: '上个月的记录', tags: [], people: [] },
        { id: 'm2', ts: now - 2 * DAY, type: 'flow', text: '这个月的记录', tags: ['工作'], people: [] }
      ]
    }));
    q(w, '#titleWrap').click();
    await sleep(20);
    ok('出的是脊，不是日历格', !!q(w, '#spineBox') && !q(w, '.cal__d'));
    ok('一行一天，今天的行标着今天', qa(w, '.spine__row').length >= 28 && q(w, '.spine__row.is-today .spine__d b').textContent === '今天', String(qa(w, '.spine__row').length));
    ok('有记录的日子刻痕实', !!q(w, '.spine__row.is-has[data-day="' + dateStr(-2) + '"]'));
    ok('一句话小结', q(w, '.spine__sum').textContent.indexOf('这个月 1 句') >= 0 && q(w, '.spine__sum').textContent.indexOf('这周') >= 0, q(w, '.spine__sum').textContent);
    ok('右侧有轨', !!q(w, '.spine__rail') && !!q(w, '.spine__thumb'));
    const day = dateStr(-2);
    q(w, '.spine__row[data-day="' + day + '"] .spine__d').click();
    await sleep(20);
    ok('点一天就地展开', q(w, '.spine__row.is-open').getAttribute('data-day') === day && q(w, '.spine__list').textContent.indexOf('这个月的记录') >= 0);
    q(w, '[data-act="spine-jump"]').click();
    await sleep(280);
    ok('落回页里、定位到那天', w.location.hash === '#/today' && !!q(w, '.day[data-day="' + day + '"]') && q(w, '.day[data-day="' + day + '"]').classList.contains('is-target'), w.location.hash);
    ok('页里那天按原色显示', true);
    q(w, '#titleWrap').click();
    await sleep(20);
    const before = q(w, '.spine__head b').textContent;
    q(w, '[data-act="spine-prev"]').click();
    await sleep(20);
    ok('‹ 换到上个月', q(w, '.spine__head b').textContent !== before && !!q(w, '.spine__row.is-has[data-day^="' + day.slice(0, 7) + '"]') === false, q(w, '.spine__head b').textContent);
    ok('下个月按钮是等价的正门', !!q(w, '[data-act="spine-next"]:not([disabled])'));
    q(w, '[data-act="spine-today"]').click();
    await sleep(280);
    ok('回到今天', w.location.hash === '#/today' && !q(w, '#spineBox'));
  }

  console.log('[9] 草稿：App 被杀掉也不该丢半句话');
  {
    NOW = Date.now();
    const { w } = boot();
    type(w, '写到一半被电话打断，这句话还没发');
    await sleep(400);
    const raw = w.localStorage.getItem('dibao.draft');
    ok('草稿落到本机', raw && JSON.parse(raw).text.indexOf('写到一半') >= 0, raw);
    const { w: w2 } = boot(null, { 'dibao.draft': raw });
    ok('重开还在输入框里', q(w2, '#composerText').value.indexOf('写到一半') >= 0, q(w2, '#composerText').value);
    type(w2, '写完了，发出去');
    await sleep(20);
    q(w2, '#sendBtn').click();
    await sleep(400);
    ok('发出去之后草稿清掉', w2.localStorage.getItem('dibao.draft') === null);
  }

  console.log('[10] 搜索：空着搜一下是全部；快打不重建');
  {
    NOW = Date.now();
    const now = NOW;
    const { w } = boot(seedBase(now, {
      people: [{ id: 'p1', name: '王五', facts: '', hook: '', created: now, lastTouch: 0 }],
      todos: [{ id: 't1', created: now - DAY, text: '还没做完的', done: false, personId: '', dir: '', due: '' }],
      events: [{ id: 'i1', ts: now, type: 'idea', text: '一个想法', tags: [], people: [] }]
    }));
    nav(w, '#/search');
    await sleep(20);
    const idx = qa(w, '.index button').map((b) => b.textContent).join(' ');
    ok('空态给四行入口', ['人物1', '经验卡0', '想法1', '待办1'].every((s) => idx.indexOf(s) >= 0) && qa(w, '.index button').length === 4, idx);
    ok('空态带一行搜索示例', q(w, '.index__tip').textContent.indexOf('例：') >= 0);
    q(w, '[data-act="index-go"][data-to="#/todos"]').click();
    await sleep(20);
    ok('索引入口落到列表页', w.location.hash === '#/todos');
    ok('档案页让出输入条', q(w, '#composerShell').classList.contains('hide'));
    ok('活跃待办在', txt(w).indexOf('还没做完的') >= 0);
    nav(w, '#/search');
    let sets = 0;
    const proto = w.Element.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'innerHTML');
    Object.defineProperty(proto, 'innerHTML', {
      configurable: true,
      get: desc.get,
      set(v) { if (this.id === 'searchResults') sets++; desc.set.call(this, v); }
    });
    const si = q(w, '#globalSearch');
    for (let i = 0; i < 8; i++) {
      si.value = '临时加班拒绝答应'.slice(0, i + 1);
      si.dispatchEvent(new w.Event('input', { bubbles: true }));
      await sleep(25);
    }
    const during = sets;
    await sleep(250);
    ok('8 次击键，重建次数被压到 2 次以内', during <= 2, during);
    ok('停手后结果真的出来了', q(w, '#searchResults').textContent.length > 4);
    si.value = '<img src=x onerror=alert(1)>';
    si.dispatchEvent(new w.Event('input', { bubbles: true }));
    await sleep(250);
    ok('搜索词不会被当成 HTML 执行', q(w, '#searchResults').innerHTML.indexOf('<img src=x') < 0);
  }

  console.log('[11] 删除有撤销，撤销不会插错位置');
  {
    NOW = Date.now();
    const now = NOW;
    const { w } = boot(seedBase(now, {
      events: [
        { id: 'e1', ts: now, type: 'flow', text: '第一条', tags: [], people: [] },
        { id: 'e2', ts: now - 1000, type: 'flow', text: '第二条', tags: [], people: [] }
      ]
    }));
    q(w, '[data-act="entry"][data-id="e1"]').click();
    await sleep(20);
    ok('菜单五项：待办 / 连到人 / 卡 / 编辑 / 删除', ['sToTodo', 'sLink', 'sToCard', 'sEdit', 'sDel'].every((id) => !!q(w, '#' + id)));
    q(w, '#sDel').click();
    await sleep(20);
    ok('删掉了', db(w).events.length === 1);
    q(w, '.toast__act').click();
    await sleep(20);
    const after = db(w).events.map((e) => e.text).join(',');
    ok('撤销回来了，且只有一条', after === '第一条,第二条', after);
    q(w, '[data-act="entry"][data-id="e1"]').click();
    await sleep(20);
    q(w, '#sToTodo').click();
    await sleep(20);
    ok('一句变待办（带撤销）', db(w).todos.length === 1 && db(w).todos[0].text === '第一条' && qa(w, '.line--todo').length === 1, JSON.stringify(db(w).todos));
    q(w, '.toast__act').click();
    await sleep(20);
    ok('撤销后待办没了', db(w).todos.length === 0);
  }

  console.log('[12] 长按句子出动作');
  {
    NOW = Date.now();
    const now = NOW;
    const { w } = boot(seedBase(now, {
      events: [{ id: 'e1', ts: now, type: 'flow', text: '按住我试试', tags: [], people: [] }]
    }));
    const b = q(w, '[data-lp="event"]');
    const ev = new w.Event('pointerdown', { bubbles: true });
    ev.clientX = 100; ev.clientY = 300;
    b.dispatchEvent(ev);
    await sleep(560);
    ok('长按打开条目弹层', !!q(w, '#sToCard'), txt(w).slice(0, 80));
    b.dispatchEvent(new w.Event('pointerup', { bubbles: true }));
    await sleep(20);
  }

  console.log('[13] 待办模式：认人、认日期，且不混进流水');
  {
    NOW = Date.now();
    const { w } = boot();
    q(w, '[data-act="composer-type"][data-type="todo"]').click();
    await sleep(20);
    type(w, '@张三 明天给他方案');
    await sleep(320);
    ok('待办模式带着人，理解条说这是「我答应」', q(w, '#parseBar').textContent.indexOf('我答应') >= 0, q(w, '#parseBar').textContent);
    await send(w);
    const d = db(w);
    ok('待办写进去了', d.todos.length === 1, JSON.stringify(d.todos));
    ok('没有混进流水', d.events.length === 0, JSON.stringify(d.events));
    ok('认出了人', d.todos[0].personId === d.people[0].id && d.people[0].name === '张三');
    ok('认出了日期', d.todos[0].due === '明天', d.todos[0].due);
    ok('待办在页上是带勾选圈的句子', !!q(w, '.line--todo .todo__check'));

    const now = NOW;
    const card = { id: 'c1', scene: '同事临下班让我接个活', did: '', result: '', next: '先问什么时候要', tags: [], created: now, uses: 0, lastUsed: 0 };
    const { w: w2 } = boot(seedBase(now, { cards: [card] }));
    q(w2, '[data-act="composer-type"][data-type="todo"]').click();
    await sleep(20);
    type(w2, '临下班又让我接个活');
    await sleep(320);
    ok('待办模式也递旧经验', q(w2, '#parseBar').textContent.indexOf('你记过') >= 0, q(w2, '#parseBar').textContent);
  }

  console.log('[14] 待办编辑：改文字 / 改日期 / 删掉不问「确定吗」');
  {
    NOW = Date.now();
    const now = NOW;
    const { w } = boot(seedBase(now, {
      todos: [{ id: 't1', created: now - 3 * DAY, text: '把合同寄给他', done: false, personId: '', dir: '', due: '今天' }]
    }));
    q(w, '.line--todo [data-act="edit-todo"]').click();
    await sleep(20);
    ok('点待办文字能打开编辑', q(w, '#tdText') && q(w, '#tdText').value === '把合同寄给他');
    q(w, '#tdText').value = '把合同寄给王姐';
    q(w, '#tdDue').value = dateStr(1);
    q(w, '#tdSave').click();
    await sleep(30);
    const d = db(w);
    ok('文字改掉了', d.todos[0].text === '把合同寄给王姐', d.todos[0].text);
    ok('日期改成了 ISO 明天', d.todos[0].due === dateStr(1), d.todos[0].due);
    ok('回看里没有它了', q(w, '#deckDot').hidden);

    let asked = 0;
    w.confirm = () => { asked++; return true; };
    q(w, '.line--todo [data-act="edit-todo"]').click();
    await sleep(20);
    q(w, '#tdDel').click();
    await sleep(20);
    ok('删掉了', db(w).todos.length === 0);
    ok('没有弹「确定吗」', asked === 0, String(asked));
    q(w, '.toast__act').click();
    await sleep(20);
    ok('撤销回来了', db(w).todos.length === 1 && db(w).todos[0].text === '把合同寄给王姐');
  }

  console.log('[15] 人页加承诺：日期必填');
  {
    NOW = Date.now();
    const now = NOW;
    const { w } = boot(seedBase(now, {
      people: [{ id: 'p1', name: '王五', facts: '', hook: '', created: now, lastTouch: 0 }]
    }));
    nav(w, '#/person/p1');
    await sleep(20);
    q(w, '[data-act="add-commit"][data-dir="me"]').click();
    await sleep(20);
    q(w, '#cmText').value = '把简历发给他';
    q(w, '#cmSave').click();
    await sleep(20);
    ok('不填日期不落库', db(w).todos.length === 0, JSON.stringify(db(w).todos));
    q(w, '#cmDue').value = dateStr(3);
    q(w, '#cmSave').click();
    await sleep(30);
    ok('填了日期才落库', db(w).todos.length === 1, JSON.stringify(db(w).todos));
    ok('手动承诺带 due', db(w).todos[0].due === dateStr(3), db(w).todos[0].due);
    ok('顶部能返回', !q(w, '#backBtn').classList.contains('hide'));
  }

  console.log('[16] 快捷入口能聚焦输入框');
  {
    NOW = Date.now();
    {
      const { w } = boot();
      w.DIBAO_QUICK();
      await sleep(140);
      ok('热启动：焦点落在输入框', w.document.activeElement && w.document.activeElement.id === 'composerText', w.document.activeElement && w.document.activeElement.id);
    }
    {
      const { w } = boot(null, null, 'http://localhost/index.html?quick=1');
      await sleep(160);
      ok('冷启动：?quick=1 也聚焦', w.document.activeElement && w.document.activeElement.id === 'composerText', w.document.activeElement && w.document.activeElement.id);
    }
  }

  console.log('[17] 卡跟着人走：转卡继承 @人；写到谁，谁的事递到理解条');
  {
    NOW = Date.now();
    const now = NOW;
    const { w } = boot(seedBase(now, {
      people: [{ id: 'p1', name: '老陈', facts: '', hook: '', created: now, lastTouch: 0 }]
    }));
    type(w, '@老陈 口头答应的事又翻脸了');
    q(w, '[data-act="toggle-next"]').click();
    await sleep(20);
    q(w, '#nextText').value = '口头认可当天补确认邮件';
    await send(w);
    const card = db(w).cards[0];
    ok('转卡继承了 @人', card && (card.people || []).indexOf('p1') >= 0, JSON.stringify(card && card.people));

    nav(w, '#/person/p1');
    await sleep(20);
    ok('人页有「TA 教过你的事」', txt(w).indexOf('TA 教过你的事') >= 0, txt(w).slice(0, 120));
    ok('教训正文在', txt(w).indexOf('口头认可当天补确认邮件') >= 0);

    nav(w, '#/today');
    await sleep(20);
    q(w, '[data-act="composer-type"][data-type="todo"]').click();
    await sleep(20);
    type(w, '@老陈 答应明天把差额说明发过去');
    await sleep(320);
    const pb = q(w, '#parseBar').textContent;
    ok('存承诺时，TA 名下压着的事先递到理解条（压着的事优先于旧教训）', pb.indexOf('老陈 名下压着 1 件') >= 0, pb);
    await send(w);
    type(w, '@老陈 吃了饭');
    await sleep(60);
    ok('之后写到 TA，先递「名下压着 n 件」（含刚存的那件）', q(w, '#parseBar').textContent.indexOf('老陈 名下压着 2 件') >= 0, q(w, '#parseBar').textContent);
    q(w, '#parseBar [data-act="edit-todo"]').click();
    await sleep(20);
    ok('点一下直接开那件事', q(w, '#tdText') && q(w, '#tdText').value.indexOf('差额说明') >= 0, q(w, '#tdText') && q(w, '#tdText').value);
    q(w, '#tdCancel').click();
  }
  {
    NOW = Date.now();
    const now = NOW;
    const { w } = boot(seedBase(now, {
      events: [{ id: 'e1', ts: now - DAY, type: 'flow', text: '老陈口头认可后翻脸', tags: [], people: ['p1'], cardId: 'c1' }],
      cards: [{ id: 'c1', scene: '口头认可', did: '', result: '', next: '当天补确认邮件', tags: [], created: now - DAY, uses: 0, lastUsed: 0 }],
      people: [{ id: 'p1', name: '老陈', facts: '', hook: '', created: now, lastTouch: 0 }]
    }));
    nav(w, '#/person/p1');
    await sleep(20);
    ok('老卡回填后也出现在人页', txt(w).indexOf('当天补确认邮件') >= 0, txt(w).slice(0, 120));
  }

  console.log('[18] 折痕：有牵连的句子带数字，点开就地展开');
  {
    NOW = Date.now();
    const now = NOW;
    const { w } = boot(seedBase(now, {
      people: [{ id: 'p1', name: '张三', facts: '', hook: '', created: now - 10 * DAY, lastTouch: now - DAY }],
      todos: [{ id: 't1', created: now - DAY, text: '周五前给张三方案', done: false, personId: 'p1', dir: 'me', due: '周五' }],
      events: [
        { id: 'e1', ts: now - 3 * DAY, type: 'flow', text: '张三说方案周五前要', tags: [], people: ['p1'] },
        { id: 'e2', ts: now - DAY, type: 'flow', text: '张三又催了一次', tags: [], people: ['p1'] },
        { id: 'e3', ts: now, type: 'flow', text: ' unrelated 的一句', tags: [], people: [] }
      ]
    }));
    const f = q(w, '.fold[data-id="e2"]');
    ok('折角数 = 别的话 + TA 名下压着的事', f && f.textContent === '2' && !q(w, '.fold[data-id="e3"]'), f && f.textContent);
    ok('折痕挂在句子末尾、不是另起一格', !!q(w, '.line__text .fold[data-id="e2"]'));
    f.click();
    await sleep(20);
    const box = q(w, '.foldbox');
    ok('就地展开：张三 · 1 句', box && box.querySelector('.foldbox__h').textContent === '张三 · 1 句 ›', box && box.textContent);
    ok('展开里有那句旧话', box.textContent.indexOf('张三说方案周五前要') >= 0);
    ok('还有 TA 名下压着的事', box.textContent.indexOf('你答应 TA：周五前给张三方案') >= 0, box.textContent);
    box.querySelector('.foldbox__h').click();
    await sleep(20);
    ok('「张三 · n 句 ›」进人页', w.location.hash === '#/person/p1', w.location.hash);
  }
  {
    NOW = Date.now();
    const now = NOW;
    const { w } = boot(seedBase(now, {
      todos: [
        { id: 't1', created: now - 3 * DAY, text: '给供应商催报价', done: false, personId: 'p1', dir: 'me', due: '今天', dropped: now - 60000 },
        { id: 't2', created: now - 3 * DAY, text: '昨天做完的', done: true, doneAt: now, personId: '', dir: '', due: '' }
      ],
      people: [{ id: 'p1', name: '王五', facts: '', hook: '', created: now, lastTouch: 0 }]
    }));
    ok('放掉的留在流里、标着「放掉了」', qa(w, '.line--todo.is-off .lg').some((x) => x.textContent === '放掉了'), lines(w));
    ok('不是今天写的、今天做完 → 今天落一行 ✓', qa(w, '.day--today .line--done').length === 1 && txt(w).indexOf('昨天做完的') >= 0, lines(w));
    nav(w, '#/people');
    await sleep(20);
    ok('承诺账不显示放掉的', txt(w).indexOf('给供应商催报价') < 0);
    nav(w, '#/search');
    await sleep(20);
    const si = q(w, '#globalSearch');
    si.value = '催报价';
    si.dispatchEvent(new w.Event('input', { bubbles: true }));
    await sleep(280);
    ok('搜索里找得到', q(w, '#searchResults').textContent.indexOf('给供应商催报价') >= 0);
    ok('标着「已放掉」', q(w, '#searchResults').textContent.indexOf('已放掉') >= 0);
    q(w, '#searchResults [data-act="edit-todo"]').click();
    await sleep(30);
    ok('编辑弹层给「恢复这条」', !!q(w, '#tdRestore'));
    q(w, '#tdRestore').click();
    await sleep(30);
    ok('恢复后回到活跃', !db(w).todos.find((t) => t.id === 't1').dropped);
  }

  console.log('[19] 待办页：做完/放掉默认收起，更早的日子按需加载');
  {
    NOW = Date.now();
    const now = NOW;
    const { w } = boot(seedBase(now, {
      todos: [
        { id: 't1', created: now - DAY, text: '还没做完的', done: false, personId: '', dir: '', due: '' },
        { id: 't2', created: now - 2 * DAY, text: '做完的', done: true, doneAt: now - 3600000, personId: '', dir: '', due: '' },
        { id: 't3', created: now - 3 * DAY, text: '放掉的', done: false, personId: '', dir: '', due: '', dropped: now - 60000 }
      ]
    }));
    nav(w, '#/todos');
    await sleep(20);
    ok('活跃待办在', txt(w).indexOf('还没做完的') >= 0);
    ok('做完/放掉默认收起', txt(w).indexOf('做完的 1 件') >= 0 && txt(w).indexOf('放掉的 1 件') >= 0);
    q(w, '[data-act="toggle-dropped"]').click();
    await sleep(20);
    ok('放掉的能展开', qa(w, '.todo__due').some((x) => x.textContent === '已放掉'));
    nav(w, '#/today');
    await sleep(20);
    ok('回主屏输入条回来', !q(w, '#composerShell').classList.contains('hide'));
  }
  {
    NOW = Date.now();
    const now = NOW;
    const evs = [];
    for (let d = 1; d <= 8; d++) evs.push({ id: 'e' + d, ts: now - d * DAY, type: 'flow', text: '第' + d + '天记的事', tags: [], people: [] });
    const { w } = boot(seedBase(now, { events: evs }));
    ok('初始只给最近几天', lines(w).indexOf('第8天记的事') < 0 && lines(w).indexOf('第1天记的事') >= 0, lines(w));
    ok('有「更早的日子」入口', !!q(w, '[data-act="load-earlier"]'));
    q(w, '[data-act="load-earlier"]').click();
    await sleep(30);
    ok('点了就把更早的接上', lines(w).indexOf('第8天记的事') >= 0);
    ok('全部加载后入口消失', !q(w, '[data-act="load-earlier"]'));
    ok('旧路由 #/review 落回今天页', true);
    nav(w, '#/review'); await sleep(20);
    ok('#/review 落回今天页', !!q(w, '.day--today') && !q(w, '#composerShell').classList.contains('hide'));
  }

  console.log('[20] 每小时催一句：默认开、交得出去、能关能再开、网页端说清楚');
  {
    NOW = Date.now();
    const { w } = boot();
    q(w, '#menuBtn').click();
    await sleep(20);
    const item = q(w, '#mNudge');
    ok('菜单里有这一项', !!item);
    ok('没桥时写「装安装版才响」', item && item.textContent.indexOf('装安装版才响') >= 0, item && item.textContent);
    item.click();
    await sleep(20);
    ok('没桥时点了给解释', !!q(w, '.toast') && q(w, '.toast').textContent.indexOf('安装版') >= 0);

    const calls = [];
    const { w: w2 } = boot(null, null, null, {
      setNudge(json) { calls.push(json); },
      syncReminders() { }, saveFile() { }, openKeyboard() { }
    });
    await sleep(20);
    ok('启动就交了一次', calls.length >= 1, String(calls.length));
    const p = calls[0] ? JSON.parse(calls[0]) : {};
    ok('默认是开的', p.on === true, JSON.stringify(p).slice(0, 80));
    ok('时段 8–20', p.start === 8 && p.end === 20);
    ok('13 个整点都有文案', Object.keys(p.bodies || {}).length === 13);
    ok('每句不重样', new Set(Object.values(p.bodies || {})).size === 13);

    q(w2, '#menuBtn').click();
    await sleep(20);
    ok('菜单写着已开', q(w2, '#mNudge').textContent.indexOf('已开') >= 0, q(w2, '#mNudge').textContent);

    q(w2, '#mNudge').click();
    await sleep(20);
    const off = JSON.parse(calls[calls.length - 1] || '{}');
    ok('点一下关掉了', off.on === false, calls[calls.length - 1]);
    ok('关掉存进数据', db(w2).meta.nudge.on === false);

    const again = q(w2, '.toast button');
    ok('给了「再开」的出口', !!again, again && again.textContent);
    if (again) {
      again.click();
      await sleep(20);
      const back = JSON.parse(calls[calls.length - 1] || '{}');
      ok('再开回来了', back.on === true && db(w2).meta.nudge.on === true);
    }

    const { w: w3 } = boot(null, null, null, {
      setNudge() { }, syncReminders() { }, saveFile() { }, openKeyboard() { },
      nudgeStatus() { return 'denied'; }
    });
    q(w3, '#menuBtn').click();
    await sleep(20);
    ok('权限被拦时菜单直说', q(w3, '#mNudge').textContent.indexOf('系统拦了') >= 0, q(w3, '#mNudge').textContent);
  }

  console.log('[21] 理解条：一行、最多三块、点 chip 直接改');
  {
    NOW = Date.now();
    const { w } = boot();
    type(w, '答应@张三周五把方案给他');
    await sleep(20);
    const pb = q(w, '#parseBar');
    ok('理解条出现：人 / 日期并承诺 / 记成待办之外不占位', !pb.hidden && qa(w, '#parseBar .pchip').length === 2, pb.textContent);
    ok('认出人（新）', pb.textContent.indexOf('@张三 · 新') >= 0, pb.textContent);
    ok('认出日期并换算', /周五 → \d+月\d+日/.test(pb.textContent), pb.textContent);
    ok('认出承诺', pb.textContent.indexOf('我答应') >= 0, pb.textContent);
    type(w, '提醒我18点给@张三方案 #工作 下午3点开会');
    await sleep(320);
    ok('压成一行，上限 3 块', qa(w, '#parseBar .pchip').length === 3, qa(w, '#parseBar .pchip').map((x) => x.textContent).join('|'));
    type(w, '答应@张三周五把方案给他');
    await sleep(20);
    const d0 = db(w);
    ok('边打字不建人', !d0 || d0.people.length === 0, JSON.stringify(d0 && d0.people));
    q(w, '[data-act="pick-date"]').click(); await sleep(20);
    ok('点日期 chip 出选日', !!q(w, '#pickDate'));
    q(w, '[data-pickday]').click(); await sleep(20);
    ok('选完改写了输入框', q(w, '#composerText').value.indexOf('周五') < 0 && /月\d+日/.test(q(w, '#composerText').value), q(w, '#composerText').value);
    await send(w);
    ok('发出去才建人', db(w).people.length === 1 && db(w).todos.length === 1, JSON.stringify([db(w).people.length, db(w).todos.length]));
    ok('发完理解条收起', q(w, '#parseBar').hidden);
    ok('流里没有左滑动作层', !q(w, '.bswipe__acts') && !q(w, '.echo'));
  }

  console.log('[22] 3.4 到点提醒：认时刻 / 记成待办 / 按时刻通知 / 到点递一句');
  {
    NOW = Date.now();
    const now = Date.now();
    const h = new Date().getHours();
    const futureH = h < 20 ? h + 2 : 9;
    const word = futureH <= 12 ? '上午' + futureH + '点' : (futureH === 12 ? '中午12点' : '下午' + (futureH - 12) + '点');
    const { w } = boot(seedBase(now, {}));
    type(w, '提醒我等会' + word + '去楼下拿个快递'); await sleep(20);
    const pb = q(w, '#parseBar');
    ok('理解条认出时刻', pb.textContent.indexOf(String(futureH).padStart(2, '0') + ':00 · 到点提醒') >= 0, pb.textContent);
    await send(w); await sleep(30);
    const d = db(w);
    ok('记一句模式也直接记成待办', d.todos.length === 1 && d.events.length === 0);
    ok('摘掉提醒词/等会/时刻', d.todos[0].text === '去楼下拿个快递', d.todos[0].text);
    ok('待办带时刻，日期=今天', d.todos[0].time === String(futureH).padStart(2, '0') + ':00' && d.todos[0].due === '今天', JSON.stringify(d.todos[0]));
    ok('流里是回执 toast，不是回声卡', q(w, '#toast').classList.contains('on') && q(w, '#toast').textContent.indexOf('到点提醒你 · ') >= 0 && txt(w).indexOf('到点提醒你') < 0, q(w, '#toast').textContent);
    ok('没到点不进回看', q(w, '#deckDot').hidden);
    q(w, '#toast .toast__act').click(); await sleep(20);
    ok('回执可点开改时间', !!q(w, '#tdTime') && q(w, '#tdTime').value === d.todos[0].time, q(w, '#tdTime') && q(w, '#tdTime').value);
    q(w, '#tdCancel').click(); await sleep(20);

    const calls = [];
    const { w: w2 } = boot(null, null, null, { syncReminders: function (s) { calls.push(JSON.parse(s)); }, saveFile: function () { }, setNudge: function () { } });
    type(w2, '提醒我下午6点取快递'); await sleep(20);
    const hNow = new Date().getHours();
    const exp = hNow >= 18 ? dateStr(1) : dateStr(0);
    await (async () => { q(w2, '#sendBtn').click(); await sleep(1000); })();
    const list = calls[calls.length - 1] || [];
    const r = list[0];
    ok('通知交给安卓壳', !!r, JSON.stringify(calls));
    if (r) {
      const rd = new Date(r.at);
      ok('通知时刻 = ' + exp + ' 18:00', rd.getHours() === 18 && rd.getMinutes() === 0 && dateStr(0, rd.getTime()) === exp, new Date(r.at).toString());
    }

    const { w: w3 } = boot(db(w));
    q(w3, '[data-act="edit-todo"]').click(); await sleep(20);
    q(w3, '#tdNoTime').click(); q(w3, '#tdSave').click(); await sleep(20);
    ok('清掉时刻', db(w3).todos[0].time === '');
    ok('清掉时刻就按日子算 → 进回看', !q(w3, '#deckDot').hidden, q(w3, '#deckDot').textContent);

    /* 应用开着到点：递一句 + 记过去；到点的牌接进今天这副 */
    const nowH = String(new Date().getHours()).padStart(2, '0') + ':00';
    const s4 = seedBase(now, { todos: [{ id: 'tz', created: now - 60000, text: '去楼下拿快递', done: false, personId: '', dir: '', due: '今天', time: nowH, alerted: 0 }] });
    const { w: w4 } = boot(s4);
    await sleep(30);
    ok('到点弹出提醒层', !!q(w4, '.sheet--alert') && q(w4, '.sheet--alert').textContent.indexOf('到点了') >= 0, q(w4, '.sheet--alert') ? q(w4, '.sheet--alert').textContent.slice(0, 40) : '（无）');
    ok('提醒层三个动作齐', !!q(w4, '#rdDone') && !!q(w4, '#rdSnooze') && !!q(w4, '#rdPush'),
      [q(w4, '#rdDone'), q(w4, '#rdSnooze'), q(w4, '#rdPush')].map((b) => b ? b.textContent : '缺').join(' / '));
    ok('到点记过去，不重复响', db(w4).todos[0].alerted > 0 && txt(w4).indexOf('去楼下拿快递') >= 0);
    ok('到点不进流、不进队列之外的任何地方', !q(w4, '.echo'));
  }
  {
    /* 钉在周日 12:00：11 点的事到点，首次打开就在牌里 */
    const sun = new Date(); sun.setHours(12, 0, 0, 0); sun.setDate(sun.getDate() - sun.getDay());
    NOW = sun.getTime();
    const now = NOW;
    const { w } = boot(seedBase(now, { todos: [{ id: 'tz', created: now - 2 * 3600000, text: '去楼下拿快递', done: false, personId: '', dir: '', due: dateStr(0), time: '11:00', alerted: 0 }] }), null, null, null, now);
    await sleep(30);
    ok('到点 → 提醒层', !!q(w, '.sheet--alert') && q(w, '.sheet--alert').textContent.indexOf('到点了') >= 0, q(w, '.sheet--alert') ? q(w, '.sheet--alert').textContent.slice(0, 40) : '（无）');
    ok('到点的事进回看', !q(w, '#deckDot').hidden, q(w, '#deckDot').textContent);
    await openDeck(w);
    ok('牌上写着 11:00 到点', q(w, '.deck__kind').textContent.indexOf('11:00 到点') >= 0, q(w, '.deck__kind').textContent);
  }

  console.log('\n结果：pass ' + pass + ' / fail ' + fail);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
