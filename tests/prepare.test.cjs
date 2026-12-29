const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { makePage } = require('./page.cjs');

const source = readFileSync(join(__dirname, '../extension/prepare.js'), 'utf8');
const codes = { kind: 'codes', codes: ['900000001_01', '900000002_01'], rules: { avoid: true } };
const category = { kind: 'category', category: '美育课程', rules: { avoid: true } };

function setup(t) {
  const page = makePage();
  const { window, doc, query, submit } = page;
  t.after(() => window.close());
  const outer = window.document;
  outer.body.insertAdjacentHTML('afterbegin', `
    <ul>
      <li id="jhxk"><a href="#iframe-jh">推荐选课</a></li>
      <li id="zyxk" class="active"><a href="#iframe-xk">自由选课</a></li>
    </ul>`);
  doc.body.insertAdjacentHTML('afterbegin', `
    <select id="kclbdm"><option>全部</option><option>公选课</option></select>
    <select id="kclbdm2">
      <option value="">全部</option><option value="a">美育课程拓展</option>
      <option value="b">美育课程</option><option value="c">通识课</option>
    </select>
    <select id="kkxsh"><option>全部</option><option>示例学院</option></select>
    <input id="kcm"><input id="skjs"><input id="hasSeats" type="checkbox" checked>
    <table id="courseTable"></table>`);
  const el = id => doc.getElementById(id);
  for (let period = 1; period <= 12; period++) {
    const row = el('courseTable').insertRow();
    for (let day = 1; day <= 7; day++) row.insertCell().id = day + '_' + period;
  }
  const link = outer.querySelector('#zyxk a');
  const counts = { switch: 0, query: 0, submit: 0, input: 0, change: 0 };
  link.onclick = event => { event.preventDefault(); counts.switch++; };
  query.onclick = () => counts.query++;
  submit.onclick = () => counts.submit++;
  doc.oninput = () => counts.input++;
  doc.onchange = () => counts.change++;
  const freeUrl = doc.URL;
  function switchPage(recommended) {
    doc.URL = recommended ? freeUrl.replace('freeCourse', 'planCourse') + '?test=1' : freeUrl;
    outer.getElementById('jhxk').classList.toggle('active', recommended);
    outer.getElementById('zyxk').classList.toggle('active', !recommended);
  }
  window.eval(source);
  return { ...page, ...window.ScuPrepare, el, outer, counts, link, switchPage };
}

test('reuses the current free page, sets an exact category by text and fires no actions', async t => {
  const { openFree, configure, doc, el, counts } = setup(t);
  const current = await openFree({ active: () => true });
  assert.equal(current.doc, doc);
  assert.equal(configure(current, category).doc, doc);
  assert.equal(el('kclbdm2').value, 'b');
  configure(current, category);
  assert.equal(el('hasSeats').checked, true);
  assert.deepEqual(counts, { switch: 0, query: 0, submit: 0, input: 0, change: 0 });
});

test('clicks the one free tab once, waiting for delayed controls and timetable', async t => {
  const { openFree, counts, link, switchPage, doc, el } = setup(t);
  const schedule = el('courseTable');
  schedule.remove();
  switchPage(true);
  link.addEventListener('click', () => {
    setTimeout(() => switchPage(false), 120);
    setTimeout(() => doc.body.append(schedule), 230);
  });
  const current = await openFree({ timeoutMs: 2000 });
  assert.equal(current.doc, doc);
  assert.equal(schedule.isConnected, true);
  assert.deepEqual(counts, { switch: 1, query: 0, submit: 0, input: 0, change: 0 });
});

test('cancellation before and during the switch and a timeout prevent retries', async t => {
  const { openFree, counts, switchPage } = setup(t);
  switchPage(true);
  await assert.rejects(openFree({ active: () => false }), /取消/);
  assert.equal(counts.switch, 0);
  await assert.rejects(openFree({ active: () => !counts.switch }), /取消/);
  assert.equal(counts.switch, 1);
  await assert.rejects(openFree({ timeoutMs: 240 }), /超时/);
  assert.equal(counts.switch, 2);
  assert.equal(counts.submit, 0);
});

test('refuses unfamiliar, duplicate or renamed navigation links', async t => {
  const { openFree, link, switchPage, counts } = setup(t);
  switchPage(true);
  link.href = '#iframe-unknown';
  await assert.rejects(openFree(), /入口/);
  link.setAttribute('href', '#iframe-xk');
  link.textContent = '推荐选课';
  await assert.rejects(openFree(), /入口/);
  link.textContent = '自由选课';
  link.after(link.cloneNode(true));
  await assert.rejects(openFree(), /入口/);
  assert.equal(counts.switch, 0);
});

