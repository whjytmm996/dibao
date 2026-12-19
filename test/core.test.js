/* 纯函数自测：node --test test/
 * 不碰 DOM，所以能直接在 Node 里跑，不需要装任何东西。
 * 重点盯两件容易错的事：承诺到期日算错（会误提醒），卡片匹配分算错（会乱弹卡）。
 */
const test = require('node:test');
const assert = require('node:assert');
const core = require('../app.js');

function d(ts) {
  const x = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return x.getFullYear() + '-' + p(x.getMonth() + 1) + '-' + p(x.getDate()) +
    ' ' + p(x.getHours()) + ':' + p(x.getMinutes());
}
function day(ts) { return d(ts).slice(0, 10); }

const MON = new Date(2026, 10, 30, 9, 0, 0);      // 2026-11-30 周一
const FRI = new Date(2026, 11, 4, 9, 0, 0);       // 2026-12-04 周五
const SUN = new Date(2026, 11, 6, 9, 0, 0);       // 2026-12-06 周日

test('简单相对日', () => {
  assert.equal(day(core.parseDue('今天', MON)), '2026-11-30');
  assert.equal(day(core.parseDue('今晚', MON)), '2026-11-30');
  assert.equal(day(core.parseDue('当天', MON)), '2026-11-30');
  assert.equal(day(core.parseDue('明天', MON)), '2026-12-01');
  assert.equal(day(core.parseDue('明早', MON)), '2026-12-01');
  assert.equal(day(core.parseDue('后天', MON)), '2026-12-02');
  assert.equal(day(core.parseDue('大后天', MON)), '2026-12-03');
  assert.equal(d(core.parseDue('今天', MON)).slice(11), '23:59');
});

test('周几落在下一次，当天就算当天', () => {
  assert.equal(day(core.parseDue('周五', MON)), '2026-12-04');
  assert.equal(day(core.parseDue('星期日', MON)), '2026-12-06');
  assert.equal(day(core.parseDue('周一', MON)), '2026-11-30');
  assert.equal(day(core.parseDue('周五', FRI)), '2026-12-04');
  assert.equal(day(core.parseDue('周日', SUN)), '2026-12-06');
});

test('周/月边界', () => {
  assert.equal(day(core.parseDue('这周', MON)), '2026-12-06');
  assert.equal(day(core.parseDue('下周', MON)), '2026-12-13');
  assert.equal(day(core.parseDue('周末', MON)), '2026-12-06');
  assert.equal(day(core.parseDue('周末', SUN)), '2026-12-06');
  assert.equal(day(core.parseDue('月底', MON)), '2026-11-30');
  assert.equal(day(core.parseDue('下个月', MON)), '2026-12-31');
});

test('具体日期：过了就顺延到下一年 / 下个月', () => {
  assert.equal(day(core.parseDue('12月1日', MON)), '2026-12-01');
  assert.equal(day(core.parseDue('3月5日', MON)), '2027-03-05');
  assert.equal(day(core.parseDue('15号', MON)), '2026-12-15');
  assert.equal(day(core.parseDue('1号', MON)), '2026-12-01');
});

test('ISO 日期：手动选的日期是绝对的，不跟 created 走', () => {
  assert.equal(day(core.parseDue('2026-12-01', MON)), '2026-12-01');
  assert.equal(day(core.parseDue('2026-12-01', FRI)), '2026-12-01');
  assert.equal(core.parseDue('2026-02-30', MON), 0, '2月30日不能算数');
  assert.equal(core.parseDue('2026-12-6', MON), 0, '必须是补零的 ISO');
});

test('认不出的、不存在的日期一律返回 0，不许瞎提醒', () => {
  assert.equal(core.parseDue('2月30日', MON), 0);
  assert.equal(core.parseDue('32号', MON), 0);
  assert.equal(core.parseDue('有空的时候', MON), 0);
  assert.equal(core.parseDue('', MON), 0);
  assert.equal(core.parseDue(null, MON), 0);
});

