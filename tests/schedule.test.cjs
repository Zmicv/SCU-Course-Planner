const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
require('../extension/schedule.js');
const { parse, reason, clashes } = globalThis.scuSchedule;

const first = { time: '周一 3–4 节', place: '江安一教' };
const second = { time: '2-12周 / 星期四 / 5~7节', place: '望江东楼' };
const both = { meetings: [first, second] };
const rules = { days: [1, 4], from: 3, to: 7, places: ['江安', '望江'] };

test('parses single explicit weekday and period ranges only', () => {
  assert.deepEqual(parse(second.time), { day: 4, from: 5, to: 7 });
  assert.deepEqual(parse('周二 3–4 节'), { day: 2, from: 3, to: 4 });
  assert.deepEqual(parse('星期日 / 第1～12节'), { day: 7, from: 1, to: 12 });
  for (const input of [null, '', '待定', '周二 3节', '周二 3~节', '星期一 0~2节', '星期一 11~13节',
    '周一 4-3节', '3-4节', '周一 1-2节 周一 3-4节', '周三 1-2、4-5节', '周一 1-2节 待定']) {
    assert.equal(parse(input), null, String(input));
  }
});

test('every meeting must fit all active filters, including inclusive boundaries', () => {
  assert.equal(reason(null, both, rules), '');
  assert.equal(reason(null, both, { days: [], places: [] }), '');
  assert.match(reason(null, both, { ...rules, days: [1] }), /星期/);
  assert.match(reason(null, both, { ...rules, from: 4 }), /节次/);
  assert.match(reason(null, both, { ...rules, to: 6 }), /节次/);
  assert.match(reason(null, both, { ...rules, places: ['江安'] }), /地点/);
  assert.match(reason(null, { ...first, place: '江安（待定）' }, rules), /地点/);
});

test('requires clear times when filtering and tolerates missing times without filters', () => {
  for (const row of [{ meetings: [] }, {}, { meetings: [first, { time: '待定' }] }]) {
    assert.equal(reason(null, row, {}), '');
    assert.match(reason(null, row, rules), /时间/);
    assert.match(reason(null, row, { avoid: true }), /时间|课表/);
  }
});

test('checks text and title on hidden schedule cells, failing closed on missing cells', () => {
  const dom = new JSDOM('<table hidden id="courseTable"><tr>' +
    ['1_3', '1_4', '4_5', '4_6', '4_7'].map(id => `<td id="${id}"> &nbsp; \u200b</td>`).join('') +
    '</tr></table>');
  const doc = dom.window.document;
  const avoid = { ...rules, avoid: true };
  assert.equal(reason(doc, both, avoid), '');
  const cell = doc.getElementById('4_6');
  cell.title = '已有课程';
  assert.match(reason(doc, both, avoid), /周四第6节.*冲突/);
  cell.title = '  ';
  cell.innerHTML = '<span hidden>已有课程</span>';
  assert.match(reason(doc, both, avoid), /冲突/);
  assert.equal(reason(doc, both, rules), '');
  cell.remove();
  assert.match(reason(doc, both, avoid), /课表/);
  doc.querySelector('table').remove();
  assert.match(reason(doc, first, avoid), /课表/);
  dom.window.close();
});

test('batch clashes include shared endpoints and ignore week ranges and unknown meetings', () => {
  assert.ok(clashes(both, { time: '13-16周 / 星期四 / 7~8节' }));
  assert.ok(clashes({ meetings: [{}, first] }, both));
  assert.equal(clashes(both, { time: '周一 5-6节' }), false);
  assert.equal(clashes(both, { time: '周二 3-4节' }), false);
  assert.equal(clashes(both, { time: '待定' }), false);
});
