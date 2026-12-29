(() => {
  "use strict";
  const page = globalThis.scuPage;
  const schedule = globalThis.scuSchedule;
  const renderDelay = 35;
  const clock = ms => new Date(ms).toLocaleTimeString("zh-CN", { hour12: false });
  function ensure(condition, message) {
    if (!condition) throw Error(message);
  }

  function groupCodes(codes) {
    ensure(Array.isArray(codes) && codes.length >= 1 && codes.length <= 12 &&
      new Set(codes).size === codes.length, "请提供 1 至 12 个不重复的教学班编号。");
    const groups = new Map();
    for (const code of codes) {
      ensure(typeof code === "string" && /^\d{9}_\d{2}$/.test(code), "请输入课程号和课序号，如 900000001_02。");
      const subject = code.split("_")[0];
      if (!groups.has(subject)) groups.set(subject, []);
      groups.get(subject).push(code);
    }
    return [...groups];
  }

  // Before every action find the row again. The server redraws the table on a query.
  function resolve(rows, target) {
    const found = rows.filter(row => row.code === target.code);
    ensure(found.length <= 1, target.code + " 有多条记录，无法唯一定位。");
    if (!found.length) return null;
    const row = found[0];
    ensure(page.same(row, target), target.code + " 学期、教师或上课信息已变，请重新预设。");
    ensure(row.seats !== null, target.code + " 的余量无法识别。");
    return row;
  }

  // A spinner, a changing header or the old rows still on screen do not prove
  // that the request returned. Accept new result rows or an updated seat cell.
  function resultChange(records, doc) {
    const table = doc.getElementById("rxk_tab");
    if (!table) return false;
    const header = [...table.rows].find(r => [...r.cells].some(c => c.textContent.includes("课余量")));
    if (!header) return false;
    const seats = [...header.cells].findIndex(c => c.textContent.includes("课余量"));
    const isData = row => row && row !== header && row.closest("table") === table &&
      (row.querySelector('input[type="checkbox"]') || /未查询到记录|暂无数据/.test(row.textContent));
    return records.some(change => {
      const parent = change.target.nodeType === 1 ? change.target : change.target.parentElement;
      const row = parent?.closest("tr");
      if (isData(row) && (row.cells[seats]?.contains(parent) ||
          /未查询到记录|暂无数据/.test(row.textContent))) return true;
      return [...change.addedNodes].some(n => n.nodeType === 1 &&
        (n.matches("tr") ? isData(n) : [...n.querySelectorAll("tr")].some(isData)));
    });
  }

  class CourseRunner {
    constructor(report) {
      this.codes = [];
      this.count = 0;
      this.report = (message, active, warning) => report(message, active, warning,
        { sent: this.sent, codes: [...this.codes], count: this.count });
      this.active = false;
      this.wake = () => this.tick();
      this.leave = () => this.stop("页面已离开，任务已解除。");
    }
    get sent() { return this.codes.length > 0; }
    start({ targets = [], at = 0, interval = 30, minutes = 15, batch = false,
      fast = false, category = false, searchCode = "", searchCodes, rules = {},
      deadline, canAct = () => true }) {
      if (this.active) return;
      this.codes = [];
      this.count = 0;
      this.chosen = [];
      try {
        const now = Date.now();
        ensure(!at || (Number.isFinite(at) && at > now), "请设置未来的本机时间。");
        ensure(deadline === undefined || Number.isFinite(deadline), "截止时间无效。");
        ensure(typeof canAct === "function", "无法检查任务是否有效。");
        ensure([1, 5, 10, 15, 30, 60].includes(interval) && [5, 15, 30, 60].includes(minutes), "请检查查询间隔和运行时长。");
        ensure([!!targets.length, !!category, !!searchCode, searchCodes !== undefined].filter(Boolean).length === 1, "请指定一种选课方式。");
        ensure(new Set(targets.map(t => t.code)).size === targets.length, "请先选择不重复的教学班。");
        this.groups = searchCode ? groupCodes([searchCode]) : searchCodes === undefined ? [] : groupCodes(searchCodes);
        this.currentCodes = null;
        this.canAct = canAct;
        this.deadline = deadline ?? Infinity;
        this.startTime = at || now;
        this.endTime = Math.min(this.deadline, this.startTime + minutes * 60000);
        ensure(this.startTime < this.endTime, "截止时间已过或不晚于启动时间。");
        this.base = page.getPage();
        this.categories = category ? page.categories(this.base.doc) : null;
        ensure(!category || Object.keys(this.categories).length, "请先在教务页选定课程类别或课程类别2。");
        this.rules = rules;
        this.fast = fast && targets.length > 0;
        this.reason = "";
        this.url = location.href;
        this.innerUrl = this.base.doc.URL;
        this.filters = page.preferences(this.base);
        this.targets = targets.map(page.identity);
        this.batch = batch && targets.length > 0;
        this.interval = interval * 1000;
        this.nextQuery = this.startTime;
        this.phase = "waiting";
        this.active = true;
        const rows = page.read(this.check().table);
        for (const target of this.targets) {
          const row = resolve(rows, target);
          ensure(row && row.direct, target.code + " 未在当前结果中或不可直选，请重新查询。");
        }
        window.addEventListener("pagehide", this.leave);
        window.addEventListener("hashchange", this.leave);
        this.tick();
      } catch (e) {
        this.stop(e.message, true);
      }
    }
    stop(message = "已停止。", warning = false) {
      this.active = false;
      clearTimeout(this.timer);
      this.observer?.disconnect();
      window.removeEventListener("pagehide", this.leave);
      window.removeEventListener("hashchange", this.leave);
      if (!this.sent && this.chosen?.length) message += " 请核对页面上留下的勾选。";
      this.chosen = [];
      this.report(message, false, warning);
    }
    later(ms) {
      clearTimeout(this.timer);
      const remaining = (this.sent ? this.deadline : this.endTime) - Date.now();
      if (this.active) this.timer = setTimeout(this.wake, Math.max(0, Math.min(ms, remaining)));
    }
    guard() {
      ensure(this.active && location.href === this.url, "选课页面已切换，任务已停止。");
      ensure(this.canAct() === true, "任务已取消或失效。");
      ensure(Date.now() < (this.sent ? this.deadline : this.endTime),
        this.sent ? "已到截止时间，未继续确认。" : "监测时间已到，共查询 " + this.count + " 次，未提交。");
    }
    check() {
      this.guard();
      const current = page.getPage();
      ensure(current.doc === this.base.doc && current.doc.URL === this.innerUrl &&
        current.frame === this.base.frame, "选课标签已切换，任务已停止。");
      ensure(page.preferences(current) === this.filters, "查询条件发生变化，请重新启动。");
      const dialogs = page.guards(current);
      ensure(!dialogs.length || this.sent, "有弹窗需要处理，任务已停止。");
      const marked = page.checked();
      ensure(marked.length === this.chosen.length && this.chosen.every(r => marked.includes(r.box)),
        "勾选与本次任务不一致，请检查其他勾选。");
      return { ...current, dialogs };
    }
    query(current) {
      ensure(page.enabled(current.query), "查询暂不可用，请检查页面。");
      if (this.groups.length) {
        const [subject, codes] = this.groups[this.count % this.groups.length];
        const input = current.doc.getElementById("kch");
        ensure(input?.tagName === "INPUT" && page.enabled(input) && !input.readOnly, "未识别到课程号查询框。");
        input.value = subject;
        ensure(input.value === subject, "课程号无法写入查询框。");
        this.currentCodes = codes;
        this.filters = page.preferences(current);
      }
      this.phase = "query";
      this.timeout = Date.now() + 12000;
      this.changed = 0;
      this.observer?.disconnect();
      // Require fresh table content. A disabled button or loading spinner is not a result.
      this.observer = new MutationObserver(records => {
        if (!this.active || !["query", "watch"].includes(this.phase)) return;
        if (!resultChange(records, current.doc)) return;
        this.changed = Date.now();
        this.later(renderDelay);
      });
      this.observer.observe(current.doc.body, { childList: true, subtree: true, characterData: true });
      this.later(300);
      this.guard();
      this.count++;
      this.nextQuery = Date.now() + this.interval;
      current.query.click();
      if (this.active) this.report("第 " + this.count + " 次查询，等待新结果…", true);
    }
    choose(current) {
      const rows = page.read(current.table);
      let candidates = this.targets;
      if (this.categories) {
        candidates = rows.filter(r => Object.entries(this.categories).every(([k, v]) => r[k] === v));
      } else if (this.currentCodes) {
        // The site may return rows from other classes. Respect the order within this subject only.
        candidates = this.currentCodes.map(code => rows.find(r => r.code === code)).filter(Boolean);
      }
      const ready = [];
      const used = new Set();
      this.reason = "";
      for (const t of candidates) {
        if (this.categories && (!t.direct || !t.seats)) continue;
        const row = resolve(rows, t);
        if (!row || !row.direct || row.seats <= 0 || !page.enabled(row.box)) continue;
        const reason = schedule.reason(current.doc, row, this.rules);
        if (reason) {
          this.reason ||= row.code + " " + reason;
          continue;
        }
        const subject = row.code.split("_")[0];
        if (!used.has(subject) && !ready.some(other => schedule.clashes(row, other))) {
          ready.push(row);
          used.add(subject);
        }
        if (ready.length && !this.batch) break;
      }
      if (!ready.length) return false;
      this.observer?.disconnect();
      this.phase = "picking";
      this.pending = this.batch ? ready : ready.slice(0, 1);
      this.pickNext();
      return true;
    }
    pickNext() {
      const current = this.check();
      const rows = page.read(current.table);
      for (const old of this.chosen) {
        const now = resolve(rows, old);
        ensure(now && now.box === old.box && now.direct && now.seats > 0, "勾选后课程状态已改变，未提交。");
        ensure(!this.categories || Object.entries(this.categories).every(([k, v]) => now[k] === v),
          "课程类别发生变化，未提交。");
      }
      if (this.chosen.length < this.pending.length) {
        const row = resolve(rows, this.pending[this.chosen.length]);
        ensure(row && row.direct && row.seats > 0 && page.enabled(row.box) && !row.box.checked,
          "目标不再可选，未提交。");
        ensure(!schedule.reason(current.doc, row, this.rules), "时间地点或课表状态变化，未提交。");
        ensure(!this.categories || Object.entries(this.categories).every(([k, v]) => row[k] === v),
          "课程类别发生变化，未提交。");
        this.guard();
        this.chosen.push(row);
        row.box.click();
        this.later(40);
        return;
      }
      ensure(page.enabled(current.submit), "提交按钮不可用。");
      this.guard();
      this.codes = this.chosen.map(row => row.code); // Latch before clicking, including on navigation.
      this.phase = "confirm";
      this.timeout = Date.now() + 4500;
      current.submit.click();
      if (this.active) this.report("已点击提交，正在核对页面提示…", true);
      this.later(120);
    }
    confirm() {
      const done = "已点击提交，请在「选课结果」中核实。";
      if (Date.now() >= this.timeout) return this.stop(done);
      const { dialogs } = this.check();
      if (!dialogs.length) return this.later(150);
      const [box] = dialogs;
      const codes = this.codes;
      const buttons = [...box.querySelectorAll('button, a, input[type=button], input[type=submit], [role=button]')]
        .filter(b => page.enabled(b) && /^(确定|确认|确认选课|确认提交)$/.test(page.label(b)));
      ensure(dialogs.length === 1 && buttons.length === 1 &&
        !box.querySelector('select,textarea,input:not([type=button]):not([type=submit]):not([type=hidden])') &&
        globalThis.scuConfirmation.matches(box.innerText, codes),
        "无法核对弹窗，请手动查看。");
      this.guard();
      this.phase = "finished";
      buttons[0].click();
      this.stop("已提交并确认 " + codes.join("、") + "。请在「选课结果」中核实。");
    }
    tick() {
      if (!this.active) return;
      try {
        this.guard();
        if (this.phase === "confirm") return this.confirm();
        if (this.phase === "picking") return this.pickNext();
        const now = Date.now();
        if (this.phase === "waiting" && now < this.startTime) {
          if (now + 1000 < this.startTime) this.check();
          this.report("将在 " + clock(this.startTime) + " 启动，剩余 " +
            Math.ceil((this.startTime - now) / 1000) + " 秒。", true);
          return this.later(Math.min(1000, this.startTime - now));
        }
        if (this.phase === "query") {
          ensure(now < this.timeout, "未收到新的课程表，已停止。请检查登录和网络。");
          const dialogs = page.guards(this.base);
          if (dialogs.length) {
            const loading = dialogs.every(el => el.matches(".layui-layer-loading") ||
              /^(正在)?(加载|查询)中[.…]*$/.test(el.innerText.trim()));
            ensure(loading, "查询时出现提示，请手动查看。");
            return this.later(150);
          }
          if (!this.changed) return this.later(400);
        }
        const current = this.check();
        if (this.phase === "waiting") {
          if (this.fast && this.choose(current)) return;
          return this.query(current);
        }
        if (this.changed) {
          if (now - this.changed < renderDelay) return this.later(renderDelay);
          this.changed = 0;
          this.phase = "watch";
          if (this.choose(current)) return;
        }
        if (now >= this.nextQuery) return this.query(current);
        this.report((this.reason ? "已跳过 " + this.reason : "暂无可选名额") + " · 第 " + this.count + " 次查询，" +
          clock(Math.min(this.nextQuery, this.endTime)) + (this.nextQuery >= this.endTime ? " 结束。" : " 再查。"), true);
        this.later(Math.min(1500, this.nextQuery - now));
      } catch (e) {
        this.stop((this.sent ? "已点击提交，未再操作。" : "") + e.message, true);
      }
    }
  }
  globalThis.ScuCourseRunner = CourseRunner;
})();