test('到期状态：逾期 / 今天 / 未到', () => {
  const t = { created: new Date(2026, 10, 25, 20, 0).getTime(), due: '周五' };
  const st = core.dueState(t, MON.getTime());
  assert.equal(day(st.at), '2026-11-27');
  assert.equal(st.days, 3);
  assert.equal(st.label, '逾期 3 天');
  assert.equal(st.overdue, true);

  const td = { created: MON.getTime(), due: '今天' };
  assert.equal(core.dueState(td, MON.getTime()).days, 0);
  assert.equal(core.dueState(td, MON.getTime()).label, '今天到期');

  const tm = { created: MON.getTime(), due: '明天' };
  assert.equal(core.dueState(tm, MON.getTime()).days, -1);
  assert.equal(core.dueState(tm, MON.getTime()).label, '明天');

  assert.equal(core.dueState({ created: MON.getTime(), due: '没写清' }, MON.getTime()), null);
});

test('提醒点：到期日早上 9 点，当天 9 点后不补', () => {
  const t = { id: 'r1', created: MON.getTime(), due: '明天' };
  const at = core.reminderAt(t, MON.getTime());
  assert.equal(day(at), '2026-12-01');
  assert.equal(d(at).slice(11), '09:00');

  const td = { id: 'r2', created: MON.getTime(), due: '今天' };
  assert.equal(core.reminderAt(td, new Date(2026, 10, 30, 10, 0).getTime()), 0);
  assert.ok(core.reminderAt(td, new Date(2026, 10, 30, 8, 0).getTime()) > 0);

  const iso = { id: 'r3', created: MON.getTime(), due: '2026-12-01' };
  assert.equal(day(core.reminderAt(iso, MON.getTime())), '2026-12-01');
  assert.equal(core.reminderAt({ ...t, done: true }, MON.getTime()), 0);
  assert.equal(core.reminderAt({ ...t, due: '' }, MON.getTime()), 0);
});

test('推到周末：周一推到本周日，周日推到下一个周日', () => {
  assert.equal(day(core.nextWeekendTs(MON.getTime())), '2026-12-06');
  assert.equal(day(core.nextWeekendTs(SUN.getTime())), '2026-12-13');
});

test('卡片匹配分：标签 5、三字 2、二字 1，跳过多次要降权', () => {
  const c = { id: 'x1', scene: '同事临下班让我接个活', tags: ['工作'], next: '先问什么时候要' };
  assert.equal(core.cardScore(c, '#工作 临时'), 5);
  // 四个三字重合（临下班/让我接/我接个/接个活）各 2 分，再叠六个二字重合各 1 分
  assert.equal(core.cardScore({ ...c, tags: [], skips: 0 }, '临下班又让我接个活'), 14);
  assert.equal(core.cardScore({ ...c, tags: [], skips: 0 }, '完全不相关的一句话'), 0);
  assert.equal(core.cardScore({ ...c, tags: [], skips: 3 }, '临下班又让我接个活'), 12);
  assert.equal(core.cardScore({ ...c, next: '' }, '#工作'), 0);
  assert.equal(core.cardScore(c, ''), 0);
});

test('stripRefs 只去 @人 和 #标签', () => {
  assert.equal(core.stripRefs('答应了 @张三 周五给 #工作 方案'), '答应了 周五给 方案');
  assert.equal(core.stripRefs('没有引用的一句话'), '没有引用的一句话');
  // 中文不空格时，@ 只吃名字，不能把「今天/周五」吞进人名
  assert.equal(core.stripRefs('答应@李四今天把报价发过去'), '答应今天把报价发过去');
  assert.equal(core.stripRefs('答应@张三周五给方案'), '答应周五给方案');
});

