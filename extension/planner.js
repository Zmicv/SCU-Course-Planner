(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const JOB = "scuReservationV2", DRAFT = "scuDraftV2";
  const previous = "scuFreeCourseChoicesV1";
  const week = "一二三四五六日";
  const pad = n => String(n).padStart(2, "0");
  const localDate = d => [d.getFullYear(), pad(d.getMonth()+1), pad(d.getDate())].join("-");
  const time = d => [d.getHours(), d.getMinutes(), d.getSeconds()].map(pad).join(":");
  const dateTime = ms => localDate(new Date(ms)) + " " + time(new Date(ms));
  const isLive = task => ["armed", "opening", "running"].includes(task?.phase);
  const labels = {armed:"已预约", opening:"进入系统中", running:"正在查询", cancelled:"已取消", done:"已结束", error:"已停止"};
  let kind = "codes", job, snapshot, wakeTimer, saved = false, ready = false;
  const hint = $("codeHint").textContent;
  const offline = location.protocol === "file:" && !globalThis.chrome?.runtime?.id;
  const pressed = (button, value) => button.setAttribute("aria-pressed", String(value));
  const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); return d; };
  const getTime = () => new Date($("date").value + "T" + $("time").value).getTime();
  function note(text, warn = false) {
    $("note").textContent = text;
    $("note").hidden = !text;
    $("note").classList.toggle("warn", warn);
  }
  function setKind(next) {
    kind = next;
    $("codesBox").hidden = kind !== "codes";
    $("categoryBox").hidden = kind !== "category";
    $("codesMode").setAttribute("aria-pressed", String(kind === "codes"));
    $("categoryMode").setAttribute("aria-pressed", String(kind === "category"));
  }
  function fields() {
    return {kind, text:$("codes").value, category:$("category").value,
      date:$("date").value, time:$("time").value,
      interval:Number($("interval").value), minutes:Number($("minutes").value),
      rules:{
        days:[...$("days").children].filter(b => b.getAttribute("aria-pressed") === "true").map(b => Number(b.value)),
        from:Number($("from").value), to:Number($("to").value),
        places:$("places").value.split(/[,，、;；]/).map(s => s.trim()).filter(Boolean),
        avoid:$("avoid").checked
      }};
  }
  function restore(data) {
    setKind(data.kind === "category" ? "category" : "codes");
    $("codes").value = data.text ?? data.codes?.join("\n") ?? "";
    $("category").value = data.category || "美育课程";
    $("date").value = data.at ? localDate(new Date(data.at)) : data.date || localDate(new Date());
    $("time").value = data.at ? time(new Date(data.at)) : data.time || "";
    for (const [id, value] of Object.entries({ interval:data.interval, minutes:data.minutes,
      from:data.rules?.from ?? 1, to:data.rules?.to ?? 12 })) {
      if ([...$(id).options].some(o => o.value === String(value))) $(id).value = value;
    }
    $("avoid").checked = data.rules?.avoid !== false;
    $("places").value = data.rules?.places?.join("、") || "";
    for (const b of $("days").children) b.setAttribute("aria-pressed", String(data.rules?.days?.includes(+b.value) ?? false));
  }
  function getPlan(preview = false) {
    const data = fields();
    const codes = data.kind === "codes" ? ScuPlan.parseCodes(data.text) : [];
    const at = preview ? Date.now() + 5000 : getTime();
    if (!(at > Date.now())) throw Error("请设置未来的开放日期和时刻，精确到秒。");
    return ScuPlan.normalize({...data, codes, at});
  }
  function tick() {
    const now = new Date(), live = isLive(job), running = live && job.phase !== "armed";
    $("now").textContent = time(now);
    $("second").setAttribute("transform", "rotate(" + (now.getSeconds() * 6) + ")");
    pressed($("today"), $("date").value === localDate(now));
    pressed($("tomorrow"), $("date").value === localDate(tomorrow()));
    const when = live ? job.plan.at : getTime();
    const t = Math.ceil(((running ? job.deadline : when) - now.getTime()) / 1000);
    const days = Math.floor(t / 86400);
    $("clock").textContent = t >= 0 ?
      [Math.floor(t / 3600)%24, Math.floor(t / 60)%60, t%60].map(pad).join(":") : "--:--:--";
    $("caption").textContent = (running ? "剩余运行时间" : live && job.preview ? "距只读演练" : "距离开放") +
      (days > 0 ? "  ·  另有 " + days + " 天" : "");
    $("startText").textContent = !Number.isFinite(when) ? "设置开放时间后可预览倒计时" :
      (running ? "最晚停止于 " + time(new Date(job.deadline)) :
        (t < 0 && !live ? "已过期，请修改时间" : dateTime(when) + " 开始"));
  }
  function render() {
    const live = isLive(job);
    const data = live ? job.plan : fields();
    const rules = data.rules;
    let codes = data.codes || [], invalid = "";
    if (!live && data.kind === "codes" && data.text.trim()) {
      try { codes = ScuPlan.parseCodes(data.text); }
      catch (e) { invalid = e.message; }
    }
    $("codeHint").textContent = invalid || hint;
    $("codeHint").classList.toggle("warn", !!invalid);
    $("codes").setAttribute("aria-invalid", String(!!invalid));
    $("queries").textContent = live && job.count ? "已查 " + job.count + " 次" : "";
    for (const b of $("campus").children) pressed(b, rules.places.includes(b.textContent));
    pressed($("allDays"), !rules.days.length);
    pressed($("weekdays"), rules.days.join() === "1,2,3,4,5");
    $("counter").textContent = invalid ? "请核对编号" : codes.length + " / 12";
    $("sTarget").textContent = data.kind === "codes" ?
      (invalid ? "编号待核对" : codes.join("、") || "待填写") : (data.category || "待填写") + " · 一门";
    $("sPlace").textContent = rules.places.join(" / ") || "不限";
    $("sSlots").textContent = (rules.days.length ? "周" + rules.days.map(n=>week[n-1]).join("、") : "星期不限") +
      " · 第 " + rules.from + "–" + rules.to + " 节";
    $("sAvoid").textContent = rules.avoid ? "已开启" : "已关闭";
    $("sAvoid").dataset.on = String(rules.avoid);
    $("sRate").textContent = live && job.preview ? "只查一次，不提交" :
      "每 " + data.interval + " 秒 · 最长 " + data.minutes + " 分钟";
    $("summaryTitle").textContent = live ? (job.preview ? "只读演练" : "执行中的计划") : "计划预览";
    $("phase").textContent = live ? (job.preview ? "只读演练" : labels[job.phase]) :
      saved ? "草稿已保存 · 未预约" : "未预约";
    $("phase").dataset.active = String(live);
    $("inputs").disabled = live || (!ready && !offline);
    for (const id of ["arm","save","preview"]) $(id).disabled = !ready || live;
    $("editActions").hidden = live;
    $("liveActions").hidden = !live;
    $("focusTab").hidden = !live || !job.tabId;
    $("cancel").textContent = live && job.phase === "armed" ? "取消预约" : "停止任务";
    $("results").hidden = !job?.sent;
    tick();
  }
  async function message(type, args = {}) {
    const response = await chrome.runtime.sendMessage({type:"scu:" + type, ...args});
    if (!response || response.error) throw Error(response?.error || "无法连接扩展，请重新打开选课计划。");
    return response.value;
  }
  function changed() {
    saved = false;
    note(offline ? "当前是离线预览。正式预约请从 Edge 扩展菜单打开程序。" : "");
    render();
  }
  function showJob(next) {
    if (next && job && next.changed < job.changed) return;
    clearTimeout(wakeTimer);
    const wasActive = isLive(job);
    job = next;
    if (job?.phase === "armed") {
      const fire = () => {
        const delay = job.plan.at - Date.now();
        if (delay > 0) wakeTimer = setTimeout(fire, Math.min(delay, 2147483647));
        else message("wake").catch(e => note(e.message, true));
      };
      fire();
    }
    if (isLive(job) && !wasActive && !job.preview) {
      if ($("review").open) $("review").close();
      restore(job.plan);
    }
    if (job) {
      const prefix = isLive(job) ? "" : (job.preview ? "上次演练 · " : "上次任务 · ");
      note(prefix + job.message, job.phase === "error");
    }
    render();
  }
  async function save() {
    if (!ready || isLive(job)) return;
    await chrome.storage.local.set({[DRAFT]:fields()});
    saved = true;
    render();
    note("草稿已保存在此浏览器中，还没有预约。");
  }
  async function run(preview) {
    if (!ready || isLive(job)) return;
    const plan = preview ? getPlan(true) : snapshot;
    if (!preview) await save();
    showJob(await message(preview ? "preview" : "arm", {plan}));
  }
  const safe = fn => async () => {
    try { await fn(); } catch (e) { note(e.message, true); }
  };
  async function init() {
    $("tz").textContent = "本机时间 · " + Intl.DateTimeFormat().resolvedOptions().timeZone;
    $("help").onclick = () => $("manual").showModal();
    $("helpClose").onclick = () => $("manual").close();
    for (let i=1; i<=12; i++) for (const id of ["from","to"]) $(id).append(new Option("第 " + i + " 节", i));
    [...week].forEach((letter, i) => {
      const b = document.createElement("button");
      b.value = i + 1;
      b.textContent = "周" + letter;
      b.onclick = () => {b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true")); changed();};
      $("days").append(b);
    });
    $("inputs").disabled = true;
    $("today").onclick = () => { $("date").value = localDate(new Date()); changed(); };
    $("tomorrow").onclick = () => { $("date").value = localDate(tomorrow()); changed(); };
    $("soon").onclick = () => {
      const next = new Date(Date.now() + 300000);
      $("date").value = localDate(next);
      $("time").value = time(next);
      changed();
    };
    for (const b of $("campus").children) b.onclick = () => {
      const places = new Set(fields().rules.places);
      if (!places.delete(b.textContent)) places.add(b.textContent);
      $("places").value = [...places].join("、");
      changed();
    };
    function selectDays(n) {
      for (const b of $("days").children) pressed(b, Number(b.value) <= n);
      changed();
    }
    $("weekdays").onclick = () => selectDays(5);
    $("allDays").onclick = () => selectDays(0);
    $("codesMode").onclick = () => { setKind("codes"); changed(); };
    $("categoryMode").onclick = () => { setKind("category"); changed(); };
    $("inputs").oninput = changed;
    $("save").onclick = safe(save);
    $("preview").onclick = safe(() => run(true));
    $("arm").onclick = safe(() => {
      if (!ready || isLive(job)) return;
      snapshot = getPlan();
      $("confirmText").textContent = ScuPlan.summary(snapshot);
      $("review").showModal();
    });
    $("confirm").onclick = safe(async () => { $("review").close(); await run(false); });
    $("back").onclick = () => $("review").close();
    $("cancel").onclick = safe(async () => {showJob(await message("cancel", {id:job.id}));});
    $("focusTab").onclick = safe(() => message("focus"));
    tick();
    setInterval(tick, 500);
    if (!globalThis.chrome?.storage?.local || !chrome.runtime?.id) {
      restore(offline && location.hash === "#example" ?
        {text:"900000001_02\n900000001_01",at: Date.now()+4065000,rules:{places:["江安"],days:[1,2,3,4,5],from:3,to:10}} : {});
      render();
      note("普通文件预览无法预约。请从 Edge 扩展菜单打开「川大选课程序」。", !offline);
      return;
    }
    const data = await chrome.storage.local.get([JOB, DRAFT, previous]);
    const old = data[previous];
    restore(data[DRAFT] || {
      text: old?.targets?.map(t => t.code).join("\n") || old?.searchCode || "",
      interval:old?.period, minutes:old?.limit, rules:old?.filters
    });
    saved = !!data[DRAFT];
    ready = true;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes[JOB]) showJob(changes[JOB].newValue);
    });
    showJob(data[JOB]);
  }
  init().catch(e => note(e.message, true));
})();
