(() => {
  "use strict";
  const demo = document.body?.dataset.scuDemo === "1" &&
    (location.protocol === "file:" || location.hostname === "127.0.0.1");
  const isCoursePage = () => location.hostname === "zhjw.scu.edu.cn" &&
    /^https?:$/.test(location.protocol) &&
    location.pathname === "/student/courseSelect/courseSelect/index";
  const allowed = () => window === window.top && (demo || isCoursePage());
  const text = node => (node?.innerText ?? node?.textContent ?? "").trim().replace(/\s+/g, " ");
  const label = node => (node?.value && node.tagName === "INPUT" ? node.value : text(node)).replace(/\s/g, "");
  const courseId = /^(\d{9}_\d{2})_(\d{4}-\d{4}-\d+-\d+)$/;
  const unique = (doc, selector) => {
    const nodes = doc.querySelectorAll(selector);
    return nodes.length === 1 ? nodes[0] : null;
  };
  function visible(el) {
    if (!el?.isConnected || el.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
    if (typeof el.checkVisibility === "function") {
      return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
    }
    return el.getClientRects().length > 0;
  }
  function enabled(el) {
    return visible(el) && !el.matches(":disabled") &&
      !el.closest('[aria-disabled="true"], .disabled, .is-disabled') &&
      el.ownerDocument.defaultView.getComputedStyle(el).pointerEvents !== "none";
  }
  function getPage() {
    if (!allowed()) throw Error("请在川大教务系统的选课页使用。");
    const frames = [...document.querySelectorAll("iframe")].filter(frame => {
      if (!visible(frame) || !frame.contentDocument) return false;
      const url = new URL(frame.contentDocument.URL);
      return demo ? url.href === "about:srcdoc" && frame.id === "iframe-xk"
        : url.origin === location.origin && url.pathname === "/student/courseSelect/freeCourse/index";
    });
    if (frames.length !== 1) throw Error("请切换到「自由选课」，查询后再读取。");
    const frame = frames[0], doc = frame.contentDocument;
    const table = unique(doc, "table#rxk_tab");
    const query = unique(doc, "#queryButton");
    const submit = unique(document, "#submitButton");
    if (!visible(table) || !visible(query) || label(query) !== "查询" ||
        !visible(submit) || label(submit) !== "提交") {
      throw Error("未识别到选课表、查询或提交按钮，请等页面加载完成。");
    }
    return { frame, doc, table, query, submit };
  }
  function read(table) {
    const head = [...table.rows].find(row => [...row.cells].some(c => text(c).includes("课余量")));
    if (!head) throw Error("未找到课余量表头，已停止。");
    const fields = [...head.cells].map(c => text(c).replace(/\s/g, ""));
    const col = name => fields.findIndex(v => v === name);
    const ix = [col("选择"), col("课程"), col("教师"), fields.findIndex(v => /^课余量(?:[\/／]|$)/.test(v)),
      col("选课模式"), col("选课控制"), col("上课时间"), col("上课地点")];
    if (ix.includes(-1)) throw Error("课程表的列与预期不符，已停止。");
    const list = [];
    for (const row of table.rows) {
      // A course can span several timetable rows. Only the row with its own checkbox identifies it.
      if (row === head || row.cells.length < fields.length || !visible(row)) continue;
      const [first, title, teacher, seats, mode, control, time, place] = ix.map(i => row.cells[i]);
      const box = unique(first, 'input[type="checkbox"]');
      const id = box?.id.match(courseId);
      if (!id) continue;
      const match = text(title).match(/^(.+?)\s*[(（]\s*(\d{9}_\d{2})\s*[)）]$/);
      if (!match || match[2] !== id[1]) continue;
      const count = text(seats).match(/^(\d+)\s*(?:[\/／]\s*(?:点击查看|\d+))?$/);
      const meetings = [{ time: text(time), place: text(place) }];
      let extra = row;
      const span = Math.max(first.rowSpan, title.rowSpan);
      for (let part = 1; part < span; part++) {
        extra = extra?.nextElementSibling;
        if (!extra || extra.cells?.length !== 2) {
          meetings.push({ time: "", place: "" });
          break;
        }
        meetings.push({ time: text(extra.cells[0]), place: text(extra.cells[1]) });
      }
      list.push({
        id: box.id, code: id[1], term: id[2], name: match[1].trim(),
        teacher: text(teacher), time: meetings.map(m => m.time).join("；"),
        place: meetings.map(m => m.place).join("；"), meetings, box,
        category: text(row.cells[col("课程类别")]), category2: text(row.cells[col("课程类别2")]),
        selected: text(control) === "已选",
        seats: count ? Number(count[1]) : null,
        direct: text(mode) === "直选式" && ["可选可退", "可选不可退", "只选不退"].includes(text(control))
      });
    }
    return list;
  }
  const identity = ({ id, code, name, teacher, time, place }) => ({ id, code, name, teacher, time, place });
  const same = (a, b) => Object.keys(identity(a)).every(k => a[k] === b[k]);
  function preferences(page) {
    const nodes = page.doc.querySelectorAll("select, input:not([type=hidden]):not([type=button]):not([type=submit])");
    return JSON.stringify([...nodes].filter(el => !page.table.contains(el) && visible(el))
      .map(el => [el.id, el.value, el.checked]));
  }
  function categories(doc) {
    const selected = {};
    for (const [id, key] of [["kclbdm", "category"], ["kclbdm2", "category2"]]) {
      const option = doc.getElementById(id)?.selectedOptions?.[0];
      const value = text(option);
      if (value && !/全部|请选择|^不限$|^所有/.test(value)) selected[key] = value;
    }
    return selected;
  }
  function checked() {
    const docs = [document, ...[...document.querySelectorAll("iframe")].map(f => f.contentDocument).filter(Boolean)];
    return docs.flatMap(doc => [...doc.querySelectorAll('input[type="checkbox"]:checked,input[type="radio"]:checked')]
      .filter(el => el.closest("#rxk_tab") || courseId.test(el.id) || courseId.test(el.value)));
  }
  function guards(page) {
    const docs = [document, page.doc];
    const dialogs = [];
    for (const doc of docs) {
      const blockers = doc.querySelectorAll('input[type="password"],input[id*="captcha" i],input[id*="yzm" i],input[placeholder*="验证码"],iframe[src*="captcha" i],.geetest_panel,.g-recaptcha');
      if ([...blockers].some(visible) || /排队中|正在排队|前方还有.{0,8}人|输入验证码|滑块验证|操作过于频繁|访问过于频繁|请求过于频繁|请稍后再试|登录(已)?(失效|超时|过期)|请重新登[录陆]|系统繁忙|会话已过期/.test(doc.body.innerText)) {
        throw Error("页面要求验证、排队或稍后再试。请手动检查。");
      }
      const selector = 'dialog[open],[role="dialog"],[role="alertdialog"],.modal,.layui-layer,.ui-dialog,.bootbox,.sweet-alert,.swal2-popup,.jconfirm-box,.messager-window,.el-message-box,.weui-dialog';
      for (const node of doc.querySelectorAll(selector)) {
        if (visible(node) && !dialogs.some(parent => parent.contains(node))) dialogs.push(node);
      }
    }
    return dialogs;
  }
  globalThis.scuPage = { demo, allowed, visible, enabled, label, getPage, read, identity,
    same, preferences, checked, guards, courseId, categories };
})();
