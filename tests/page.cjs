const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const reader = readFileSync(join(__dirname, '../extension/reader.js'), 'utf8');
const headings = ['选择', '开课院系', '课程', '学分', '课程类别', '课程类别2', '考试类型', '教师',
  '课余量/已选人数', '选课模式', '选课控制', '选课限制说明', '允许跨校区选课', '备注', '上课时间', '上课地点'];
const courses = [
  ['900000001_01', '示例课程', '周老师', '周二 3–4 节', 2],
  ['900000001_02', '示例课程', '吴老师', '周四 7–8 节', 0],
  ['900000002_01', '艺术欣赏', '唐老师', '周三 5–6 节', 3]
];

// jsdom does not lay out elements. These tests use inline styles and native visibility flags.
function mockRendering(window) {
  function hidden(el) {
    return el.hidden || el.style.display === 'none' || el.style.visibility === 'hidden' ||
      el.style.opacity === '0' || el.matches('dialog:not([open]),input[type=hidden],style,script');
  }
  window.Element.prototype.checkVisibility = function () {
    for (let el = this; el; el = el.parentElement) if (hidden(el)) return false;
    return this.isConnected;
  };
  function renderedText(el) {
    let text = '';
    for (const child of el.childNodes) {
      if (child.nodeType === 3) text += child.textContent;
      if (child.nodeType !== 1 || hidden(child)) continue;
      const block = /^(H[1-6]|P|DIV|TR|BR|DIALOG)$/.test(child.tagName);
      if (block) text += '\n';
      text += renderedText(child);
      if (block) text += '\n';
    }
    return text;
  }
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {
    configurable: true,
    get() { return renderedText(this); },
    set(value) { this.textContent = value; }
  });
}

function makePage() {
  // jsdom defaults to no subresource loading. The blank iframe has no src and never navigates.
  const dom = new JSDOM(`<!doctype html><body>
    <iframe id="iframe-xk"></iframe>
    <button type="button" id="submitButton" title="确认选择">提交</button>
  </body>`, {
    url: 'http://zhjw.scu.edu.cn/student/courseSelect/courseSelect/index#iframe-xk',
    runScripts: 'outside-only'
  });
  const { window } = dom;
  const frame = window.document.querySelector('iframe');
  const doc = frame.contentDocument;
  Object.defineProperty(doc, 'URL', {
    value: window.location.origin + '/student/courseSelect/freeCourse/index',
    configurable: true, writable: true
  });
  for (const view of [window, frame.contentWindow]) {
    view.XMLHttpRequest = view.fetch = view.WebSocket = undefined;
    mockRendering(view);
  }
  doc.body.innerHTML = `<input id="kch"><button id="queryButton">查询</button>
    <table id="rxk_tab">
      <thead><tr>${headings.map(name => `<th>${name}</th>`).join('')}</tr></thead>
      <tbody></tbody>
    </table>`;
  const table = doc.getElementById('rxk_tab');
  for (const [code, name, teacher, time, seats] of courses) {
    const row = table.tBodies[0].insertRow();
    row.dataset.course = code;
    row.insertCell().innerHTML = `<input type="checkbox" id="${code}_2026-2027-2-1" value="${code}">`;
    for (const value of ['示例学院', `${name}(${code})`, '2', '选修', '通识课', '考查', teacher,
      seats + '/点击查看', '直选式', '可选可退', '', '是', '', time, '模拟教室']) {
      row.insertCell().textContent = value;
    }
  }
  window.eval(reader);
  return { dom, window, doc, frame, table,
    query: doc.getElementById('queryButton'), submit: window.document.getElementById('submitButton') };
}

module.exports = { makePage };