test('搜索高亮会转义，不生成可执行 HTML', () => {
  const h = core.hl('<img src=x onerror=1> 加班', core.splitTerms('加班'));
  assert.ok(h.indexOf('<mark class="hl">加班</mark>') >= 0);
  assert.ok(h.indexOf('&lt;img') >= 0);
  assert.ok(h.indexOf('<img') < 0);
});

test('老卡回填 people：哪条流水生的卡，就挂在哪个人名下', () => {
  const now = Date.now();
  const d = core.normalize({
    v: 1,
    events: [
      { id: 'e1', ts: now, type: 'flow', text: 'x', tags: [], people: ['p1'], cardId: 'c1' },
      { id: 'e2', ts: now, type: 'flow', text: 'y', tags: [], people: ['p1', 'p2'], cardId: 'c1' },
      { id: 'e3', ts: now, type: 'flow', text: 'z', tags: [], people: ['p9'] }
    ],
    cards: [
      { id: 'c1', scene: 's', next: 'n', tags: [], created: now },
      { id: 'c2', scene: 's', next: 'n', tags: [], created: now },
      { id: 'c3', scene: 's', next: 'n', tags: [], created: now, people: ['p7'] }
    ],
    todos: [], people: [], reviews: [], reports: [], meta: {}
  });
  assert.deepEqual(d.cards[0].people, ['p1', 'p2'], '两条流水的人去重合并');
  assert.deepEqual(d.cards[1].people, [], '没有来源流水的卡给空数组');
  assert.deepEqual(d.cards[2].people, ['p7'], '已有 people 的不动');
  const again = core.normalize(d);
  assert.deepEqual(again.cards[0].people, ['p1', 'p2'], '重复 normalize 不重复叠加');
});

test('放掉的待办不再排提醒', () => {
  const t = { id: 'r9', created: MON.getTime(), due: '明天' };
  assert.ok(core.reminderAt(t, MON.getTime()) > 0);
  assert.equal(core.reminderAt({ ...t, dropped: MON.getTime() }, MON.getTime()), 0);
});

/* 4.4：时刻解析。用户报过「等会下午三点」被定到明天 03:00——原因是中文数字不认、
   裸「3点」按凌晨算。这里把规则钉住，以后改坏会先在这里红。 */
test('时刻：中文数字 + 时段词 + 裸点数', () => {
  const ck = (s, b) => {
    const r = core.parseClock(s, b || new Date(2026, 11, 4, 14, 50, 0));
    return r ? r.time + '|' + r.day : null;
  };
  const T1450 = new Date(2026, 11, 4, 14, 50, 0);   // 下午 2:50，还没到三点
  const T1600 = new Date(2026, 11, 4, 16, 0, 0);    // 已经过了三点

  assert.equal(ck('等会下午三点提醒我', T1450), '15:00|0', '中文三点＝今天 15:00');
  assert.equal(ck('下午三点半提醒我', T1450), '15:30|0');
  assert.equal(ck('等会3点提醒我', T1450), '15:00|0', '裸 3 点按口语算下午，不能落成 03:00');
  assert.equal(ck('等会3点提醒我', T1600), '15:00|1', '过了点才推明天');
  assert.equal(ck('明天下午三点提醒我', T1600), '15:00|1', 'day 只是兜底，真正的日期由「明天」接管');
  assert.equal(ck('晚上三点提醒我', T1450), '03:00|1', '晚上三点是深夜，不是下午');
  assert.equal(ck('晚上十一点提醒我', T1450), '23:00|0');
  assert.equal(ck('凌晨四点半提醒我', T1450), '04:30|1');
  assert.equal(ck('上午三点提醒我', T1450), '03:00|1');
  assert.equal(ck('十二点提醒我', T1450), '12:00|1');
  assert.equal(ck('18点提醒我', T1450), '18:00|0');
  assert.equal(ck('睡前提醒我', T1450), '22:00|0');
  assert.equal(ck('一点小事提醒我一下', T1450), null, '「一点小事」是量词，不是时刻');
  assert.equal(ck('有两点意见提醒我', T1450), null, '「两点意见」是量词，不是时刻');
});

