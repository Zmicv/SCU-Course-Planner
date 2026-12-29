const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const read = file => readFileSync(join(__dirname, '../extension', file), 'utf8');
const draft = 'scuDraftV2', job = 'scuReservationV2';
const flush = () => new Promise(resolve => setImmediate(resolve));

async function dashboard(t, data = {}, extension = true) {
  const { window } = new JSDOM(read('planner.html'), {
    url: 'chrome-extension://localtest/planner.html', runScripts: 'outside-only'
  });
  t.after(() => window.close());
  const el = id => window.document.getElementById(id);
  const messages = [], timers = new Map();
  let changed, timer = 0, now = new Date(2032, 0, 10, 10, 0, 0).getTime();
  const realDate = window.Date;
  window.Date = class extends realDate {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  };
  window.setInterval = () => 0;
  window.setTimeout = (fn, delay) => {
    timers.set(++timer, { fn, at: now + delay });
    return timer;
  };
  window.clearTimeout = id => timers.delete(id);
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; };
  const store = structuredClone(data);
  function publish(value) {
    store[job] = structuredClone(value);
    changed({ [job]: { newValue: structuredClone(value) } }, 'local');
  }
  if (extension) window.chrome = {
    storage: {
      local: {
        get: async keys => structuredClone(Object.fromEntries(keys.map(k => [k, store[k]]))),
        set: async values => { Object.assign(store, structuredClone(values)); }
      },
      onChanged: { addListener(fn) { changed = fn; } }
    },
    runtime: {
      id: 'localtest',
      async sendMessage(msg) {
        messages.push(structuredClone(msg));
        if (['scu:arm', 'scu:preview'].includes(msg.type)) {
          const preview = msg.type === 'scu:preview';
          publish({ id: 'job-1', phase: 'armed', changed: now, plan: msg.plan, preview,
            deadline: msg.plan.at + 120000, message: preview ? '只查询一次' : '已预约' });
        }
        if (msg.type === 'scu:cancel') {
          publish({ ...store[job], phase: 'cancelled', message: '已取消', changed: now + 1 });
        }
        return { value: store[job] };
      }
    }
  };
  window.eval(read('plan.js'));
  window.eval(read('planner.js'));
  await flush();
  function input(id, value) {
    el(id).value = value;
    el(id).dispatchEvent(new window.Event('input', { bubbles: true }));
  }
  async function click(id) { el(id).click(); await flush(); }
  async function advance(ms) {
    now += ms;
    for (const [key, timer] of [...timers]) {
      if (timer.at > now) continue;
      timers.delete(key);
      timer.fn();
    }
    await flush();
  }
  return { el, input, click, advance, publish, messages, store, window };
}

test('draft saves course choices and schedule filters without scheduling a job', async t => {
  const { el, input, click, messages, store } = await dashboard(t);
  input('codes', '示例课(900000001_01)\n900000001_02');
  input('places', '江安，望江');
  input('from', '3');
  input('to', '9');
  input('interval', '10');
  el('days').children[3].click();
  await click('avoid');
  await click('save');
  assert.deepEqual(store[draft].rules, { days: [4], from: 3, to: 9, places: ['江安', '望江'], avoid: false });
  assert.equal(store[draft].interval, 10);
  assert.equal(store[job], undefined);
  assert.deepEqual(messages, []);
  assert.match(el('phase').textContent, /草稿已保存/);
  const reopened = await dashboard(t, store);
  assert.equal(reopened.el('codes').value, store[draft].text);
  assert.equal(reopened.el('sTarget').textContent, '900000001_01、900000001_02');
  assert.match(reopened.el('sSlots').textContent, /周四.*3–9/);
  assert.equal(reopened.el('avoid').checked, false);
  assert.deepEqual(reopened.messages, []);
});

test('preview uses a five-second delay without changing the draft or arming a real plan', async t => {
  const { el, input, click, advance, messages, store, window } = await dashboard(t);
  await click('categoryMode');
  input('category', '通识核心课');
  await click('preview');
  assert.equal(store[draft], undefined);
  assert.equal(el('review').open, false);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].type, 'scu:preview');
  assert.equal(messages[0].plan.category, '通识核心课');
  assert.equal(messages[0].plan.at, window.Date.now() + 5000);
  assert.equal(el('clock').textContent, '00:00:05');
  assert.equal(el('inputs').disabled, true);
  assert.match(el('sRate').textContent, /只查一次，不提交/);
  await advance(4999);
  assert.equal(messages.length, 1);
  await advance(1);
  assert.deepEqual(messages.map(m => m.type), ['scu:preview', 'scu:wake']);
});

