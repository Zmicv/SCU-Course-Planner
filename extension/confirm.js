(() => {
  'use strict';

  const code = /^\d{9}_\d{2}$/;
  const blocked = /退|撤|取消|警|风险|承诺|同意|协议|责任|支付|缴费|扣费|付款|收费|验证|校验|冲突|失败|错误|异常|不可|无法|不能|不得|勿|放弃|替换|删除|候补|排队|超限|注意|后果|须知|锁定|登录|过期|失效|已选|重复|一经提交/;
  const plain = /^(?:是否(?:确认|确定)?(?:选课|提交选课(?:结果)?|提交所选课程)|(?:确认|确定)要?(?:选课|提交选课(?:结果)?|提交所选课程)吗)[？?]?$/;
  const prompt = /^(?:是否(?:确认|确定)?|确认|确定)要?(?:选课|提交选课(?:结果)?|提交所选课程|提交以下课程|选择以下课程|选修以下课程)吗?[？?：:]?\s*/;
  // Each entry must be a complete code or a course name followed by a parenthesized code.
  const entry = /^(?:(\d{9}_\d{2})|[\p{Script=Han}A-Za-z0-9 .·+&()（）-]{0,80}[(（](\d{9}_\d{2})[)）])(?:[\s、,，;；]+|$)/u;

  function matches(text, codes) {
    if (typeof text !== 'string' || text.length > 4096 || !Array.isArray(codes) || !codes.length) return false;
    const pending = new Set(codes);
    if (pending.size !== codes.length || ![...pending].every(c => typeof c === 'string' && code.test(c))) return false;

    const body = text.trim().replace(/\s+/g, s => /[\r\n]/.test(s) ? '\n' : ' ')
      .replace(/^(?:系统提示|温馨提示|提示|信息|选课确认)[\s：:]+/, '')
      .replace(/(?:\s*(?:取消|确定|确认)){1,2}$/, '');
    if (blocked.test(body.replace(/\s/g, ''))) return false;
    if (plain.test(body)) return true;
    if (!prompt.test(body)) return false;

    let list = body.replace(prompt, '');
    if (list.startsWith('确定选择')) {
      if (!/吗[？?]$/.test(list)) return false;
      list = list.slice('确定选择'.length).trim();
    }
    list = list.replace(/吗?[？?]$/, '').trim();
    while (list) {
      const item = entry.exec(list);
      if (!item || !pending.delete(item[1] || item[2])) return false;
      list = list.slice(item[0].length);
    }
    return pending.size === 0;
  }

  globalThis.scuConfirmation = { matches };
})();
