const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');
const { makePage } = require('./page.cjs');

function setup(t, demo = false) {
  const { window, submit } = makePage();
  t.after(() => window.close());
  const load = name => window.eval(readFileSync(join(__dirname, '../extension', name + '.js'), 'utf8'));
  load('schedule');
  load('runner');
  if (demo) window.scuPage.demo = true;
  else window.chrome = { runtime: { id: 'manual', getManifest: () => ({ version: '2.0.1' }) } };
  let root, runner, clicks = 0;
  // Capture the test instance and its shadow root without changing the production API.
  const attach = window.Element.prototype.attachShadow;
  window.Element.prototype.attachShadow = function (options) {
    return root = attach.call(this, options);
  };
  window.ScuCourseRunner = class extends window.ScuCourseRunner {
    constructor(report) { super(report); runner = this; }
  };
  submit.onclick = () => { clicks++; };
  load('panel');
  const el = id => root.getElementById(id);
  el('mini').click();
  el('avoid').checked = false;
  el('list').querySelector('[data-code="900000001_01"]').click();
  const start = () => el('start').onclick({ isTrusted: true });
  return { window, runner, root, el, start, get clicks() { return clicks; } };
}

test('an invalidated manual panel rejects a new start and requests a page refresh', t => {
  const p = setup(t);
  delete p.window.chrome.runtime.id;
  p.start();
  assert.match(p.el('status').textContent, /刷新/);
  assert.equal(p.runner.active, false);
  assert.equal(p.window.scuPage.checked().length, 0);
});

test('manual mode stops before submit when the extension or panel disappears after a checkbox click', t => {
  for (const invalidate of [
    p => { delete p.window.chrome.runtime.id; },
    p => { p.window.chrome.runtime.getManifest = () => { throw Error('Extension context invalidated'); }; },
    p => p.root.host.remove()
  ]) {
    const p = setup(t);
    p.start();
    assert.equal(p.runner.active, true);
    assert.equal(p.window.scuPage.checked().length, 1);
    invalidate(p);
    p.runner.tick();
    assert.equal(p.runner.active, false);
    assert.equal(p.clicks, 0);
    assert.match(p.el('status').textContent, /失效/);
  }
});

test('a valid manual run and the offline demo can still submit once', t => {
  for (const demo of [false, true]) {
    const p = setup(t, demo);
    p.start();
    p.runner.tick();
    assert.equal(p.clicks, 1);
    p.runner.stop();
  }
});

test('changing priority, filtering, and removing a preset never click a course checkbox', t => {
  const p = setup(t);
  const course = code => p.el('list').querySelector('[data-code="' + code + '"]');
  course('900000002_01').click();
  p.el('queue').querySelector('[aria-label="上移 900000002_01"]').click();
  assert.match(p.el('queue').firstElementChild.textContent, /900000002_01/);
  assert.equal(course('900000002_01').querySelector('.box').textContent, '1');
  p.el('find').value = '900000001';
  p.el('find').dispatchEvent(new p.window.Event('input'));
  assert.equal(p.el('list').children.length, 2);
  assert.equal(p.el('queue').children.length, 2);
  p.el('queue').querySelector('[aria-label="移除 900000002_01"]').click();
  assert.equal(course('900000001_01').querySelector('.box').textContent, '1');
  assert.equal(p.window.scuPage.checked().length, 0);
  assert.equal(p.clicks, 0);
  p.el('clear').click();
  assert.equal(p.el('start').disabled, true);
});

test('the code tab rejects a partial identifier and preserves the separate preset list', t => {
  const p = setup(t);
  p.el('code').click();
  const input = p.el('searchCode');
  input.value = '900000001_0';
  input.dispatchEvent(new p.window.Event('input'));
  assert.equal(p.el('start').disabled, true);
  assert.equal(p.el('status').dataset.kind, 'warn');
  input.value = '900000001_02';
  input.dispatchEvent(new p.window.Event('input'));
  assert.equal(p.el('start').disabled, false);
  p.el('pick').click();
  assert.match(p.el('queue').textContent, /900000001_01/);
  assert.equal(p.window.scuPage.checked().length, 0);
});

test('offline presets configure without starting, reset cancels and clears local state', t => {
  const read = file => readFileSync(join(__dirname, '..', file), 'utf8');
  const { window } = new JSDOM(read('demo/index.html'), { url: 'file:///demo/index.html', runScripts: 'outside-only' });
  t.after(() => window.close());
  const page = id => window.document.getElementById(id);
  const frame = page('iframe-xk');
  const doc = frame.contentDocument;
  // jsdom does not load srcdoc or compute visibility.
  doc.open();
  doc.write(frame.getAttribute('srcdoc'));
  doc.close();
  Object.defineProperty(doc, 'URL', { value: 'about:srcdoc' });
  for (const view of [window, frame.contentWindow]) {
    view.Element.prototype.checkVisibility = function () { return !this.hidden; };
    Object.defineProperty(view.HTMLElement.prototype, 'innerText', {
      get() { return this.tagName === 'BODY' ? '' : this.textContent; }
    });
  }
  window.eval(window.document.querySelector('script:not([src])').textContent);
  for (const script of ['confirm', 'reader', 'schedule', 'runner', 'panel']) {
    window.eval(read('extension/' + script + '.js'));
  }
  const root = page('demo-panel').querySelector('#scu-local-helper').shadowRoot;
  const el = id => root.getElementById(id);
  page('preset-pick').click();
  assert.match(el('queue').textContent, /900000001_01/);
  assert.equal(el('start').disabled, false);
  assert.equal(window.scuPage.checked().length, 0);
  page('preset-category').click();
  assert.equal(doc.getElementById('kclbdm2').value, '美育课程');
  assert.equal(doc.getElementById('hasSeats').checked, true);
  assert.ok(doc.getElementById('empty'));
  assert.equal(el('category').getAttribute('aria-pressed'), 'true');
  assert.equal(el('start').disabled, false);
  assert.equal(el('stop').hidden, true);
  el('start').click();
  assert.equal(el('stop').hidden, false);
  assert.equal(page('preset-pick').disabled, true);
  page('reset').click();
  assert.equal(el('stop').hidden, true);
  assert.equal(el('start').disabled, true);
  assert.equal(page('preset-pick').disabled, false);
  assert.equal(el('list').children.length, 3);
  assert.equal(doc.getElementById('kclbdm2').value, '');
  assert.equal(window.scuPage.checked().length, 0);
  assert.equal(page('result').hidden, true);
});
