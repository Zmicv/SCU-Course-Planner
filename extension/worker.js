"use strict";
importScripts("plan.js");

// Only this worker changes the active reservation. A saved draft never arms a job.
const PLAN = "scuReservationV2";
const ALARM = "scuWakeV2";
const version = chrome.runtime.getManifest().version;
const dashboard = chrome.runtime.getURL("planner.html");
const live = job => ["armed", "opening", "running"].includes(job?.phase);
async function load() {
  const job = (await chrome.storage.local.get(PLAN))[PLAN];
  // A persisted alarm or startup event can arrive before onInstalled.
  if (live(job) && job.extensionVersion !== version) return stopForUpdate(job);
  return job;
}
let timer, pending = Promise.resolve();
function exclusive(work) {
  const current = pending.then(work);
  pending = current.catch(() => {});
  return current;
}
async function write(job) {
  job.changed = Date.now();
  await chrome.storage.local.set({ [PLAN]: job });
  const badge = { armed: "待", opening: "进", running: "查", error: "!" }[job.phase] || "";
  await chrome.action.setBadgeText({ text: badge }).catch(() => {});
  return job;
}
async function finish(job, phase, message) {
  clearTimeout(timer);
  await chrome.alarms.clear(ALARM);
  return write({ ...job, phase, message });
}
async function stopAndNotify(job, phase, message) {
  const stopped = await finish(job, phase, message);
  if (job.phase === "running") {
    await chrome.tabs.sendMessage(job.tabId, {type:"scu:abort", id:job.id}, {frameId:0}).catch(() => {});
  }
  return stopped;
}
function stopForUpdate(job) {
  return stopAndNotify(job, "error", job.phase === "running" && !job.preview ?
    "扩展已更新，旧任务已停止。请先核对选课结果，再决定是否重新预约。" :
    "扩展已更新，旧任务已停止。如需继续，请重新预约或演练。");
}
async function wakeAt(when) {
  clearTimeout(timer);
  // Alarms wake a suspended service worker. A live worker and the open planner
  // can also trigger the same serialized check at the requested second.
  await chrome.alarms.create(ALARM, { when });
  const delay = when - Date.now();
  if (delay <= 2147483647) timer = setTimeout(() => exclusive(check), Math.max(0, delay));
}
async function openEntry(job) {
  const now = Date.now();
  if (now >= job.deadline || now > job.plan.at + 90000) {
    return finish(job, "error", "已错过启动时间，没有补交。请重新设置时间。");
  }
  try {
    // Record ownership before navigation, so a fast page can only claim its own job.
    const tab = await chrome.tabs.create({ url: "about:blank", active: true });
    job = await write({ ...job, phase: "opening", tabId: tab.id,
      message: "正在打开选课系统。如需登录，请在新标签中完成。" });
    await wakeAt(Math.min(job.deadline, job.plan.at + 120000));
    await chrome.tabs.update(tab.id, { url: ScuPlan.entry });
    return job;
  } catch (e) {
    return finish(job, "error", "无法打开选课入口，请检查 Edge。 " + e.message);
  }
}
async function check() {
  const job = await load();
  if (!live(job)) return job;
  const now = Date.now();
  if (job.phase === "armed") {
    if (now >= job.plan.at) return openEntry(job);
    await wakeAt(job.plan.at);
  } else if (job.phase === "opening") {
    const expires = Math.min(job.deadline, job.plan.at + 120000);
    if (now >= expires) return finish(job, "error", "未进入选课页。请检查登录、开放时间或网络，再重新预约。");
    await wakeAt(expires);
  } else {
    const expires = Math.min(job.deadline + 2000, job.changed + 75000);
    if (now >= expires) return finish(job, "error", "选课页已超时或断开。请在教务系统核对结果，任务不会重试。");
    await wakeAt(expires);
  }
  return job;
}
const isDashboard = sender => sender.id === chrome.runtime.id && sender.url === dashboard;
function matchesTab(sender, job) {
  if (sender.id !== chrome.runtime.id || sender.frameId !== 0 ||
      !job || !job.tabId || sender.tab?.id !== job.tabId || !sender.documentId) return false;
  const url = new URL(sender.url), correct = new URL(ScuPlan.entry);
  return ["https:", "http:"].includes(url.protocol) && url.host === correct.host &&
    url.pathname === correct.pathname && (!job.documentId || job.documentId === sender.documentId);
}
async function handle(m, sender) {
  if (m.type === "scu:planner" && matchesTab(sender, {tabId: sender.tab?.id})) {
    await chrome.runtime.openOptionsPage();
    return null;
  }
  const job = await load();
  if (isDashboard(sender)) {
    if (m.type === "scu:wake") return check();
    if (m.type === "scu:cancel") {
      if (live(job) && m.id === job.id) {
        return stopAndNotify(job, "cancelled", job.phase === "running" ?
          "已停止后续操作。已发出的提交无法撤回，请核对选课结果。" : "预约已取消。");
      }
      return job;
    }
    if (m.type === "scu:arm" || m.type === "scu:preview") {
      if (live(job)) throw Error("已有任务，请先取消或等待结束。");
      const preview = m.type === "scu:preview";
      const plan = ScuPlan.normalize({ ...m.plan, at: preview ? Date.now() + 5000 : m.plan.at });
      if (plan.at <= Date.now()) throw Error("请设置未来的开放时间。");
      const next = {
        id: crypto.randomUUID(), extensionVersion: version, plan, preview, phase: "armed", count: 0,
        deadline: plan.at + (preview ? 120000 : plan.minutes * 60000),
        message: preview ? "即将检查入口及查询结果，不会勾选或提交。" : "已预约，到点自动进入自由选课。"
      };
      await write(next);
      try { await wakeAt(plan.at); }
      catch (e) { return finish(next, "error", "定时器设置失败，请重新预约。 " + e.message); }
      return next;
    }
    if (m.type === "scu:focus" && live(job) && job.tabId) {
      const tab = await chrome.tabs.update(job.tabId, {active: true});
      await chrome.windows.update(tab.windowId, {focused: true});
      return job;
    }
    return null;
  }
  if (!matchesTab(sender, job)) return null;
  if (m.type === "scu:claim" && job.phase === "opening") {
    if (Date.now() >= Math.min(job.deadline, job.plan.at + 120000)) {
      await finish(job, "error", "进入选课页超时，未启动。");
      return null;
    }
    const started = await write({ ...job, phase: "running", documentId: sender.documentId,
      message: "正切换到自由选课并检查页面。" });
    await wakeAt(Math.min(started.deadline + 2000, started.changed + 75000));
    return started;
  }
  if (job.phase !== "running" || job.id !== m.id || job.documentId !== sender.documentId) return null;
  if (m.type === "scu:report") {
    if (Date.now() >= Math.min(job.deadline + 2000, job.changed + 75000)) {
      return finish(job, "error", "任务已过期，未继续运行。请在教务系统核对结果。");
    }
    job.count = Math.max(job.count, Number.isInteger(m.count) ? m.count : 0);
    job.message = String(m.message || "").slice(0, 380);
    if (m.sent) job.sent = true;
    if (m.end) return finish(job, m.warning ? "error" : "done", job.message);
    return write(job);
  }
  return null;
}
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (!m?.type?.startsWith("scu:")) return;
  exclusive(() => handle(m, sender)).then(value => reply({ value }),
    error => reply({ error: error.message || "执行失败" }));
  return true;
});
chrome.alarms.onAlarm.addListener(a => { if (a.name === ALARM) exclusive(check); });
chrome.tabs.onRemoved.addListener(id => exclusive(async () => {
  const job = await load();
  if (live(job) && job.tabId === id) await finish(job, "error", "选课标签已关闭，已停止。请核对是否提交。");
}));
chrome.runtime.onStartup.addListener(() => exclusive(async () => {
  const job = await load();
  if (job?.phase === "armed") await check();
  else if (live(job)) await finish(job, "error", "Edge 已重启。为避免重复提交，未恢复执行中的任务。");
}));
chrome.runtime.onInstalled.addListener(details => exclusive(async () => {
  if (details.reason !== "update") return check();
  const job = await load();
  if (live(job)) await stopForUpdate(job);
}));
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
