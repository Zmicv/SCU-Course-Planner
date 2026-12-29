const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const source = name => readFileSync(join(__dirname, '../extension', name), 'utf8');
const script = source('worker.js'), planScript = source('plan.js');
const base = 1700000000000;
const entry = 'http://zhjw.scu.edu.cn/student/courseSelect/courseSelect/index#iframe-xk';
const id = 'extension-id';
const dashboard = { id, url: 'chrome-extension://' + id + '/planner.html', frameId: 0 };
const plan = { kind: 'codes', codes: ['900000001_01'], at: base + 30000, interval: 5, minutes: 5,
  rules: { days: [], from: 1, to: 12, places: [], avoid: true } };

// Rebooting replaces the JS realm and timers but preserves local storage.
// Clock advances, alarms and timer callbacks are explicit, so races are repeatable.
function worker() {
  const storage = {}, tabs = [], updates = [], messages = [];
  let now = base, nextId = 1, listeners, timer, alarm, version = '2.0.0';
  const event = name => ({ addListener(fn) { listeners[name] = fn; } });
  const chrome = {
    runtime: { id, getManifest: () => ({ version }), getURL: path => 'chrome-extension://' + id + '/' + path,
      onMessage: event('message'), onStartup: event('startup'), onInstalled: event('installed') },
    storage: { local: {
      async get(key) { return { [key]: structuredClone(storage[key]) }; },
      async set(data) { Object.assign(storage, structuredClone(data)); }
    } },
    action: { onClicked: event('clicked'), async setBadgeText() {} },
    alarms: { onAlarm: event('alarm'),
      async create(name, { when }) { alarm = { name, when }; },
      async clear(name) { if (alarm?.name === name) alarm = undefined; }
    },
    tabs: { onRemoved: event('removed'),
      async create(opts) { const tab = { id: 100 + tabs.length, ...opts }; tabs.push(tab); return tab; },
      async update(tabId, opts) { updates.push({ tabId, ...opts }); return { windowId: 1 }; },
      async sendMessage(...args) { messages.push(structuredClone(args)); }
    },
    windows: { async update() {} }
  };
  function boot() {
    listeners = {};
    timer = undefined;
    const context = vm.createContext({
      chrome, URL, crypto: { randomUUID: () => 'job-' + nextId++ },
      Date: class extends Date { static now() { return now; } },
      setTimeout(fn, delay) { return timer = { fn, when: now + delay }; },
      clearTimeout(key) { if (key === timer) timer = undefined; },
      importScripts(name) {
        assert.equal(name, 'plan.js');
        vm.runInContext(planScript, context, { filename: name });
      }
    });
    vm.runInContext(script, context, { filename: 'worker.js' });
  }
  boot();
  const send = (type, data = {}, sender = dashboard) => new Promise(resolve => {
    const asyncReply = listeners.message({ type: 'scu:' + type, ...data }, sender,
      reply => resolve(structuredClone(reply)));
    assert.equal(asyncReply, true);
  });
  const read = async (type, data, sender) => {
    const result = await send(type, data, sender);
    assert.equal(result.error, undefined);
    return result.value;
  };
  return {
    send, read, tabs, updates, messages, storage,
    get job() { return structuredClone(storage.scuReservationV2); },
    get alarm() { return alarm; },
    get timer() { return timer; },
    setTime(time) { now = time; },
    replaceVersion(next) { version = next; boot(); },
    async restart() { boot(); alarm = undefined; await listeners.startup(); },
    fire(event, arg) { return listeners[event](arg); },
    async open(type = 'arm') {
      const job = await read(type, { plan });
      now = job.plan.at;
      const opened = await read('wake');
      assert.equal(opened.phase, 'opening');
      return { id, url: entry, tab: { id: opened.tabId }, frameId: 0, documentId: 'document-1' };
    }
  };
}

test('arming waits for the exact time and serializes alarm, timer and planner wakeups', async () => {
  const w = worker();
  const job = await w.read('arm', { plan });
  assert.equal(job.phase, 'armed');
  assert.equal(job.deadline, plan.at + 300000);
  assert.equal(w.alarm.when, plan.at);
  assert.equal(w.timer.when, plan.at);
  w.setTime(plan.at - 1);
  w.fire('alarm', w.alarm);
  assert.equal((await w.read('wake')).phase, 'armed');
  assert.equal(w.tabs.length, 0);
  assert.match((await w.send('arm', { plan })).error, /已有任务/);

  w.setTime(plan.at);
  const timer = w.timer;
  w.fire('alarm', w.alarm);
  await Promise.all([timer.fn(), w.read('wake'), w.read('wake')]);
  assert.equal(w.tabs.length, 1);
  assert.equal(w.tabs[0].url, 'about:blank');
  assert.deepEqual(w.updates, [{ tabId: w.tabs[0].id, url: entry }]);
  assert.equal(w.job.phase, 'opening');
  assert.equal(w.alarm.when, plan.at + 120000);
});