/* 4.5：把「只会认一个点」补全——冒号、中文分钟、整点、三刻、差几分、相对时长、今晚/后半夜。
   基准固定成 2026-12-04 15:20（下午三点二十），过了的点一律推次日。 */
test('时刻：冒号 / 中文分钟 / 整点 / 差几分 / 相对时长', () => {
  const ck = (s) => {
    const r = core.parseClock(s, new Date(2026, 11, 4, 15, 20, 0));
    return r ? r.time + '|' + r.day : null;
  };
  assert.equal(ck('18:30 提醒我'), '18:30|0', '冒号直接读钟表');
  assert.equal(ck('下午3:30 提醒我'), '15:30|0', '带时段词的冒号要换算');
  assert.equal(ck('1:30 提醒我'), '01:30|1', '没时段词的冒号不按口语推下午');
  assert.equal(ck('9:05 提醒我'), '09:05|1');
  assert.equal(ck('三点二十提醒我'), '15:20|0', '「二十」不是量词');
  assert.equal(ck('三点零五提醒我'), '15:05|1', '「零五」＝05 分');
  assert.equal(ck('三点三刻提醒我'), '15:45|0');
  assert.equal(ck('八点整提醒我'), '08:00|1');
  assert.equal(ck('十点一刻提醒我'), '10:15|1');
  assert.equal(ck('今晚八点提醒我'), '20:00|0', '今晚＝晚上，不是早上八点');
  assert.equal(ck('今夜十一点提醒我'), '23:00|0');
  assert.equal(ck('后半夜两点提醒我'), '02:00|1');
  assert.equal(ck('明早八点提醒我'), '08:00|1');
  assert.equal(ck('差十分九点提醒我'), '08:50|1', '差十分九点＝8:50，不是 9:00');
  assert.equal(ck('24点提醒我'), '00:00|1', '24 点落在次日零点');
  assert.equal(ck('20分钟后提醒我'), '15:40|0', '相对时长从「现在」往后数');
  assert.equal(ck('半小时后提醒我'), '15:50|0');
  assert.equal(ck('一个半小时后提醒我'), '16:50|0');
  assert.equal(ck('一刻钟后提醒我'), '15:35|0');
  assert.equal(ck('过十分钟提醒我'), '15:30|0', '「过 N 分钟」不用带「后」');
  assert.equal(ck('三分钟热度'), null, '不是提醒词，不许当时刻');
  assert.equal(ck('一会儿提醒我'), null, '「一会儿」是模糊词，宁可不认');
});

/* 4.6 回归：「5点的时候 / 五点左右」不能被「的、左右」挡掉；
   待办正文要留下人名（@只去符号），卡片用的 stripRefs 仍剥干净。 */
test('时刻：带「的时候 / 左右」；正文留名 vs 剥名', () => {
  const base = new Date(2026, 11, 4, 16, 39, 0);
  const ck = (s) => {
    const r = core.parseClock(s, base);
    return r ? r.time + '|' + r.day : null;
  };
  assert.equal(ck('下午5点的时候'), '17:00|0', '「点的时候」的「的」不能挡时刻');
  assert.equal(ck('下午五点的时候'), '17:00|0');
  assert.equal(ck('五点左右'), '17:00|0', '「左右」是约数，不该排除');

  assert.equal(core.refsToNames('给@胡洁媛 说上网 #工作'), '给胡洁媛 说上网', '待办正文留下人名');
  assert.equal(core.stripRefs('给@胡洁媛 说上网 #工作'), '给 说上网', '卡片标题仍剥干净');

  const e = core.parseEntry('下午五点给@胡洁媛 说想去上网', base);
  assert.equal(e.time, '17:00');
  assert.equal(e.dueWord, '今天');
  assert.ok(e.remindText && e.remindText.indexOf('胡洁媛') >= 0, '提醒正文要带着人名：' + e.remindText);
});