test('checks both documents for blockers, dialogs and checked courses before switching', async t => {
  const { openFree, doc, outer, counts, switchPage, table } = setup(t);
  switchPage(true);
  for (const target of [doc, outer]) {
    const warning = target.createElement('div');
    target.body.append(warning);
    for (const html of ['请先登录', '登录已失效', '请输入验证码', '正在排队', '请求过于频繁',
      '<input type="password">', '<dialog open>提示</dialog>']) {
      warning.innerHTML = html;
      await assert.rejects(openFree(), /检查/);
    }
    warning.remove();
  }
  table.querySelector('input').checked = true;
  await assert.rejects(openFree(), /勾选/);
  assert.equal(counts.switch, 0);
});

test('halts on a prompt arriving during the tab switch', async t => {
  const { openFree, doc, link, counts, switchPage } = setup(t);
  switchPage(true);
  link.addEventListener('click', () => {
    switchPage(false);
    doc.body.insertAdjacentHTML('beforeend', '<div role="dialog">确认操作</div>');
  });
  await assert.rejects(openFree(), /弹窗/);
  assert.equal(counts.switch, 1);
  assert.equal(counts.query, 0);
});

test('code plans clear only their own search and never change other filters', async t => {
  const { openFree, configure, el, counts } = setup(t);
  const current = await openFree();
  el('kch').value = '900000002';
  configure(current, codes);
  assert.equal(el('kch').value, '');
  assert.equal(el('hasSeats').checked, true);
  assert.equal(el('kclbdm2').value, '');
  el('kch').value = '900000003';
  assert.throws(() => configure(current, codes), /保留/);
  assert.equal(el('kch').value, '900000003');
  el('kch').value = '900000001';
  el('kclbdm2').value = 'b';
  assert.throws(() => configure(current, codes), /保留/);
  assert.equal(el('kch').value, '900000001');
  assert.equal(el('kclbdm2').value, 'b');
  assert.deepEqual(counts, { switch: 0, query: 0, submit: 0, input: 0, change: 0 });
});

test('category plans respect all existing search fields and other categories', async t => {
  const { openFree, configure, el } = setup(t);
  const current = await openFree();
  for (const id of ['kcm', 'skjs', 'kch', 'kclbdm', 'kkxsh', 'kclbdm2']) {
    const field = el(id);
    const initial = field.value;
    field.value = field.tagName === 'SELECT' ? field.options[1].value : '用户输入';
    const saved = field.value;
    assert.throws(() => configure(current, category), /保留/, id);
    assert.equal(field.value, saved);
    if (id !== 'kclbdm2') assert.equal(el('kclbdm2').value, '');
    field.value = initial;
  }
});

test('rejects malformed plans and unavailable or ambiguous category choices', async t => {
  const { openFree, configure, el } = setup(t);
  const current = await openFree();
  for (const plan of [null, { kind: 'other' }, { ...codes, codes: [] }, { ...codes, codes: new Array(1) },
    { ...codes, codes: ['900000001'] }, ...['全部', '美育', '课程'].map(value => ({ ...category, category: value }))]) {
    assert.throws(() => configure(current, plan));
  }
  const option = el('kclbdm2').options[2];
  option.disabled = true;
  assert.throws(() => configure(current, category), /唯一/);
  option.disabled = false;
  option.value = 'a';
  assert.throws(() => configure(current, category), /唯一/);
  option.value = 'b';
  option.after(option.cloneNode(true));
  assert.throws(() => configure(current, category), /唯一/);
  assert.equal(el('kclbdm2').value, '');
});

test('restores the original category if the reader cannot verify it', async t => {
  const { openFree, configure, el, window } = setup(t);
  const current = await openFree();
  window.scuPage.categories = () => ({ category2: '通识课' });
  assert.throws(() => configure(current, category), /核实/);
  assert.equal(el('kclbdm2').value, '');
});

test('requires all 84 timetable coordinates when avoiding conflicts', async t => {
  const { openFree, configure, el } = setup(t);
  const current = await openFree();
  el('7_12').remove();
  assert.throws(() => configure(current, category), /课表不完整/);
  assert.equal(el('kclbdm2').value, '');
  configure(current, { ...category, rules: { avoid: false } });
  assert.equal(el('kclbdm2').value, 'b');
});

test('checks for new selections, prompts and stale page references again before writing', async t => {
  const { openFree, configure, el, table, doc } = setup(t);
  const current = await openFree();
  const box = table.querySelector('input');
  box.checked = true;
  assert.throws(() => configure(current, category), /勾选/);
  box.checked = false;
  const notice = doc.createElement('span');
  notice.textContent = '登录已过期';
  doc.body.append(notice);
  assert.throws(() => configure(current, category), /检查/);
  notice.remove();
  table.replaceWith(table.cloneNode(true));
  assert.throws(() => configure(current, category), /变化/);
  assert.equal(el('kclbdm2').value, '');
});
