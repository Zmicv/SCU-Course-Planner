const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { makePage } = require('./page.cjs');

const scripts = ['confirm', 'schedule', 'runner'].map(name =>
  readFileSync(join(__dirname, '../extension', name + '.js'), 'utf8'));

function setup(t) {
  const { window, doc, table, query, submit } = makePage();
  t.after(() => window.close());
  for (const source of scripts) window.eval(source);
  const { document, scuPage } = window;
  const targets = scuPage.read(table).map(scuPage.identity);
  const history = { queries: [], submissions: [], confirmations: 0, reports: [], states: [] };
  const runner = new window.ScuCourseRunner((message, active, warning, state) => {
    history.reports.push(message);
    history.states.push({ ...state, codes: Array.from(state.codes) });
  });
  const rows = table.tBodies[0].rows;
  const checked = () => Array.from(scuPage.checked(), el => el.value);
  const redraw = () => {
    const body = table.tBodies[0];
    body.replaceChildren(...Array.from(body.rows, row => row.cloneNode(true)).reverse());
  };
  query.addEventListener('click', () => history.queries.push(Date.now()));
  query.onclick = redraw;
  submit.addEventListener('click', () => history.submissions.push(checked()));
  submit.onclick = () => {
    const dialog = document.createElement('dialog');
    const list = targets.filter(target => checked().includes(target.code))
      .map(target => target.name + '(' + target.code + ')').join('、');
    dialog.innerHTML = '<h2>确认选课</h2><p>确定选择 ' + list +
      ' 吗？</p><button>取消</button><button>确定</button>';
    dialog.lastElementChild.onclick = () => {
      history.confirmations++;
      dialog.remove();
    };
    dialog.open = true;
    document.body.append(dialog);
  };
  async function until(condition) {
    const deadline = Date.now() + 4000;
    while (!condition()) {
      if (Date.now() > deadline) assert.fail('等待超时，最近状态 ' + history.reports.at(-1));
      await delay(20);
    }
  }
  const start = (indices, options) => runner.start({ targets: indices.map(i => targets[i]), ...options });
  return { window, doc, table, rows, history, query, submit, checked, redraw, runner, start, until,
    done: () => until(() => !runner.active) };
}

// Start with no visible courses. Only the next query supplies rows, in their original order.
function loadOnQuery({ table, rows, query }) {
  const body = table.tBodies[0];
  const result = Array.from(rows, row => row.cloneNode(true));
  body.replaceChildren();
  query.onclick = () => body.replaceChildren(...result);
}

function categoryOptions(doc, primary = '全部', secondary = '全部') {
  for (const [id, label] of [['kclbdm', primary], ['kclbdm2', secondary]]) {
    const select = doc.createElement('select');
    select.id = id;
    select.add(new doc.defaultView.Option(label, label === '全部' ? '' : '01'));
    doc.body.prepend(select);
  }
}

test('快速模式直接提交页面已显示有余量的预设教学班', async t => {
  const { start, history, done } = setup(t);
  start([2], { fast: true });
  await done();
  assert.equal(history.queries.length, 0);
  assert.deepEqual(history.submissions, [['900000002_01']]);
  assert.equal(history.confirmations, 1);
});

test('输入完整教学班编号时自动查询课程号，跳过同课程的其他班', async t => {
  const page = setup(t);
  const { doc, rows, query, start, history, done } = page;
  rows[1].cells[8].textContent = '2/点击查看';
  loadOnQuery(page);
  let courseNumber;
  query.addEventListener('click', () => { courseNumber = doc.getElementById('kch').value; });
  start([], { searchCode: '900000001_02' });
  await done();
  assert.equal(courseNumber, '900000001');
  assert.deepEqual(history.submissions, [['900000001_02']]);
  assert.equal(history.confirmations, 1);
});

test('编号计划限定 1 至 12 个唯一班号，不能和其他选课方式混用', t => {
  const { history, start, runner } = setup(t);
  const codes = Array.from({ length: 13 }, (_, i) => '900000001_' + (i + 10));
  for (const invalid of [[], null, '900000001_01', ['900000001'], ['900000001_0X'], codes, [codes[0], codes[0]]]) {
    start([], { searchCodes: invalid });
    assert.equal(runner.active, false);
  }
  start([0], { searchCodes: [codes[0]] });
  start([], { searchCodes: [codes[0]], searchCode: codes[1] });
  start([], { searchCodes: [codes[0]], category: true });
  assert.equal(history.queries.length, 0);
  start([], { searchCodes: codes.slice(0, 12) });
  assert.equal(history.queries.length, 1);
  runner.stop();
});