test('only the dashboard can arm or cancel, and past or invalid reservations fail', async () => {
  const w = worker();
  for (const sender of [{ ...dashboard, id: 'other' }, { ...dashboard, url: entry }]) {
    assert.equal(await w.read('arm', { plan }, sender), null);
  }
  assert.match((await w.send('arm', { plan: { ...plan, at: base } })).error, /未来/);
  assert.match((await w.send('arm', { plan: { ...plan, interval: 2 } })).error, /间隔/);
  assert.equal(w.job, undefined);
  const sender = await w.open();
  assert.equal(await w.read('cancel', { id: w.job.id }, sender), null);
  assert.equal((await w.read('cancel', { id: 'old' })).phase, 'opening');
  assert.equal((await w.read('cancel', { id: w.job.id })).phase, 'cancelled');
  assert.equal(await w.read('claim', {}, sender), null);
  assert.equal(w.alarm, undefined);
});

test('claims require the right extension, main frame, university path, tab and document', async () => {
  const w = worker(), page = await w.open();
  const invalid = [{ id: 'another' }, { tab: { id: 500 } }, { frameId: 1 }, { documentId: '' },
    { url: entry.replace('.edu.cn', '.edu.cn.example') }, { url: entry.replace('/index', '/index-old') },
    { url: entry.replace('http:', 'ftp:') }];
  for (const patch of invalid) assert.equal(await w.read('claim', {}, { ...page, ...patch }), null);
  assert.equal(w.job.phase, 'opening');
  const securePage = { ...page, url: entry.replace('http:', 'https:') };
  const job = await w.read('claim', {}, securePage);
  assert.equal(job.phase, 'running');
  assert.equal(job.documentId, page.documentId);
  assert.equal(await w.read('claim', {}, securePage), null);
  const report = { id: job.id, message: '完成', count: 3, end: true };
  for (const patch of [...invalid, { documentId: 'another-document' }]) {
    assert.equal(await w.read('report', report, { ...securePage, ...patch }), null);
  }
  assert.equal(await w.read('report', { ...report, id: 'stale' }, securePage), null);
  assert.equal(w.job.phase, 'running');
  await w.read('report', { ...report, end: false, count: 5, sent: true }, securePage);
  const done = await w.read('report', report, securePage);
  assert.equal(done.phase, 'done');
  assert.equal(done.count, 5);
  assert.equal(done.sent, true);
  assert.equal(w.alarm, undefined);
  assert.equal(await w.read('report', report, securePage), null);
});

test('cancelling an armed job prevents late wakeups, and running jobs receive one abort', async () => {
  const w = worker();
  const armed = await w.read('arm', { plan });
  const oldAlarm = w.alarm;
  await w.read('cancel', { id: armed.id });
  assert.equal(w.timer, undefined);
  assert.equal(w.alarm, undefined);
  w.setTime(plan.at);
  w.fire('alarm', oldAlarm);
  assert.equal((await w.read('wake')).phase, 'cancelled');
  assert.equal(w.tabs.length, 0);

  const active = worker(), page = await active.open();
  const job = await active.read('claim', {}, page);
  await active.read('cancel', { id: job.id });
  await active.read('cancel', { id: job.id });
  assert.deepEqual(active.messages, [[job.tabId, { type: 'scu:abort', id: job.id }, { frameId: 0 }]]);
  assert.equal(await active.read('report', { id: job.id, end: true }, page), null);
  assert.equal(active.job.phase, 'cancelled');
});

test('preview passes a read-only flag and a two-minute limit to the claiming document', async () => {
  const w = worker(), page = await w.open('preview');
  const job = await w.read('claim', {}, page);
  assert.equal(job.preview, true);
  assert.equal(job.plan.at, base + 5000);
  assert.equal(job.deadline, job.plan.at + 120000);
  const result = await w.read('report', { id: job.id, message: '演练完成', end: true }, page);
  assert.equal(result.phase, 'done');
  assert.equal(result.sent, undefined);
  assert.deepEqual(w.messages, []);
});

test('late alarms and late claims cannot revive expired jobs', async () => {
  const late = worker();
  await late.read('arm', { plan });
  late.setTime(plan.at + 90001);
  assert.equal((await late.read('wake')).phase, 'error');
  assert.equal(late.tabs.length, 0);

  const w = worker(), page = await w.open();
  w.setTime(plan.at + 120000);
  assert.equal(await w.read('claim', {}, page), null);
  assert.equal(w.job.phase, 'error');
  assert.equal(w.timer, undefined);
  assert.equal(w.alarm, undefined);
});

