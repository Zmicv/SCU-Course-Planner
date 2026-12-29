const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { makePage } = require('./page.cjs');

const script = name => readFileSync(join(__dirname, '../extension', name + '.js'), 'utf8');
const sources = ['confirm', 'schedule', 'runner', 'prepare'].map(script);
const launch = script('launch');

function channel() {
  const listeners = new Set();
  return {
    addListener: fn => listeners.add(fn),
    removeListener: fn => listeners.delete(fn),
    emit: (...args) => listeners.forEach(fn => fn(...args)),
    get size() { return listeners.size; }
  };
}

function setup(t, { preview = false, category = false, ordinary = false, expired = false, cancelled = false, lag = 0 } = {}) {
  const { window, doc, table, query, submit } = makePage();
  t.after(() => window.close());
  for (const source of sources) window.eval(source);
  const outer = window.document;
  outer.body.insertAdjacentHTML('beforeend', '<div id="scu-local-helper"></div>');
  doc.body.insertAdjacentHTML('beforeend', `
    <input id="kcm"><input id="skjs"><select id="kkxsh"><option>全部</option></select>
    <select id="kclbdm"><option>全部</option></select>
    <select id="kclbdm2"><option>全部</option><option>通识课</option></select>
    <table id="courseTable"></table>`);
  for (let period = 1; period <= 12; period++) {
    const row = doc.getElementById('courseTable').insertRow();
    for (let day = 1; day <= 7; day++) row.insertCell().id = day + '_' + period;
  }
  const job = {
    id: 'plan-1', preview, phase: 'running', deadline: Date.now() + (expired ? -1000 : 60000),
    plan: {
      kind: category ? 'category' : 'codes', category: category ? '通识课' : '',
      codes: category ? [] : ['900000001_02'], interval: 1, minutes: 5,
      rules: { days: [], from: 1, to: 12, places: ['模拟教室'], avoid: true }
    }
  };
  const messages = [], actions = [], status = [];
  const onChanged = channel(), onMessage = channel();
  window.chrome = {
    storage: {
      local: { get: async () => ({ scuReservationV2: cancelled ? { ...job, phase: 'cancelled' } : job }) },
      onChanged
    },
    runtime: {
      id: 'offline-extension', onMessage,
      async sendMessage(message) {
        messages.push(message);
        if (message.type === 'scu:claim') return { value: ordinary ? null : job };
        if (message.type === 'scu:report' && message.id === job.id) {
          return { value: { ...job, phase: message.end ? 'done' : 'running' } };
        }
        throw Error('未预期的消息 ' + message.type);
      }
    }
  };
  window.scuPanel = {
    initialized: Promise.resolve(),
    reserve(plan, stop) { this.stop = stop; actions.push('reserve ' + plan.id); },
    status(message, end, warning) { status.push({ message, end, warning }); }
  };
  const rows = Array.from(table.tBodies[0].rows);
  rows[1].cells[8].textContent = '1/点击查看';
  table.tBodies[0].replaceChildren();
  query.onclick = () => {
    actions.push('query ' + (doc.getElementById('kch').value || doc.getElementById('kclbdm2').value));
    window.setTimeout(() => table.tBodies[0].replaceChildren(...rows.map(row => row.cloneNode(true))), lag);
  };
  table.onclick = event => actions.push('check ' + event.target.value);
  submit.onclick = () => {
    actions.push('submit ' + window.scuPage.checked().map(box => box.value).join(','));
    outer.body.insertAdjacentHTML('beforeend', `
      <dialog open><h2>确认选课</h2><p>确定选择 示例课程(900000001_02) 吗？</p>
        <button>取消</button><button>确定</button></dialog>`);
    outer.querySelector('dialog button:last-child').onclick = () => actions.push('confirm');
  };
  async function done() {
    const limit = Date.now() + 3000;
    while (!messages.at(-1)?.end && Date.now() < limit) await delay(15);
    assert.equal(messages.at(-1)?.end, true, JSON.stringify(messages));
    assert.equal(status.at(-1).end, true);
    assert.equal(onChanged.size + onMessage.size, 0);
    return messages.at(-1);
  }
  return { run: () => window.eval(launch), actions, status, messages, query, onChanged, onMessage, done };
}

test('普通选课标签没有预约时只尝试领取任务，不调用面板或教务控件', async t => {
  const { run, actions, messages, status } = setup(t, { ordinary: true });
  run();
  await delay(30);
  assert.deepEqual(messages.map(m => m.type), ['scu:claim']);
  assert.deepEqual(actions, []);
  assert.deepEqual(status, []);
});

test('编号及课程类别演练只发起一次查询，不勾选或提交', async t => {
  for (const category of [false, true]) {
    const { run, done, actions } = setup(t, { preview: true, category });
    run();
    const report = await done();
    assert.deepEqual(actions, ['reserve plan-1', category ? 'query 通识课' : 'query 900000001']);
    assert.equal(report.sent, false);
    assert.equal(report.warning, false);
    assert.equal(report.count, 1);
    assert.match(report.message, category ? /目标匹配 3 个/ : /目标匹配 1 个/);
  }
});

test('正式编号预约仅勾选预设的 02 班，提交并确认一次，回报保留教学班编号', async t => {
  const { run, done, actions, messages } = setup(t);
  run();
  const report = await done();
  assert.deepEqual(actions, ['reserve plan-1', 'query 900000001',
    'check 900000001_02', 'submit 900000001_02', 'confirm']);
  assert.equal(messages.filter(m => m.end).length, 1);
  assert.equal(report.sent, true);
  assert.equal(report.warning, false);
  assert.equal(report.count, 1);
  assert.match(report.message, /900000001_02/);
});

test('领取后发现预约过期或本地已取消，不触发面板预约或任何页面操作', async t => {
  for (const options of [{ expired: true }, { cancelled: true }]) {
    const { run, done, actions } = setup(t, options);
    run();
    const report = await done();
    assert.deepEqual(actions, []);
    assert.equal(report.sent, false);
    assert.equal(report.warning, true);
  }
});

test('查询后立刻收到取消指令或预约状态更新，停止且不处理迟到的余量变化', async t => {
  for (const viaStorage of [false, true]) {
    const { run, done, actions, query, onChanged, onMessage } = setup(t, { lag: 20 });
    query.addEventListener('click', () => queueMicrotask(() => {
      if (viaStorage) onChanged.emit({ scuReservationV2: { newValue: { phase: 'cancelled', id: 'plan-1' } } }, 'local');
      else onMessage.emit({ type: 'scu:abort', id: 'plan-1' });
    }));
    run();
    const report = await done();
    await delay(100);
    assert.deepEqual(actions, ['reserve plan-1', 'query 900000001']);
    assert.equal(report.sent, false);
    assert.equal(report.warning, true);
  }
});