test('同一课程的班号按预设顺序合并查询，不按返回顺序或批量选择', async t => {
  const page = setup(t);
  const { rows, start, history, done } = page;
  rows[1].cells[8].textContent = '1/点击查看';
  loadOnQuery(page);
  start([], { searchCodes: ['900000001_02', '900000002_01', '900000001_01'], batch: true });
  await done();
  assert.equal(history.queries.length, 1);
  assert.deepEqual(history.submissions, [['900000001_02']]);
  assert.equal(history.confirmations, 1);
});

test('按不同课程号依次轮询，跳过同名其他班和课表冲突，下一轮再选首个志愿', async t => {
  const { doc, rows, start, history, query, done } = setup(t);
  doc.body.insertAdjacentHTML('beforeend', '<table id="courseTable"><tr>' +
    '<td id="3_5">已有课程</td><td id="3_6"></td><td id="4_7"></td><td id="4_8"></td></tr></table>');
  const subjects = [];
  query.addEventListener('click', () => {
    subjects.push(doc.getElementById('kch').value);
    if (subjects.length === 3) rows[1].cells[8].textContent = '1/点击查看';
  });
  start([], { searchCodes: ['900000001_02', '900000002_01'], interval: 1,
    rules: { days: [2, 3, 4], from: 3, to: 8, places: ['模拟教室'], avoid: true } });
  await done();
  assert.deepEqual(subjects, ['900000001', '900000002', '900000001']);
  assert.ok(history.queries.slice(1).every((time, i) => time - history.queries[i] >= 990));
  assert.deepEqual(history.submissions, [['900000001_02']]);
  assert.equal(history.confirmations, 1);
  assert.deepEqual(history.states.at(-1), { sent: true, codes: ['900000001_02'], count: 3 });
});

test('多志愿查询后若有人修改课程号，停止且不覆盖其输入', async t => {
  const { doc, start, history, done } = setup(t);
  start([], { searchCodes: ['900000001_01', '900000002_01'] });
  const input = doc.getElementById('kch');
  input.value = '900000003';
  await done();
  assert.match(history.reports.at(-1), /查询条件/);
  assert.equal(input.value, '900000003');
  assert.deepEqual(history.submissions, []);
});

test('查询、勾选、提交、确认各阶段都可取消，后续点击全部停止', async t => {
  for (const cancelAt of ['start', 'query', 'check', 'submit']) {
    const { start, query, doc, submit, history, done } = setup(t);
    let allowed = cancelAt !== 'start';
    let checks = 0;
    query.addEventListener('click', () => { if (cancelAt === 'query') allowed = false; });
    doc.addEventListener('change', () => {
      checks++;
      if (cancelAt === 'check') allowed = false;
    });
    submit.addEventListener('click', () => { if (cancelAt === 'submit') allowed = false; });
    start([], { searchCodes: ['900000001_01'], canAct: () => allowed });
    await done();
    assert.match(history.reports.at(-1), /取消|失效/);
    assert.equal(history.queries.length, cancelAt === 'start' ? 0 : 1);
    assert.equal(checks, ['check', 'submit'].includes(cancelAt) ? 1 : 0);
    assert.equal(history.submissions.length, cancelAt === 'submit' ? 1 : 0);
    assert.equal(history.confirmations, 0);
  }
});

test('绝对截止时间限制启动和二次确认，提交编号保留到最终报告', async t => {
  const { window, submit, start, history, done } = setup(t);
  const deadline = Date.now() + 5000;
  start([0], { deadline, at: deadline + 1000 });
  assert.equal(history.queries.length, 0);
  submit.addEventListener('click', () => { window.Date.now = () => deadline; });
  start([], { searchCodes: ['900000001_01'], deadline });
  await done();
  assert.equal(history.confirmations, 0);
  assert.deepEqual(history.states[0], { sent: false, codes: [], count: 0 });
  const sent = { sent: true, codes: ['900000001_01'], count: 1 };
  assert.deepEqual(history.states.at(-2), sent);
  assert.deepEqual(history.states.at(-1), sent);
  assert.match(history.reports.at(-1), /截止时间/);
});

test('按课程类别 2 从空表查询，只选首个类别完全匹配的班', async t => {
  const page = setup(t);
  const { doc, rows, start, history, done } = page;
  categoryOptions(doc, '全部', '美育课程');
  rows[0].cells[5].textContent = '非美育课程';
  rows[1].cells[5].textContent = rows[2].cells[5].textContent = '美育课程';
  rows[1].cells[8].textContent = '1/点击查看';
  loadOnQuery(page);
  start([], { category: true });
  await done();
  assert.equal(history.queries.length, 1);
  assert.deepEqual(history.submissions, [['900000001_02']]);
  assert.equal(history.confirmations, 1);
});