test('heartbeat extends the watchdog only until the next timeout or absolute deadline', async () => {
  const w = worker(), page = await w.open();
  const job = await w.read('claim', {}, page);
  const heartbeat = () => w.read('report', { id: job.id, message: '检查中' }, page);
  w.setTime(plan.at + 60000);
  await heartbeat();
  w.setTime(plan.at + 75000);
  assert.equal((await w.read('wake')).phase, 'running');
  assert.equal(w.alarm.when, plan.at + 135000);
  w.setTime(plan.at + 135000);
  assert.equal((await w.read('wake')).phase, 'error');
  assert.equal(await heartbeat(), null);
  assert.equal(w.tabs.length, 1);

  const preview = worker(), testPage = await preview.open('preview');
  const testJob = await preview.read('claim', {}, testPage);
  preview.setTime(testJob.plan.at + 60000);
  await preview.read('report', { id: testJob.id }, testPage);
  preview.setTime(testJob.deadline + 2000);
  assert.equal((await preview.read('wake')).phase, 'error');
});

test('browser restart re-arms future jobs and never resumes a prior opening or running job', async () => {
  const w = worker();
  await w.read('arm', { plan });
  await w.restart();
  assert.equal(w.job.phase, 'armed');
  assert.equal(w.alarm.when, plan.at);
  assert.equal(w.tabs.length, 0);
  w.setTime(plan.at);
  await w.restart();
  assert.equal(w.job.phase, 'opening');
  await w.restart();
  assert.equal(w.job.phase, 'error');
  assert.equal(w.tabs.length, 1);

  const active = worker(), sender = await active.open();
  await active.read('claim', {}, sender);
  await active.restart();
  assert.equal(active.job.phase, 'error');
  assert.equal(await active.read('claim', {}, sender), null);
  assert.equal(active.tabs.length, 1);
});

test('closing an unrelated tab is harmless, closing the active tab stops the job', async () => {
  const w = worker(), sender = await w.open();
  await w.fire('removed', 999);
  assert.equal(w.job.phase, 'opening');
  await w.fire('removed', sender.tab.id);
  assert.equal(w.job.phase, 'error');
  assert.equal(await w.read('claim', {}, sender), null);
  assert.equal(w.alarm, undefined);
});

test('extension update stops every live phase, even on same-version reload, and retains the draft', async () => {
  for (const phase of ['armed', 'opening', 'running']) {
    const w = worker();
    const draft = { category: '美育课程', text: '900000002_02' };
    w.storage.scuDraftV2 = structuredClone(draft);
    let sender;
    if (phase === 'armed') await w.read('arm', { plan });
    else sender = await w.open();
    if (phase === 'running') await w.read('claim', {}, sender);
    assert.equal(w.job.phase, phase);
    const alarm = w.alarm, before = w.tabs.length;
    w.setTime(plan.at);
    await w.fire('installed', { reason: 'update' });
    assert.equal(w.job.phase, 'error');
    assert.match(w.job.message, /扩展已更新/);
    assert.equal(w.alarm, undefined);
    assert.equal(w.timer, undefined);
    w.fire('alarm', alarm);
    await w.read('wake');
    assert.equal(w.tabs.length, before);
    if (sender) assert.equal(await w.read('claim', {}, sender), null);
    if (phase === 'running') {
      assert.deepEqual(w.messages, [[w.job.tabId, { type: 'scu:abort', id: w.job.id }, { frameId: 0 }]]);
      assert.equal(await w.read('report', { id: w.job.id, end: true }, sender), null);
    }
    assert.deepEqual(w.storage.scuDraftV2, draft);
  }
});

test('an alarm arriving before onInstalled cannot open a different-version or legacy reservation', async () => {
  for (const legacy of [false, true]) {
    const w = worker();
    await w.read('arm', { plan });
    if (legacy) delete w.storage.scuReservationV2.extensionVersion;
    w.replaceVersion('2.0.1');
    w.setTime(plan.at);
    w.fire('alarm', w.alarm);
    assert.equal((await w.read('wake')).phase, 'error');
    await w.fire('installed', { reason: 'update' });
    assert.equal(w.tabs.length, 0);
    assert.match(w.job.message, /重新预约/);
  }
});

test('browser-only updates keep future appointments and extension updates leave finished records intact', async () => {
  const w = worker(), job = await w.read('arm', { plan });
  await w.fire('installed', { reason: 'chrome_update' });
  assert.equal(w.job.phase, 'armed');
  const cancelled = await w.read('cancel', { id: job.id });
  w.replaceVersion('2.0.1');
  await w.fire('installed', { reason: 'update' });
  assert.deepEqual(w.job, cancelled);
});
