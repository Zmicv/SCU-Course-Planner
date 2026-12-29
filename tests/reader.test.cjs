const test = require('node:test');
const assert = require('node:assert/strict');
const { makePage } = require('./page.cjs');

function setup(t) {
  const page = makePage();
  t.after(() => page.window.close());
  return { ...page, reader: page.window.scuPage, rows: page.table.tBodies[0].rows };
}

test('recognizes the free course frame and distinguishes teaching groups with the same name', t => {
  const { reader, table, rows, frame, doc, query, submit } = setup(t);
  assert.equal(reader.demo, false);
  const page = reader.getPage();
  for (const [key, element] of Object.entries({ frame, doc, table, query, submit })) {
    assert.equal(page[key], element);
  }
  const courses = reader.read(table);
  assert.deepEqual(Array.from(courses, c => [c.code, c.name, c.teacher, c.seats]), [
    ['900000001_01', '示例课程', '周老师', 2],
    ['900000001_02', '示例课程', '吴老师', 0],
    ['900000002_01', '艺术欣赏', '唐老师', 3]
  ]);
  assert.equal(courses[0].term, '2026-2027-2-1');
  assert.equal(courses[0].box, rows[0].querySelector('input'));
  assert.equal(courses[0].time, '周二 3–4 节');
  assert.equal(courses[0].place, '模拟教室');
  assert.equal(reader.same(courses[0], courses[1]), false);
  assert.ok(courses.every(c => c.direct));
});

test('keeps course identity after a redraw and vacancy change but detects changed course details', t => {
  const { reader, table, rows } = setup(t);
  const first = reader.read(table)[0];
  const saved = reader.identity(first);
  rows[0].replaceWith(rows[0].cloneNode(true));
  rows[0].cells[8].textContent = '7/25';
  const fresh = reader.read(table)[0];
  assert.notEqual(first.box, fresh.box);
  assert.equal(reader.visible(first.box), false);
  assert.ok(reader.same(saved, fresh));
  for (const key of ['id', 'code', 'name', 'teacher', 'time', 'place']) {
    assert.equal(reader.same(saved, { ...fresh, [key]: 'changed' }), false, key);
  }
});

test('skips mismatched identifiers, malformed terms and ambiguous checkbox cells', t => {
  const { reader, table, rows } = setup(t);
  rows[0].cells[2].textContent = '示例课程(900000001_02)';
  rows[1].querySelector('input').id = '900000001_02_2026-2027';
  rows[2].cells[0].append(rows[2].querySelector('input').cloneNode(true));
  assert.equal(reader.read(table).length, 0);
});

test('does not count additional timetable rows as teaching groups', t => {
  const { reader, table, rows } = setup(t);
  const row = rows[0];
  for (const cell of Array.from(row.cells).slice(0, 14)) cell.rowSpan = 2;
  const extra = table.tBodies[0].insertRow(1);
  extra.insertCell().textContent = '周四 1–2 节';
  extra.insertCell().textContent = '模拟教室 2';
  assert.deepEqual(Array.from(reader.read(table), c => c.code),
    ['900000001_01', '900000001_02', '900000002_01']);
});

test('parses unambiguous seat counts and does not infer seats from enrollment or placeholders', t => {
  const { reader, table, rows } = setup(t);
  rows[0].cells[2].textContent = '示例课程 （ 900000001_01 ）';
  table.tHead.rows[0].cells[8].textContent = '课余量 ／ 已选人数';
  for (const [text, seats] of [
    ['0/42', 0], ['12 ／ 点击查看', 12], ['26', 26], ['3 / 20', 3],
    ['待查询', null], ['点击查看/12', null], ['-1/9', null], ['1.5', null], ['', null]
  ]) {
    rows[0].cells[8].textContent = text;
    assert.equal(reader.read(table)[0].seats, seats, text);
  }
});

test('classifies enrollment mode independently of the seat count', t => {
  const { reader, table, rows } = setup(t);
  rows[0].cells[9].textContent = '抽签式';
  rows[1].cells[10].textContent = '只退不选';
  rows[2].cells[10].textContent = '只选不退';
  assert.deepEqual(Array.from(reader.read(table), c => c.direct), [false, false, true]);
});

test('refuses to interpret a missing or unexpected header', t => {
  const { reader, table } = setup(t);
  const head = table.tHead.rows[0];
  head.cells[7].textContent = '未知列';
  assert.throws(() => reader.read(table), /列/);
  head.cells[8].textContent = '已选人数';
  assert.throws(() => reader.read(table), /课余量/);
});