test('按课程类别及时间地点捡漏，不选类别、时段或教室不符的班', async t => {
  const page = setup(t);
  const { doc, rows, start, history, done } = page;
  categoryOptions(doc, '选修');
  rows[1].cells[8].textContent = '2/点击查看';
  rows[1].cells[15].textContent = '其他校区';
  for (const row of rows) row.cells[14].textContent = '2-13周 / 星期四 / 7~8节';
  rows[0].cells[14].textContent = '2-13周 / 星期四 / 5~6节';
  for (const [code, column, value] of [['900000003_01', 4, '非选修'], ['900000004_01', 14, '2-13周 / 星期三 / 7~8节']]) {
    const wrong = rows[rows.length - 1].cloneNode(true);
    wrong.cells[column].textContent = value;
    wrong.cells[2].textContent = '示例课程(' + code + ')';
    wrong.querySelector('input').id = code + '_2026-2027-2-1';
    wrong.querySelector('input').value = wrong.dataset.course = code;
    rows[0].before(wrong);
  }
  loadOnQuery(page);
  start([], { category: true, rules: { days: [4], from: 7, to: 8, places: ['模拟教室'], avoid: false } });
  await done();
  assert.deepEqual(history.submissions, [['900000002_01']]);
  assert.equal(history.confirmations, 1);
});

test('没有指定类别时不可按全部课程捡漏', async t => {
  const { doc, start, history, done } = setup(t);
  categoryOptions(doc);
  start([], { category: true });
  await done();
  assert.deepEqual(history.submissions, []);
});

test('只更新表头和加载提示时不按旧余量提交', async t => {
  const { table, query, start, history, checked, runner } = setup(t);
  query.onclick = () => {
    table.tHead.rows[0].cells[0].textContent = '选择 ';
    table.tBodies[0].insertRow().insertCell().textContent = '加载中…';
  };
  start([0]);
  await delay(440);
  runner.stop();
  assert.equal(history.queries.length, 1);
  assert.deepEqual(checked(), []);
  assert.deepEqual(history.submissions, []);
});

test('到点开始，按预设优先级提交一门，重绘与重复启动不重复提交', async t => {
  const { history, start, redraw, done } = setup(t);
  const at = Date.now() + 250;
  start([1, 0, 2], { at });
  start([2]);
  assert.equal(history.queries.length, 0);
  await done();
  redraw();
  await delay(160);
  assert.equal(history.queries.length, 1);
  assert.ok(history.queries[0] >= at);
  assert.deepEqual(history.submissions, [['900000001_01']]);
  assert.equal(history.confirmations, 1);
});

test('批量选不同课程，同一课程的两个可选班只提交优先的班', async t => {
  const { rows, history, start, done } = setup(t);
  rows[1].cells[8].textContent = '1/点击查看';
  start([1, 0, 2], { batch: true });
  await done();
  assert.deepEqual(history.submissions, [['900000002_01', '900000001_02']]);
  assert.equal(history.confirmations, 1);
});

test('同名 01 班有余量也不代选，02 班放出名额才提交', async t => {
  const { rows, history, start, until, checked, done } = setup(t);
  start([1]);
  await until(() => history.reports.some(text => text.includes('暂无可选名额')));
  assert.deepEqual(checked(), []);
  rows[1].cells[8].textContent = '1/点击查看';
  await done();
  assert.deepEqual(history.submissions, [['900000001_02']]);
  assert.equal(history.confirmations, 1);
});

test('弹窗带有错误的课序号，保留弹窗且不重试', async t => {
  const { window, submit, history, start, done } = setup(t);
  submit.addEventListener('click', () => {
    window.document.querySelector('dialog p').textContent = '确定选择 示例课程(900000001_02) 吗？';
  });
  start([0]);
  await done();
  assert.ok(window.document.querySelector('dialog[open]'));
  assert.equal(history.submissions.length, 1);
  assert.equal(history.confirmations, 0);
  assert.match(history.reports.at(-1), /弹窗/);
});

test('发现用户已勾选课程，不查询也不提交', t => {
  const { rows, start, history, checked, runner } = setup(t);
  rows[2].querySelector('input').click();
  start([0]);
  assert.equal(runner.active, false);
  assert.equal(history.queries.length, 0);
  assert.equal(history.submissions.length, 0);
  assert.deepEqual(checked(), ['900000002_01']);
});

