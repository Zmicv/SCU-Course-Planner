const test = require('node:test');
const assert = require('node:assert/strict');
require('../extension/plan.js');
const { normalize, parseCodes, summary, entry } = globalThis.ScuPlan;

const a = '900000001_01';
const b = '900000002_02';
const plan = {
  kind: 'codes', codes: [a, b], category: '', at: 1234567890000, interval: 5, minutes: 15,
  rules: { days: [2, 4], from: 2, to: 8, places: ['江安', '望江'], avoid: true }
};
const rejected = fn => assert.throws(fn, /[\u4e00-\u9fff]/);

test('parses pasted course names and whole codes separated by whitespace or punctuation', () => {
  for (const separator of [' ', '  ', '\t', '\r\n', ',', '，', '、', ';', '；']) {
    assert.deepEqual(parseCodes(' ' + a + separator + b + '\n'), [a, b]);
    assert.deepEqual(parseCodes('大学英语（上） (' + a + ')' + separator + '艺术欣赏（' + b + '）'), [a, b]);
  }
  assert.deepEqual(parseCodes('课程 A（ ' + a + ' ）,\n' + b), [a, b]);
});

test('never silently skips invalid entries, truncates codes or drops duplicates', () => {
  for (const input of [null, [a], '', ' ', a + ' ' + a, '1' + a, a + '1', '课(' + a + '）',
    'A' + a, a + 'B', a + '_2026-2027-2-1', a + b, a + ',', a + ',,' + b,
    a + '\n错误\n' + b, a + '，错误，课程(' + b + ')', a + '0 课程(' + b + ')', a + '\n900000002_2']) {
    rejected(() => parseCodes(input));
  }
  const ids = Array.from({ length: 13 }, (_, i) => '900000001_' + String(i + 1).padStart(2, '0'));
  rejected(() => parseCodes(ids.join(' ')));
  assert.deepEqual(parseCodes(ids.slice(0, 12).join(' ')), ids.slice(0, 12));
});

test('returns a new whitelisted plan and leaves future-time decisions to the worker', () => {
  assert.equal(entry, 'http://zhjw.scu.edu.cn/student/courseSelect/courseSelect/index#iframe-xk');
  const clean = normalize({ ...plan, category: 'ignored', extra: true, rules: { ...plan.rules, extra: 1 } });
  assert.deepEqual(clean, plan);
  clean.codes.pop();
  clean.rules.days.pop();
  clean.rules.places.pop();
  assert.deepEqual(plan.codes, [a, b]);
  assert.deepEqual(plan.rules.days, [2, 4]);
  assert.deepEqual(plan.rules.places, ['江安', '望江']);
  assert.deepEqual(normalize({ ...plan, kind: 'category', category: ' 美育课程 ' }),
    { ...plan, kind: 'category', category: '美育课程', codes: [] });
});

test('rejects broad or malformed targets and non-numeric timing fields', () => {
  for (const category of [undefined, 1, '', ' ', '全部', '---请选择---', '不 限', '所有课程', '课程类别2',
    'null', 'ALL', '-1', '0', '...', '美育\n课程', '美育\u200b课程', '美育课程\t', '美'.repeat(61)]) {
    rejected(() => normalize({ ...plan, kind: 'category', category }));
  }
  for (const invalid of [{ kind: 'free' }, { codes: [] }, { codes: [a, a] }, { codes: [b + '1'] },
    { codes: [a, , b] }, { codes: a }, { at: 0 }, { at: -1 }, { at: 1.2 }, { at: '1234567890000' },
    { at: Infinity }, { at: Number.MAX_SAFE_INTEGER }, { interval: '1' }, { interval: 2 }, { minutes: 10 }]) {
    rejected(() => normalize({ ...plan, ...invalid }));
  }
  for (const interval of [1, 5, 10, 15, 30, 60]) {
    for (const minutes of [5, 15, 30, 60]) assert.equal(normalize({ ...plan, interval, minutes }).minutes, minutes);
  }
});

test('checks days, period bounds, places and boolean preference', () => {
  for (const invalid of [{ days: [0] }, { days: [8] }, { days: [1.5] }, { days: [1, 1] },
    { days: ['1'] }, { from: 0 }, { from: 9 }, { to: 13 }, { avoid: 1 }, { places: '江安' },
    { places: [0] }, { places: [''] }, { places: ['望江\r'] }, { places: ['楼'.repeat(101)] }]) {
    rejected(() => normalize({ ...plan, rules: { ...plan.rules, ...invalid } }));
  }
  rejected(() => normalize({ ...plan, rules: null }));
});

test('summaries distinguish targeted and category plans and describe each filter', () => {
  const text = summary(plan);
  for (const expected of [a, b, '周二、四', '2–8', '江安', '望江', '避开课表冲突', '5 秒', '15 分钟']) {
    assert.ok(text.includes(expected), expected);
  }
  const category = summary({ ...plan, kind: 'category', category: '美育课程',
    rules: { days: [], from: 1, to: 12, places: [], avoid: false } });
  assert.match(category, /美育课程.*星期不限.*地点不限.*不检查课表冲突/);
  assert.ok(!category.includes(a));
});