/* 4.10 回归：真浏览器探针里扒出来的六个坑 */
test('「下周六 / 下周日」落在下一周，不被「周六 / 周日」截走', () => {
  /* FRI = 2026-12-04 周五，MON = 2026-11-30 周一 */
  assert.equal(day(core.parseDue('下周六', FRI)), '2026-12-12', '下周六 = 12-12，不是又一个周五/周六当天');
  assert.equal(day(core.parseDue('下周日', FRI)), '2026-12-13', '下周日 = 12-13，不是 12-06');
  assert.equal(day(core.parseDue('下周一', MON)), '2026-12-07');
  assert.equal(day(core.parseDue('下星期三', FRI)), '2026-12-09');
  const e = core.parseEntry('下周六提醒我交周报', FRI);
  assert.equal(e.dueWord, '下周六');
  assert.equal(e.remindText, '交周报');
});

test('「提醒我」没钟点也认成待办；正文摘掉日期词', () => {
  const base = new Date(2026, 11, 19, 16, 51, 0);   // 2026-12-19 周六
  let e = core.parseEntry('提醒我买牛奶', base);
  assert.equal(e.remind, true, '没钟点也是待办意图');
  assert.equal(e.time, '');
  assert.equal(e.remindText, '买牛奶');

  e = core.parseEntry('提醒我明天交话费', base);
  assert.equal(e.remind, true);
  assert.equal(e.dueWord, '明天');
  assert.equal(e.remindText, '交话费', '「明天」进了 due，正文里不留');

  e = core.parseEntry('明天下午3点提醒我给王姐发报价', base);
  assert.equal(e.remindText, '给王姐发报价', '不留「明天 给王姐发报价」');

  e = core.parseEntry('提醒我周五前把报告发了', base);
  assert.equal(e.dueWord, '周五');
  assert.equal(e.remindText, '把报告发了', '「周五前」的「前」跟着日期一起摘');

  e = core.parseEntry('提醒我18点去楼下拿快递', base);
  assert.equal(e.remindText, '去楼下拿快递');
});

test('承诺正文：按时动作才摘「会 / 要」，不把「开会」拆成「开」', () => {
  const base = new Date(2026, 11, 19, 16, 51, 0);
  let c = core.detectCommitment('答应@王姐 周五把方案给她', ['_'], base);
  assert.ok(c);
  assert.equal(c.due, '周五');
  assert.equal(c.dir, 'me');
  assert.equal(c.text, '王姐 把方案给她', '「答应」「周五」都摘掉；人留到真实建档时再摘首名');

  c = core.detectCommitment('答应@王姐 周五开会', ['_'], base);
  assert.equal(c.text, '王姐 开会', '「开会」的「会」不能被当承诺助词摘掉');
});

test('经验卡的「该写卡时刻」：教训口吻才提示', () => {
  let l = core.lessonOf('同事临下班让我接个活，下次先问什么时候要');
  assert.ok(l);
  assert.equal(l.scene, '同事临下班让我接个活');
  assert.equal(l.next, '下次先问什么时候要');

  l = core.lessonOf('以后别在下班前十分钟给同事接活');
  assert.ok(l);
  assert.equal(l.scene, '以后别在下班前十分钟给同事接活', '整句都是规矩时先当场景带进去');
  assert.equal(l.next, '', '「下次怎么做」留给他自己写短句');

  assert.equal(core.lessonOf('今天把阳台的花浇了'), null, '普通流水不提示');
  assert.equal(core.lessonOf('下次'), null, '太短不算');

  const score = core.cardScore({ scene: '给客户报价', next: '先问预算', tags: [] }, '客户报价');
  assert.ok(score >= 3, '「客户报价」撞「给客户报价」要过线（现在是 ' + score + ' 分）');
});

