const test = require('node:test');
const assert = require('node:assert/strict');

require('../extension/confirm.js');
const { matches } = globalThis.scuConfirmation;
const a = '900000001_01';
const b = '900000001_02';

test('matches a complete course list, regardless of order', () => {
  assert.ok(matches('确认选课\n示例课程(900000001_01)\n取消 确定', [a]));
  assert.ok(matches('是否提交选课？\n课程乙（900000001_02）\n课程甲(900000001_01)\n确定\n取消', [a, b]));
  assert.ok(matches('提示：是否确认提交所选课程：900000001_01、900000001_02？', [a, b]));
});

test('matches the demo dialog with one or multiple courses and a full question', () => {
  const text = '确认选课\n确定选择 示例课程(900000001_01)、艺术欣赏(900000002_01) 吗？\n取消 确定';
  assert.ok(matches(text, [a, '900000002_01']));
  assert.ok(matches('确认选课\n确定选择 示例课程(900000001_01) 吗？\n取消 确定', [a]));
  assert.equal(matches(text, [a]), false);
  assert.equal(matches(text.replace('吗？', ''), [a, '900000002_01']), false);
});

test('only explicit, complete questions pass without codes', () => {
  assert.ok(matches('是否确认提交所选课程？\n取消 确认', [a, b]));
  assert.ok(matches('系统提示\n确定要提交选课结果吗?\n确定', [a]));
  assert.ok(matches('是否提交选课？', [a]));
  for (const text of ['确定', '确认选课', '是否确定？', '是否确认提交所选课程？附加内容', '请先登录\n是否提交选课？']) {
    assert.equal(matches(text, [a]), false, text);
  }
});

test('fails closed on missing, additional, repeated or partial codes', () => {
  for (const list of [
    b, a + '、' + b, a + '、' + a, '1' + a, a + '0', a + '_2026-2027-2-1',
    'x' + a, a + 'A', '900000001_0', '课程(900000001_010)', '课程(900000001_02)\n' + a
  ]) assert.equal(matches('确认选课\n' + list, [a]), false, list);
  assert.equal(matches('确认选课\n' + a, [a, b]), false);
  assert.equal(matches('确认登录\n' + a, [a]), false);
  assert.equal(matches('确认选课\n附加说明\n课程(' + a + ')', [a]), false);
});

test('rejects warnings and sensitive operations even with matching codes', () => {
  for (const word of ['退课', '退选', '警告', '风险', '承诺', '支付', '缴费', '验证码', '冲 突', '请注意', '排队', '勾选协议']) {
    assert.equal(matches('确认选课\n' + word + '(' + a + ')\n取消 确定', [a]), false, word);
    assert.equal(matches(word + '\n是否确认提交所选课程？', [a]), false, word);
  }
});

test('requires valid arguments even for an approved generic question', () => {
  for (const codes of [null, [], [a, a], [42], ['900000001'], [a + '0'], a, new Array(1)]) {
    assert.equal(matches('是否确认提交所选课程？', codes), false);
  }
  assert.equal(matches(null, [a]), false);
});