test('review can be dismissed, confirmation arms the edited plan, cancellation disarms its timer', async t => {
  const { el, input, click, advance, messages, store } = await dashboard(t);
  input('codes', '900000001_01');
  input('date', '2032-01-10');
  input('time', '10:00:37');
  await click('arm');
  assert.equal(el('review').open, true);
  assert.match(el('confirmText').textContent, /900000001_01/);
  await click('back');
  assert.equal(el('review').open, false);
  input('codes', '900000001_02');
  await click('arm');
  assert.deepEqual(messages, []);
  assert.equal(store[draft], undefined);
  await click('confirm');
  assert.equal(el('review').open, false);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].type, 'scu:arm');
  assert.deepEqual(messages[0].plan.codes, ['900000001_02']);
  assert.equal(store[draft].text, '900000001_02');
  assert.equal(el('clock').textContent, '00:00:37');
  assert.equal(el('editActions').hidden, true);
  assert.equal(el('liveActions').hidden, false);
  await click('cancel');
  assert.deepEqual(messages[1], { type: 'scu:cancel', id: 'job-1' });
  assert.equal(el('inputs').disabled, false);
  assert.equal(el('liveActions').hidden, true);
  await advance(40000);
  assert.equal(messages.length, 2);
});

test('rejects invalid identifiers, broad categories, elapsed times and inverted periods locally', async t => {
  const { el, input, click, messages } = await dashboard(t);
  input('codes', '900000001_1');
  await click('preview');
  assert.equal(el('note').classList.contains('warn'), true);
  input('codes', '900000001_01');
  input('time', '09:59:00');
  await click('arm');
  assert.match(el('note').textContent, /未来/);
  assert.equal(el('review').open, false);
  await click('categoryMode');
  input('category', '全部');
  await click('preview');
  assert.match(el('note').textContent, /具体名称/);
  input('category', '美育课程');
  input('from', '9');
  input('to', '3');
  await click('preview');
  assert.match(el('note').textContent, /节次/);
  assert.deepEqual(messages, []);
});

test('live updates expose the owned tab and results and ignore stale events', async t => {
  const { el, click, publish, messages, store } = await dashboard(t);
  await click('categoryMode');
  await click('preview');
  const armed = store[job];
  publish({ ...armed, tabId: 77, changed: armed.changed + 5, phase: 'running' });
  assert.equal(el('focusTab').hidden, false);
  assert.equal(el('cancel').textContent, '停止任务');
  await click('focusTab');
  assert.deepEqual(messages[1], { type: 'scu:focus' });
  assert.equal(el('results').hidden, true);
  publish({ ...armed, changed: armed.changed + 10, phase: 'error', message: '页面超时' });
  assert.match(el('note').textContent, /页面超时/);
  assert.equal(el('note').classList.contains('warn'), true);
  publish(armed);
  assert.equal(el('inputs').disabled, false);
  publish({ ...armed, preview: false, phase: 'done', changed: armed.changed + 20, sent: true });
  assert.equal(el('results').hidden, false);
});

test('reports worker errors and stays editable', async t => {
  const { el, click, window } = await dashboard(t);
  window.chrome.runtime.sendMessage = async () => ({ error: '已有任务' });
  await click('categoryMode');
  await click('preview');
  assert.equal(el('note').textContent, '已有任务');
  assert.equal(el('inputs').disabled, false);
  assert.equal(el('liveActions').hidden, true);
});

test('quick settings update the summary and never arm or write a draft', async t => {
  const {el, click, input, messages, store, window} = await dashboard(t);
  await click('tomorrow');
  assert.equal(el('date').value, '2032-01-11');
  await click('today');
  assert.equal(el('date').value, '2032-01-10');
  await click('soon');
  assert.equal(el('time').value, '10:05:00');
  assert.equal(el('clock').textContent, '00:05:00');
  await click('weekdays');
  assert.match(el('sSlots').textContent, /周一、二、三、四、五/);
  await click('allDays');
  assert.match(el('sSlots').textContent, /星期不限/);
  input('places','教学楼 A');
  el('campus').children[0].click();
  assert.equal(el('places').value, '教学楼 A、江安');
  el('campus').children[0].click();
  assert.equal(el('places').value, '教学楼 A');
  input('codes','900000001_2');
  assert.equal(el('codes').getAttribute('aria-invalid'), 'true');
  input('codes','900000001_02');
  assert.equal(el('codes').getAttribute('aria-invalid'), 'false');
  await click('help');
  assert.equal(el('manual').open, true);
  await click('helpClose');
  assert.equal(el('manual').open, false);
  assert.deepEqual(messages, []);
  assert.deepEqual(store, {});
});

test('a five-minute shortcut crosses midnight according to the local clock', async t => {
  const {el, advance, click} = await dashboard(t);
  await advance((13*60+58)*60000);
  await click('soon');
  assert.equal(el('date').value, '2032-01-11');
  assert.equal(el('time').value, '00:03:00');
});

test('opening outside the extension leaves the dashboard unarmed', async t => {
  const { el, click, messages } = await dashboard(t, {}, false);
  assert.equal(el('inputs').disabled, true);
  await click('preview');
  await click('arm');
  assert.match(el('note').textContent, /普通文件预览无法预约/);
  assert.equal(el('review').open, false);
  assert.deepEqual(messages, []);
});