test('勾选后出现验证码，停止且不提交', async t => {
  const { window, start, history, done } = setup(t);
  const frame = window.document.querySelector('iframe');
  frame.contentDocument.addEventListener('change', () => {
    window.document.body.insertAdjacentHTML('beforeend', '<input placeholder="验证码">');
  });
  start([0]);
  await done();
  assert.match(history.reports.at(-1), /验证/);
  assert.equal(history.submissions.length, 0);
});

test('查询未收到新表格，超时后不使用已有余量', async t => {
  const { window, start, history, query, checked, done } = setup(t);
  query.onclick = null;
  start([0]);
  window.Date.now = () => Date.now() + 13000;
  await done();
  assert.equal(history.queries.length, 1);
  assert.match(history.reports.at(-1), /未收到/);
  assert.deepEqual(checked(), []);
  assert.equal(history.submissions.length, 0);
});

test('已勾选时手动停止，不再点击提交', async t => {
  const { start, history, runner, checked, until } = setup(t);
  start([0]);
  await until(() => checked().length);
  runner.stop();
  await delay(220);
  assert.equal(history.submissions.length, 0);
});

test('连续两轮空结果后第三次查询才放号，查询间隔生效且只提交一次', async t => {
  const { window, doc, rows, table, query, start, history, done, until, runner } = setup(t);
  categoryOptions(doc, '全部', '通识课');
  const offered = rows[1].cloneNode(true);
  offered.cells[8].textContent = '1/点击查看';
  const body = table.tBodies[0];
  function empty() {
    body.innerHTML = '<tr><td colspan="16">未查询到记录！</td></tr>';
  }
  empty();
  query.onclick = () => history.queries.length < 3 ? empty() : body.replaceChildren(offered);
  let offset = 0;
  window.Date.now = () => Date.now() + offset;
  start([], { category: true, interval: 15 });
  for (let i = 1; i <= 2; i++) {
    await until(() => runner.phase === 'watch' && history.queries.length === i);
    assert.equal(history.submissions.length, 0);
    runner.tick();
    assert.equal(history.queries.length, i);
    offset += 15100;
    runner.tick();
  }
  await done();
  assert.equal(history.queries.length, 3);
  assert.deepEqual(history.submissions, [['900000001_02']]);
  assert.equal(history.confirmations, 1);
});

test('每秒查询时等上一轮空结果返回，第二轮放号只选一门并提交一次', async t => {
  // A fast response tests the interval itself. A response slower than 1 s tests serialization.
  for (const latency of [20, 1150]) {
    const { window, doc, table, rows, query, start, history, done } = setup(t);
    categoryOptions(doc, '全部', '通识课');
    const available = [rows[0], rows[2]];
    const body = table.tBodies[0];
    body.replaceChildren();
    let pending = 0, peak = 0;
    query.onclick = () => {
      const first = history.queries.length === 1;
      peak = Math.max(peak, ++pending);
      window.setTimeout(() => {
        if (first) body.innerHTML = '<tr><td colspan="16">未查询到记录！</td></tr>';
        else body.replaceChildren(...available);
        pending--;
      }, first ? latency : 20);
    };
    start([], { category: true, interval: 1 });
    await done();
    assert.equal(history.queries.length, 2, history.reports.at(-1));
    assert.ok(history.queries[1] - history.queries[0] >= 990);
    assert.equal(peak, 1);
    assert.deepEqual(history.submissions, [['900000001_01']]);
    assert.equal(history.confirmations, 1);
  }
});

test('查询加载层消失前不勾选，之后使用新结果', async t => {
  const { window, query, start, history, checked, done } = setup(t);
  const loading = window.document.createElement('div');
  loading.className = 'layui-layer layui-layer-loading';
  query.addEventListener('click', () => window.document.body.append(loading));
  start([0]);
  await delay(110);
  assert.deepEqual(checked(), []);
  loading.remove();
  await done();
  assert.equal(history.confirmations, 1);
});

test('定时启动后更改筛选或超过截止时刻，不能补点', async t => {
  const { window, doc, runner, start, history } = setup(t);
  start([0], { at: Date.now() + 10000, fast: true });
  doc.getElementById('kch').value = '900000002';
  runner.tick();
  assert.match(history.reports.at(-1), /查询条件/);
  start([0], { at: Date.now() + 10000, fast: true, minutes: 5 });
  window.Date.now = () => Date.now() + 311000;
  runner.tick();
  assert.match(history.reports.at(-1), /时间已到/);
  assert.equal(history.queries.length, 0);
  assert.equal(history.submissions.length, 0);
});