test('rejects hidden frames, tables, controls, duplicates and changed button labels', t => {
  const { reader, frame, table, query, submit } = setup(t);
  for (const el of [frame, table, query, submit]) {
    el.hidden = true;
    assert.throws(() => reader.getPage());
    el.hidden = false;
  }
  const duplicate = query.cloneNode(true);
  query.after(duplicate);
  assert.throws(() => reader.getPage());
  duplicate.remove();
  submit.textContent = '退课';
  assert.throws(() => reader.getPage());
  submit.textContent = ' 提 交 ';
  assert.equal(reader.getPage().submit, submit);
});

test('ignores hidden rows and rejects disabled or obscured controls', t => {
  const { reader, table, rows, query, submit } = setup(t);
  rows[1].style.display = 'none';
  assert.deepEqual(Array.from(reader.read(table), c => c.code), ['900000001_01', '900000002_01']);
  const box = rows[0].querySelector('input');
  assert.ok(reader.enabled(box));
  box.style.visibility = 'hidden';
  assert.equal(reader.enabled(box), false);
  box.style.visibility = '';
  box.parentNode.setAttribute('aria-disabled', 'true');
  assert.equal(reader.enabled(box), false);
  submit.disabled = true;
  query.style.pointerEvents = 'none';
  assert.equal(reader.enabled(submit), false);
  assert.equal(reader.enabled(query), false);
});

test('stops recognizing the page after switching tabs, changing origin or redirecting to login', t => {
  const { reader, doc, dom, window } = setup(t);
  const free = doc.URL;
  for (const url of [free.replace('freeCourse', 'other'), free.replace('http:', 'https:'), 'about:blank']) {
    doc.URL = url;
    assert.throws(() => reader.getPage(), /自由选课/);
  }
  doc.URL = free;
  assert.ok(reader.getPage());
  const original = window.location.href;
  for (const url of [new URL('/login', original).href, original.replace('zhjw.scu.edu.cn', 'example.org')]) {
    dom.reconfigure({ url });
    assert.equal(reader.allowed(), false);
    assert.throws(() => reader.getPage());
  }
});

test('tracks course selection in both documents separately from search preferences', t => {
  const { reader, doc, window, rows } = setup(t);
  const page = reader.getPage();
  const initial = reader.preferences(page);
  const box = rows[0].querySelector('input');
  box.checked = true;
  assert.equal(reader.preferences(page), initial);
  doc.getElementById('kch').value = '900000001';
  assert.notEqual(reader.preferences(page), initial);
  window.document.body.insertAdjacentHTML('beforeend',
    '<input type="checkbox" checked><input type="radio" value="900000003_01_2026-2027-2-1" checked>');
  const marked = reader.checked();
  assert.equal(marked.length, 2);
  assert.ok(marked.includes(box));
  assert.ok(marked.includes(window.document.querySelector('input[type=radio]')));
});

test('detects expired sessions, queues, rate limits and verification prompts in either document', t => {
  const { reader, doc, window } = setup(t);
  const page = reader.getPage();
  for (const document of [window.document, doc]) {
    const notice = document.createElement('div');
    document.body.append(notice);
    for (const message of ['登录已失效', '请重新登录', '会话已过期', '正在排队', '操作过于频繁', '请输入验证码', '滑块验证']) {
      notice.textContent = message;
      assert.throws(() => reader.guards(page), /手动检查/, message);
    }
    for (const html of ['<input type="password">', '<input id="userCaptcha">', '<div class="geetest_panel"></div>']) {
      notice.innerHTML = html;
      assert.throws(() => reader.guards(page), /手动检查/);
    }
    notice.hidden = true;
    assert.equal(reader.guards(page).length, 0);
  }
});

test('reports visible dialogs once, ignoring nested panels and closed dialogs', t => {
  const { reader, doc, window } = setup(t);
  const page = reader.getPage();
  window.document.body.insertAdjacentHTML('beforeend',
    '<dialog>请输入验证码</dialog><dialog open><div role="dialog">确认选课</div></dialog>');
  doc.body.insertAdjacentHTML('beforeend', '<div class="modal" style="display:none"></div><div role="alertdialog">提示</div>');
  const dialogs = reader.guards(page);
  assert.equal(dialogs.length, 2);
  assert.equal(dialogs[0], window.document.querySelector('dialog[open]'));
  assert.equal(dialogs[1], doc.querySelector('[role=alertdialog]'));
});
