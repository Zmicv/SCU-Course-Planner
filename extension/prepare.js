(() => {
  "use strict";
  const reader = globalThis.scuPage;
  const planPath = "/student/courseSelect/planCourse/index";
  const freePath = "/student/courseSelect/freeCourse/index";
  const requireState = (ok, message) => { if (!ok) throw Error(message); };

  // Check the recommendation page too, before any tab switch. During a navigation
  // the new iframe may still be blank, but a prompt on the main page matters.
  function inspect() {
    requireState(reader.allowed(), "请在川大教务系统的选课页使用。");
    const paths = [];
    const docs = [];
    for (const frame of document.querySelectorAll("iframe")) {
      if (!reader.visible(frame)) continue;
      const doc = frame.contentDocument;
      requireState(doc, "无法核对选课子页，请检查登录状态。");
      const url = new URL(doc.URL);
      if (url.protocol !== "about:") {
        requireState(url.origin === location.origin && !/login|signin/i.test(url.pathname),
          "选课子页已跳转，请检查登录状态。");
        paths.push(url.pathname);
      }
      if (doc.body) docs.push(doc);
    }
    for (const doc of docs.length ? docs : [document]) {
      requireState(!reader.guards({ doc }).length, "页面有待处理的弹窗，请手动检查。");
    }
    for (const doc of [document, ...docs]) {
      requireState(!/请先登录|请登录|请完成验证|安全验证|验证码|正在为您排队/.test(doc.body.innerText),
        "页面要求登录、验证或排队，请手动检查。");
    }
    requireState(!reader.checked().length, "页面已有勾选，请先手动核对。");
    return paths;
  }

  function fields(page) {
    const { doc } = page;
    function field(id, tag, optional = false) {
      const matches = doc.querySelectorAll("#" + id);
      if (reader.demo && optional && !matches.length) return null;
      requireState(matches.length === 1 && matches[0].tagName === tag, "未能唯一识别控件 " + id + "。");
      return matches[0];
    }
    const controls = {
      timetable: field("courseTable", "TABLE"),
      code: field("kch", "INPUT"),
      name: field("kcm", "INPUT", true),
      teacher: field("skjs", "INPUT", true),
      department: field("kkxsh", "SELECT", true),
      category: field("kclbdm", "SELECT", true),
      category2: field("kclbdm2", "SELECT")
    };
    requireState(reader.enabled(page.query) && reader.enabled(controls.code) && !controls.code.readOnly &&
      /^(text|search|number)$/.test(controls.code.type), "查询按钮或课程号输入框尚不可用。");
    for (const select of [controls.category, controls.category2, controls.department]) {
      if (select) requireState(!select.multiple && select.selectedOptions.length === 1, "筛选项尚未加载完成。");
    }
    reader.read(page.table);
    return controls;
  }

  async function openFree({ active = () => true, timeoutMs = 15000 } = {}) {
    requireState(Number.isFinite(timeoutMs) && timeoutMs > 0, "等待自由选课页面超时。");
    const deadline = Date.now() + Math.min(timeoutMs, 15000);
    let clicked = false, reason = "";
    function check() {
      requireState(active(), "已取消进入自由选课。");
      requireState(Date.now() < deadline, "等待自由选课页面超时。" + reason);
    }
    while (true) {
      check();
      const paths = inspect();
      let page;
      try {
        const current = reader.getPage();
        fields(current);
        page = current;
      } catch (error) {
        // During tab loading the iframe, tables and form controls can arrive separately.
        reason = error.message;
      }
      check();
      if (page) return page;
      if (!clicked && paths.includes(planPath) && !paths.includes(freePath)) {
        const links = document.querySelectorAll("li#zyxk > a");
        if (links.length) {
          const link = links[0];
          requireState(links.length === 1 && reader.label(link) === "自由选课" &&
            link.getAttribute("href") === "#iframe-xk" && !link.hasAttribute("download") &&
            (!link.target || link.target === "_self"), "无法确认自由选课入口，请手动切换。");
          const selected = '.active, [aria-selected="true"]';
          if (!link.matches(selected) && !link.parentElement.matches(selected) && reader.enabled(link)) {
            check();
            clicked = true;
            link.click();
            continue;
          }
        }
      }
      await new Promise(resolve => setTimeout(resolve, Math.min(100, deadline - Date.now())));
    }
  }

  function checkTimetable(table) {
    const cells = new Set();
    for (const cell of table.querySelectorAll("td[id]")) {
      requireState(!cells.has(cell.id), "已有课表的节次重复，无法核对冲突。");
      cells.add(cell.id);
    }
    for (let day = 1; day <= 7; day++) {
      for (let period = 1; period <= 12; period++) {
        requireState(cells.has(day + "_" + period), "已有课表不完整，无法核对冲突。");
      }
    }
  }

  function configure(page, plan) {
    inspect();
    const current = reader.getPage();
    requireState(["frame", "doc", "table", "query", "submit"].every(k => current[k] === page?.[k]),
      "自由选课页面已变化，请重新准备。");
    const { code, name, teacher, department, category, category2, timetable } = fields(current);
    if (plan?.rules?.avoid) checkTimetable(timetable);
    const selected = select => select?.selectedOptions[0].textContent.trim();
    const conflict = "页面筛选条件与计划不一致，已保留原设置。";
    requireState(!name?.value && !teacher?.value && (!department || selected(department) === "全部") &&
      (!category || selected(category) === "全部"), conflict);

    // Deliberately avoid dispatching input/change events. Only the runner initiates a query.
    if (plan?.kind === "codes") {
      requireState(Array.isArray(plan.codes) && plan.codes.length &&
        [...plan.codes].every(c => typeof c === "string" && /^\d{9}_\d{2}$/.test(c)), "计划中的教学班编号不正确。");
      requireState(selected(category2) === "全部" && !Object.keys(reader.categories(current.doc)).length &&
        (!code.value || plan.codes.some(c => c.slice(0, 9) === code.value)), conflict);
      if (code.value) code.value = "";
    } else {
      const wanted = plan?.category;
      requireState(plan?.kind === "category" && typeof wanted === "string" && wanted.trim() &&
        !/全部|请选择|^不限$|^所有/.test(wanted), "请指定有效的课程类别2。");
      requireState(!code.value && ["全部", wanted].includes(selected(category2)), conflict);
      const options = [...category2.options].filter(o => o.textContent.trim() === wanted);
      requireState(options.length === 1 && options[0].value.trim() &&
        ![...category2.options].some(o => o !== options[0] && o.value === options[0].value) &&
        !options[0].disabled && !options[0].closest("optgroup[disabled]") &&
        reader.enabled(category2), "未找到唯一可用的课程类别2，请检查计划。");
      const old = category2.options[category2.selectedIndex];
      options[0].selected = true;
      try {
        const verified = reader.categories(current.doc);
        if (verified.category || verified.category2 !== wanted) throw Error();
      } catch {
        old.selected = true;
        throw Error("未能核实课程类别2，已恢复原设置。");
      }
    }
    return current;
  }

  globalThis.ScuPrepare = { openFree, configure };
})();
