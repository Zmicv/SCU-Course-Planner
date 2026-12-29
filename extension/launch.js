(() => {
  "use strict";
  const page = globalThis.scuPage;
  const panel = globalThis.scuPanel;
  if (!panel || !page.allowed() || page.demo) return;
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const send = async data => {
    const answer = await chrome.runtime.sendMessage(data);
    if (!answer || answer.error) throw Error(answer?.error || "预约已断开。");
    return answer.value;
  };

  // Rehearsals never instantiate the enrollment runner or touch a course checkbox.
  async function rehearse(current, plan, active) {
    const { doc, table, query } = current;
    const input = doc.getElementById("kch");
    if (plan.kind === "codes") input.value = plan.codes[0].slice(0, 9);
    const before = new Set(table.rows);
    if (!active() || !page.enabled(query)) throw Error("查询暂不可用。");
    query.click();
    const limit = Date.now() + 12000;
    while (active() && Date.now() < limit) {
      await wait(120);
      if (!active()) throw Error("演练已停止。");
      if (page.guards(current).length) throw Error("页面出现提示，请手动核对。");
      const result = page.getPage();
      if (result.doc !== doc) throw Error("页面已切换。");
      const updated = [...result.table.rows].some(row => !before.has(row) &&
        (row.querySelector('input[type="checkbox"]') || /未查询到记录|暂无数据/.test(row.textContent)));
      if (!updated) continue;
      const rows = page.read(result.table);
      const hits = rows.filter(row => plan.kind === "codes" ?
        plan.codes.includes(row.code) : row.category2 === plan.category);
      return "演练完成。已进入自由选课，" +
        (plan.kind === "codes" ? "查询首个课程号 " + input.value : "查询「" + plan.category + "」") +
        "，读到 " + rows.length + " 个班，目标匹配 " + hits.length + " 个。未勾选或提交。";
    }
    throw Error("没有收到新的课程列表，演练未提交。");
  }

  async function start() {
    const job = await send({type:"scu:claim"});
    if (!job) return;
    const { id, plan, deadline } = job;
    let open = true, runner, last = 0, ping = 0, lease = Date.now();
    const active = () => open && !!chrome.runtime?.id && Date.now() < deadline &&
      Date.now() - lease < 60000 && document.getElementById("scu-local-helper")?.isConnected === true;
    const onStore = (changes, area) => {
      if (area !== "local" || !changes.scuReservationV2) return;
      const current = changes.scuReservationV2.newValue;
      if (current?.phase !== "running" || current.id !== id) cancel();
    };
    const onCommand = m => { if (m?.type === "scu:abort" && m.id === id) cancel(); };
    const onLeave = () => cancel("已离开预约选课页，请核对结果。");
    function clean() {
      open = false;
      clearInterval(ping);
      window.removeEventListener("pagehide", onLeave);
      chrome.storage.onChanged.removeListener(onStore);
      chrome.runtime.onMessage.removeListener(onCommand);
    }
    function report(message, running, warning = false, info = {}) {
      if (!open) return;
      if (info.sent && info.codes?.length) message = info.codes.join("、") + " · " + message;
      panel.status(message, !running, warning);
      if (!running) clean();
      else if (last && Date.now() - last < 5000 && !info.sent) return;
      last = Date.now();
      send({type:"scu:report", id, end:!running, warning, message, sent:!!info.sent, count:info.count || 0})
        .then(updated => {
          if (updated?.phase === "running" && updated.id === id) lease = Date.now();
          else if (open) cancel();
        }).catch(() => { if (open) cancel("预约管理器断开，任务已停止。"); });
    }
    function cancel(message = "已停止预约。已发出的提交请在选课结果中核实。") {
      if (!open) return;
      if (runner?.active) runner.stop(message, true);
      else report(message, false, true);
    }
    chrome.storage.onChanged.addListener(onStore);
    chrome.runtime.onMessage.addListener(onCommand);
    window.addEventListener("pagehide", onLeave);
    try {
      await panel.initialized;
      const state = (await chrome.storage.local.get("scuReservationV2")).scuReservationV2;
      if (!active() || state?.phase !== "running" || state.id !== id) return cancel();
      panel.reserve(job, () => cancel());
      const current = await ScuPrepare.openFree({ active, timeoutMs: 15000 });
      if (!active()) return cancel();
      ScuPrepare.configure(current, plan);
      if (job.preview) {
        const message = await rehearse(current, plan, active);
        return report(message, false, false, {count:1});
      }
      const scope = plan.kind === "codes" ? {searchCodes:plan.codes} : {category:true};
      runner = new ScuCourseRunner(report);
      runner.start({ ...scope, rules:plan.rules, interval:plan.interval,
        minutes:plan.minutes, deadline, canAct:active });
      if (open) ping = setInterval(() => {
        if (!active()) return cancel("已到期或失去连接，请核对选课结果。");
        if (Date.now() - last > 12000) report("正在等待下一轮查询。", true, false, {count:runner.count});
      }, 10000);
    } catch (error) {
      report(error.message, false, true);
    }
  }
  start().catch(error => console.warn("预约入口未启动", error.message));
})();
