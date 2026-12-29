(() => {
  "use strict";
  const api = globalThis.scuPage;
  if (!api.allowed() || document.getElementById("scu-local-helper")) return;
  const host = document.createElement("div");
  host.id = "scu-local-helper";
  const root = host.attachShadow({ mode: api.demo ? "open" : "closed" });
  const $ = id => root.getElementById(id);
  const dock = api.demo && document.getElementById("demo-panel");
  if (dock) host.setAttribute("data-docked", "");
  root.innerHTML = `
  <style>
    :host {
      all:initial; position:fixed !important; top:20px !important; right:20px !important;
      z-index:2147483500 !important; color-scheme:light; direction:ltr;
      font:14px/1.5 "Segoe UI","Microsoft YaHei UI","Microsoft YaHei",sans-serif;
      color:#16263f; --blue:#315be8; --muted:#596b84; --border:#dfe5ef; --wash:#f4f6fa;
      --teal:#087864; --gap:17px; text-align:left; font-variant-numeric:tabular-nums;
    }
    :host([data-docked]) { position:static !important; display:block; width:100% }
    * { box-sizing:border-box }
    [hidden] { display:none !important }
    button, input, select { color:inherit; font:inherit; border:none; border-radius:8px; background:white; min-width:0 }
    input,select { padding:7px 9px; width:100%; border:1px solid #d3dcea; font-size:13px }
    input::placeholder { color:#748399 }
    button, select, summary, input[type=checkbox] { cursor:pointer }
    button { padding:0 }
    :disabled { opacity:.58; cursor:default }
    :focus-visible { outline:3px solid #9eb6ff; outline-offset:1px }
    input:focus, select:focus { border-color:var(--blue); box-shadow:0 0 0 3px #315be81c; outline:none }
    button, input, select { transition:background .15s, border-color .15s }
    @media(prefers-reduced-motion:reduce) { * { transition:none } }
    .line,.row,header,.brand,#mini,.tools { display:flex; gap:8px; align-items:center }
    .row,header { justify-content:space-between }
    .brand { font-size:16px; font-weight:670; gap:9px }
    .mark { display:grid; place-items:center; width:32px; height:32px; border-radius:9px; background:var(--blue); color:white }
    #mini,.panel { background:white; border:1px solid var(--border); box-shadow:0 14px 42px #16263f21,0 2px 8px #16263f0a }
    #mini { font-weight:650; padding:7px 14px 7px 7px; border-radius:13px; color:#16263f }
    #mini[data-live] { color:var(--teal); border-color:#9acfc1 }
    .panel { border-radius:17px; width:min(390px,100vw - 40px); max-height:calc(100vh - 40px);
      display:flex; flex-direction:column; overflow:hidden }
    :host([data-docked]) .panel { width:100%; max-height:none; box-shadow:0 4px 18px #16263f07 }
    :host([data-docked]) #mini { width:100%; padding:12px; box-shadow:0 3px 10px #16263f07 }
    header { padding:13px var(--gap); border-bottom:1px solid var(--border); flex:none }
    .badge { background:#edf2ff; color:#264bc1; padding:3px 7px; font-size:11px; font-weight:550; border-radius:5px }
    .badge[data-live] { background:#e4f6f2; color:var(--teal) }
    #fold { display:grid; place-items:center; height:28px; width:28px; color:var(--muted) }
    #fold:hover,#mini:hover { background:#f2f5ff }
    #workspace { overflow:auto; overscroll-behavior:contain; scrollbar-width:thin; min-height:0 }
    section { padding:13px var(--gap) 0 }
    b { font-weight:630 }
    .note, small, #total { font-size:12px; color:var(--muted) }
    p { margin:6px 0 0 }
    .sub { display:inline-flex; gap:4px; align-items:center; color:#274fcf; font-size:12px; font-weight:550; padding:2px 0 }
    .sub:enabled:hover { text-decoration:underline }
    #tabs { display:grid; grid-template-columns:1fr 1fr 1.15fr; padding:3px; gap:2px;
      background:#edf1f7; margin:14px var(--gap) 0; border-radius:10px }
    #tabs button { font-size:13px; background:transparent; padding:6px 0; color:#4c607f; border-radius:7px }
    #tabs button:hover { color:var(--blue) }
    #tabs button[aria-pressed=true] { background:white; box-shadow:0 1px 4px #16263f17; color:#264ecd; font-weight:640 }
    #searchCode { margin:7px 0; font-variant-numeric:tabular-nums }
    #manual label { font-weight:600 }
    #total { font-weight:500; color:var(--muted) }
    .search { position:relative; margin:8px 0 }
    .search svg { position:absolute; top:10px; left:11px; color:#748399; pointer-events:none }
    #find { padding-left:34px }
    #list,#queue { overflow:auto; scrollbar-width:thin; display:grid; gap:6px; scrollbar-color:#c6d0df transparent }
    #list { max-height:clamp(144px,20vh,199px) }
    #list .note { text-align:center; margin:0; padding:14px; background:var(--wash); border-radius:9px }
    .course { width:100%; text-align:left; background:white; border:1px solid var(--border); padding:7px 10px;
      display:flex; gap:9px; align-items:center; border-radius:10px }
    .course:hover:enabled { border-color:#8fa7f7; background:#f8faff }
    .course[aria-pressed=true] { background:#f1f5ff; border-color:#92aaf5 }
    .course:focus-visible,#queue button:focus-visible { outline-offset:-3px }
    .box { border-radius:5px; font-size:12px; font-weight:650; border:1px solid #bdc9d9;
      width:18px; height:18px; display:grid; place-content:center; flex:none }
    [aria-pressed=true] .box { background:var(--blue); color:white; border-color:var(--blue) }
    .info { flex:1; min-width:0; overflow-wrap:anywhere }
    .info b,.info small { display:block }
    .info b { font-size:13px }
    .info small { margin-top:1px }
    .seats { font-weight:600; font-size:12px; color:var(--teal); background:#e5f6f1; border-radius:6px; padding:3px 7px; flex:none }
    .full { color:#925318; background:#fff3e1 }
    .unavailable { color:#536985; background:#eaf0f8 }
    #queue { max-height:129px; margin-top:6px }
    .pick { font-size:12px; background:var(--wash); border-radius:8px; padding:6px 9px; overflow-wrap:anywhere }
    .tools { gap:2px; flex:none }
    .tools button { color:var(--muted); width:23px; height:23px; background:transparent; font-size:16px; line-height:1 }
    .tools button:hover:enabled { color:var(--blue); background:#e2eaff }
    .tools .remove:hover { color:#a92c38; background:#ffeaee }
    .tools button:disabled { opacity:.25 }
    .miss { color:#944b0e; background:#fff5e7 }
    .settings { display:grid; gap:10px; font-size:13px; border-top:1px solid var(--border); margin-top:13px }
    .settings label { white-space:nowrap }
    .fieldPair { display:grid; grid-template-columns:1fr 1fr; gap:12px }
    .fieldPair label { display:flex; align-items:center; gap:7px }
    .fieldPair select { padding:6px 4px }
    #mode { width:70% }
    #advanced summary { color:#274fcf; font-size:13px; font-weight:550 }
    #advanced summary small { margin-left:7px; font-weight:400 }
    #advanced .line,#places { margin-top:8px }
    #days { display:flex; gap:5px }
    #days button { flex:1; padding:4px; border:1px solid var(--border) }
    #days button[aria-pressed=true] { background:#eaf0ff; color:#254bca; border-color:#91aaf8; font-weight:650 }
    #daysNote { margin:8px 0 5px; display:block }
    #filterSummary { color:#45607c; display:block; overflow-wrap:anywhere }
    .line select { flex:1; padding:6px 3px }
    input[type=checkbox] { width:15px; height:15px; flex:none; accent-color:var(--blue); margin:0 }
    #when { margin-top:-2px }
    footer { padding:13px var(--gap) 14px; flex:none }
    #status { font-size:12px; border-radius:8px; padding:9px 11px; background:var(--wash);
      color:#425977; overflow-wrap:anywhere; max-height:17vh; overflow:auto; margin-bottom:10px }
    #status[data-kind=active] { background:#e3f6f1; color:#006956 }
    #status[data-kind=warn] { background:#fff3e5; color:#91440b }
    footer button { background:var(--blue); color:white; font-weight:620; width:100%; padding:10px }
    footer button:enabled:hover { background:#2048d3 }
    #stop { background:#b12c39 }
    #stop:hover { background:#97212d }
    .fine { text-align:center; margin-top:7px; font-size:11px; color:var(--muted) }
    @media(max-width:415px) {
      :host { --gap:12px; right:10px !important }
      .panel { width:calc(100vw - 20px) }
      .brand { font-size:14px; gap:5px }
      .fieldPair { grid-template-columns:1fr }
      .badge { font-size:10px; padding:2px 4px }
    }
    @media(max-height:740px) {
      :host { top:8px !important }
      .panel { max-height:calc(100vh - 16px) }
      section { padding-top:10px }
      header { padding:9px var(--gap) }
      footer { padding-block:10px }
    }
    @media(max-height:465px) {
      .panel { overflow:auto; overscroll-behavior:contain }
      #workspace { overflow:visible; flex:none }
    }
  </style>
  <button id="mini" hidden><span class="mark"></span><span id="miniText">川大选课程序</span></button>
  <div class="panel" id="panel" role="region" aria-label="川大选课程序">
    <header>
      <div class="brand"><span id="icon" class="mark"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/><path d="m8 15 3 3 5-5" stroke="#ABF3DC"/></svg></span>
        川大选课程序 <span class="badge" id="tag">自由选课</span>
      </div>
      <div class="line"><button id="planner" class="sub" hidden>预约选课</button>
        <button title="收起，任务会继续" aria-label="收起" id="fold"><svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button></div>
    </header>
    <div id="workspace">
      <div id="tabs" role="group" aria-label="选课方式">
        <button id="pick" aria-pressed="true">指定班级</button>
        <button id="code" aria-pressed="false">按编号搜</button>
        <button id="category" aria-pressed="false">按类别捡漏</button>
      </div>
      <section id="manual" hidden>
        <label for="searchCode">教学班编号</label>
        <input id="searchCode" autocomplete="off" maxlength="12" placeholder="例如 900000001_02" aria-label="教学班编号">
        <div class="note">输入 9 位课程号、下划线和 2 位课序号。开始后只查该班，保留教务页的其他筛选条件。</div>
      </section>
      <section id="categoryInfo" hidden>
        <div class="row"><b>当前类别</b><button class="sub" id="rescan">读取当前条件</button></div>
        <p class="note">在教务页选好「课程类别」或「课程类别2」，再读取条件。当前没有余量也能启动。</p>
      </section>
      <section id="browse">
        <div class="row"><div><b>选择教学班</b> <span id="total"></span></div>
          <button class="sub" id="scan"><svg width="14" height="14" viewBox="0 0 20 20" stroke="currentColor" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16.5 9A6.6 6.6 0 1 0 15 14M12 9h5V4"/></svg>重新读取</button>
        </div>
        <div class="search">
          <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="8.5" cy="8.5" r="6"/><path d="m13 13 4.5 4.5"/></svg>
          <input id="find" aria-label="筛选当前结果" type="search" placeholder="搜索课程、编号、教师或地点" autocomplete="off">
        </div>
        <div id="list" role="group" aria-label="当前教学班"></div>
      </section>
      <section>
        <div class="row"><b id="queueTitle">预设顺序</b><button id="clear" class="sub">清空</button></div>
        <div id="queue" role="group" aria-labelledby="queueTitle"></div>
      </section>
      <section class="settings" id="settings">
        <div class="row" id="batchRow"><label for="mode">提交方式</label>
          <select id="mode"><option value="one">按顺序只选一门</option><option value="batch">不同课程各选一个班</option></select>
        </div>
        <div class="fieldPair">
          <label>查询间隔<select id="period"><option value="1">1 秒</option><option value="5">5 秒</option><option value="10">10 秒</option><option value="15" selected>15 秒</option><option value="30">30 秒</option><option value="60">60 秒</option></select></label>
          <label>运行时长<select id="limit"><option value="5">5 分钟</option><option value="15" selected>15 分钟</option><option value="30">30 分钟</option><option value="60">60 分钟</option></select></label>
        </div>
        <div class="fieldPair">
          <label id="avoidLabel" title="按星期和节次核对，不区分周次"><input type="checkbox" id="avoid" checked>避开课表冲突</label>
          <label title="按电脑本地时间启动"><input type="checkbox" id="timed">定时开始</label>
        </div>
        <input id="when" type="datetime-local" step="1" hidden aria-label="定时开始时间">
        <details id="advanced">
          <summary>上课时间和地点<small id="conditionHint"></small></summary>
          <small id="daysNote">可上课的星期，留空不限</small>
          <div id="days" role="group" aria-labelledby="daysNote"></div>
          <div class="line">第<select id="from" aria-label="最早上课节次"></select>至<select id="to" aria-label="最晚下课节次"></select>节内</div>
          <input id="places" maxlength="100" autocomplete="off" aria-label="可接受的上课地点" placeholder="例如江安、望江或教学楼名称">
          <small>多个地点用逗号分隔。每次课的时间和地点都须符合所选条件。</small>
        </details>
      </section>
      <section id="filterLine" hidden><small id="filterSummary"></small></section>
    </div>
    <footer>
      <div id="status" role="status"></div>
      <button id="start" disabled aria-describedby="fine">开始自动选课</button>
      <button id="stop" hidden>停止任务</button>
      <div class="fine" id="fine">只提交一次 · 仅自动确认可核对的选课弹窗</div>
    </footer>
  </div>`;
  root.querySelector("#mini .mark").append($("icon").firstElementChild.cloneNode(true));
  (dock || document.documentElement).append(host);
  const cacheKey = "scuFreeCourseChoicesV1";
  const storage = api.demo ? null : globalThis.chrome?.storage?.local;
  let targets = [], rows = [], ready = false, kind = "pick", categories = {}, current, scheduled = false;
  const weekdays = "一二三四五六日";
  for (const day of weekdays) {
    const b = node("button", "", day);
    b.setAttribute("aria-pressed", "false");
    b.setAttribute("aria-label", "星期" + day);
    b.onclick = () => {
      b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") === "true" ? "false" : "true");
      update();
    };
    $("days").append(b);
  }
  for (const id of ["from", "to"]) {
    for (let i = 1; i <= 12; i++) $(id).append(new Option(i, i));
  }
  $("to").value = "12";
  const idleLabel = api.demo ? "离线演示" : "自由选课";
  const miniLabel = dock ? "展开选课面板" : "川大选课程序";
  const finePrint = api.demo ? "本地模拟，不会向教务系统提交" : "只提交一次 · 仅自动确认可核对的选课弹窗";
  $("tag").textContent = idleLabel;
  $("miniText").textContent = miniLabel;
  $("fine").textContent = finePrint;

  function rules() {
    return {
      days: [...$("days").querySelectorAll('[aria-pressed="true"]')].map(b => weekdays.indexOf(b.textContent) + 1),
      from: Number($("from").value), to: Number($("to").value),
      places: $("places").value.split(/[,，、;；]/).map(s => s.trim()).filter(Boolean),
      avoid: $("avoid").checked
    };
  }
  function renderFilters() {
    const r = rules(), parts = [];
    if (r.days.length) parts.push("周" + r.days.map(n => weekdays[n - 1]).join("、"));
    if (r.from !== 1 || r.to !== 12) parts.push("第 " + r.from + "–" + r.to + " 节内");
    if (r.places.length) parts.push(r.places.join(" / "));
    $("conditionHint").textContent = parts.length ? "已设置" : "不限";
    if (runner.active) parts.push(r.avoid ? "避开课表冲突" : "不检查课表");
    $("filterSummary").textContent = parts.join(" · ");
    $("filterLine").hidden = !parts.length;
  }
  function showMode(running) {
    $("tag").toggleAttribute("data-live", running);
    $("mini").toggleAttribute("data-live", running);
    $("tag").textContent = running ? (api.demo ? "模拟中" : "运行中") : idleLabel;
    $("tabs").hidden = running;
    $("settings").hidden = running;
    $("browse").hidden = running || kind !== "pick";
    $("batchRow").hidden = kind !== "pick";
    $("manual").hidden = running || kind !== "code";
    $("categoryInfo").hidden = running || kind !== "category";
    $("clear").hidden = running || kind !== "pick";
    $("start").hidden = running;
    $("stop").hidden = !running;
    if (dock) {
      for (const preset of document.querySelectorAll("#preset-pick, #preset-category")) {
        preset.disabled = running;
      }
    }
    for (const b of $("tabs").children) b.setAttribute("aria-pressed", String(b.id === kind));
    renderFilters();
  }

  function node(tag, cls, content) {
    const el = document.createElement(tag);
    el.className = cls;
    el.textContent = content;
    return el;
  }
  function showStatus(message, kind = "") {
    $("status").dataset.kind = kind;
    $("status").textContent = message;
  }
  const runner = new globalThis.ScuCourseRunner((message, running, warning) => {
    showMode(running);
    $("miniText").textContent = running ? "运行中 · 展开" : miniLabel;
    $("fine").textContent = running ? "请保留此页面并保持电脑唤醒" : finePrint;
    if (running !== $("queue").hasAttribute("data-busy")) {
      $("queue").toggleAttribute("data-busy", running);
      if (!running) scan();
      else renderQueue();
    }
    showStatus(message, warning ? "warn" : running ? "active" : "");
  });

  async function save() {
    if (!storage) return;
    try {
      await storage.set({ [cacheKey]: { targets, mode: $("mode").value,
        period: $("period").value, limit: $("limit").value, searchCode: $("searchCode").value,
        filters: rules() } });
    } catch {
      showStatus("预设仅在当前页面有效，无法写入浏览器存储。", "warn");
    }
  }
  function remove(index) {
    if (runner.active || scheduled) return;
    targets.splice(index, 1);
    update();
  }
  function queueTools(index, target) {
    const controls = node("span", "tools", "");
    function action(text, title, handler, disabled = false) {
      const button = node("button", "", text);
      button.title = title;
      button.setAttribute("aria-label", title + " " + target.code);
      button.disabled = disabled;
      button.onclick = handler;
      controls.append(button);
      return button;
    }
    if (targets.length > 1) {
      for (const offset of [-1, 1]) {
        const next = index + offset;
        action(offset < 0 ? "↑" : "↓", offset < 0 ? "上移" : "下移", () => {
          if (runner.active || scheduled || targets[index] !== target || !targets[next]) return;
          [targets[index], targets[next]] = [targets[next], targets[index]];
          update();
          const tools = $("queue").children[next].querySelector(".tools");
          const same = tools.children[offset < 0 ? 0 : 1];
          (same.disabled ? tools.querySelector("button:enabled") : same).focus();
        }, !targets[next]);
      }
    }
    action("×", "移除", () => remove(index)).className = "remove";
    return controls;
  }
  function renderQueue() {
    renderFilters();
    $("queueTitle").textContent = "预设顺序" + (targets.length ? " · " + targets.length : "");
    $("clear").disabled = !targets.length;
    $("queue").replaceChildren();
    const r = rules();
    const startTitle = $("timed").checked ? "启动定时选课" : kind === "category" ? "开始捡漏并自动提交" : "开始自动选课";
    $("start").textContent = startTitle;
    if (kind !== "pick") {
      const searching = kind === "code";
      const code = $("searchCode").value.trim();
      const scope = Object.values(categories).join(" / ");
      const ok = searching ? /^\d{9}_\d{2}$/.test(code) : !!scope;
      $("queueTitle").textContent = searching ? "指定目标" : "捡漏范围";
      $("queue").append(node("span", "pick", searching ? code || "未填写" : scope || "尚未选择具体类别"));
      $("start").disabled = !ready || !current || !ok || runner.active || r.from > r.to;
      return;
    }
    if (!targets.length) $("queue").append(node("span", "note", "点击教学班加入预设，排在前面的优先。"));
    let ok = targets.length > 0;
    targets.forEach((t, i) => {
      const matched = rows.filter(r => r.code === t.code);
      const same = matched.length === 1 && api.same(t, matched[0]);
      const valid = same && matched[0].direct;
      ok &&= valid;
      const reason = !same ? "未匹配" : matched[0].selected ? "已选" :
        !valid ? "不可直选" : globalThis.scuSchedule.reason(current.doc, matched[0], r);
      const item = node("div", "row pick" + (reason && reason !== "已选" ? " miss" : ""), "");
      item.append(node("span", "", (i + 1) + ". " + t.name + " · " + t.code + (reason ? " · " + reason : "")));
      if (!runner.active) item.append(queueTools(i, t));
      $("queue").append(item);
    });
    $("start").disabled = !ready || !ok || runner.active || r.from > r.to;
  }
  function renderList() {
    const list = $("list");
    const word = $("find").value.trim().toLowerCase();
    const old = list.scrollTop;
    list.replaceChildren();
    const shown = rows.filter(r => [r.code, r.name, r.teacher, r.time, r.place].join(" ").toLowerCase().includes(word));
    $("total").textContent = word ? shown.length + " / " + rows.length : rows.length + " 个";
    if (!shown.length) list.append(node("p", "note", rows.length ? "未找到，请换个关键词。" : "暂无可读取的教学班。"));
    for (const r of shown) {
      const n = targets.findIndex(t => t.id === r.id);
      const item = node("button", "course", "");
      item.dataset.code = r.code;
      item.setAttribute("aria-pressed", n !== -1 ? "true" : "false");
      item.disabled = !r.direct || r.seats === null;
      item.title = [r.name, r.teacher, r.time, r.place, r.term].join(" · ");
      const info = node("span", "info", "");
      info.append(node("b", "", r.name + (r.teacher ? " · " + r.teacher : "")),
        node("small", "", [r.code, r.place].filter(Boolean).join(" · ")), node("small", "", r.time));
      const status = r.selected ? "已选" : !r.direct ? "不可直选" : r.seats === null ? "未知" : r.seats ? "余 " + r.seats : "已满";
      item.append(node("span", "box", n < 0 ? "" : String(n + 1)), info,
        node("span", "seats" + (item.disabled ? " unavailable" : r.seats ? "" : " full"), status));
      item.onclick = () => {
        if (runner.active || scheduled) return;
        const focused = root.activeElement === item;
        if (n >= 0) remove(n);
        else {
          targets.push(api.identity(r));
          update();
        }
        if (focused) [...list.children].find(b => b.dataset.code === r.code)?.focus({ preventScroll:true });
      };
      list.append(item);
    }
    list.scrollTop = old;
  }
  function explain() {
    if (rules().from > rules().to) showStatus("起始节次不能晚于结束节次。", "warn");
    else if (!current) showStatus("请切换到「自由选课」后重新读取。", "warn");
    else if (kind === "code") {
      const invalid = $("searchCode").value && !/^\d{9}_\d{2}$/.test($("searchCode").value.trim());
      showStatus(invalid ? "编号格式有误，请按 900000001_02 的格式填写。" :
        "请核对课序号，并清除教务页中不相关的筛选条件。", invalid ? "warn" : "");
    }
    else if (kind === "category") showStatus(Object.keys(categories).length ?
      "将自动提交该类别下第一个符合时间、地点和余量要求的班级，不限课程名。" :
      "尚未读取到具体类别。请勿将两个类别都设为「全部」。", Object.keys(categories).length ? "" : "warn");
    else if (!rows.length) showStatus("先在自由选课页取消勾选「有课余量的课程」，查询后点「重新读取」。");
    else if (!targets.length) showStatus("已满的班也能加入预设。启动后会按当前条件查询余量。");
    else if ($("start").disabled) showStatus("部分预设未匹配。请让所有预设班同时出现在当前查询结果中，或移除未匹配项。", "warn");
    else showStatus($("mode").value === "batch" ?
      "一旦有余量，按课程号各取第一个可选班，一次提交后停止。" :
      "有余量时自动提交排在最前的可选班，之后停止。");
  }
  function update() {
    renderQueue();
    renderList();
    explain();
    save();
  }
  function scan() {
    if (!ready || runner.active || scheduled) return;
    let error;
    try {
      current = api.getPage();
      categories = api.categories(current.doc);
      rows = api.read(current.table);
    } catch (e) { current = null; rows = []; categories = {}; error = e.message; }
    showMode(false);
    renderQueue();
    renderList();
    if (error) showStatus(error, "warn");
    else explain();
  }
  function toggle(open) {
    $("panel").hidden = !open;
    $("mini").hidden = open;
    if (open && !runner.active) scan();
  }
  $("fold").onclick = () => toggle(false);
  $("mini").onclick = () => toggle(true);
  $("scan").onclick = scan;
  $("rescan").onclick = scan;
  for (const tab of $("tabs").children) tab.onclick = () => {
    if (runner.active) return;
    kind = tab.id;
    scan();
  };
  $("find").oninput = renderList;
  $("clear").onclick = () => { targets = []; update(); };
  for (const id of ["mode", "period", "limit", "avoid", "from", "to"]) $(id).onchange = update;
  for (const id of ["places", "searchCode"]) $(id).oninput = update;
  $("timed").onchange = () => {
    $("when").hidden = !$("timed").checked;
    if (!$("when").hidden && !$("when").value) {
      const next = new Date(Date.now() + 60000);
      next.setMinutes(next.getMinutes() - next.getTimezoneOffset());
      $("when").value = next.toISOString().slice(0, 19);
    }
    renderQueue();
  };
  // An old page can outlive an extension reload. Check again before every action.
  function manualActive() {
    if (!host.isConnected) return false;
    if (api.demo) return true;
    try { return !!globalThis.chrome?.runtime?.id && !!chrome.runtime.getManifest().version; }
    catch { return false; }
  }
  $("start").onclick = event => {
    if ((!api.demo && !event.isTrusted) || !ready || runner.active || scheduled) return;
    if (!manualActive()) return showStatus("扩展已失效，请刷新选课页后重试。", "warn");
    const at = $("timed").checked ? new Date($("when").value).getTime() : 0;
    if ($("timed").checked && !(at > Date.now())) return showStatus("请填写未来的日期和时间。", "warn");
    if (kind === "category") {
      try {
        const fresh = api.getPage();
        if (fresh.doc !== current.doc || JSON.stringify(api.categories(fresh.doc)) !== JSON.stringify(categories)) {
          return showStatus("类别已变，请点击「读取当前条件」核对后再启动。", "warn");
        }
      } catch (e) { return showStatus(e.message, "warn"); }
    }
    runner.start({ canAct: manualActive, targets: kind === "pick" ? targets : [], at, interval: Number($("period").value),
      minutes: Number($("limit").value), batch: $("mode").value === "batch", fast: kind === "pick",
      category: kind === "category", searchCode: kind === "code" ? $("searchCode").value.trim() : "", rules: rules() });
  };
  $("stop").onclick = () => runner.stop(runner.sent ? "已停止后续操作。提交已发出，请核实结果。" : "已停止。");
  // Only the packaged local demo has a dock and sample scenarios. They prepare a
  // selection, leaving actual course checkboxes and the start action to the user.
  function setupExamples() {
    const reset = document.getElementById("reset");
    const frame = document.getElementById("iframe-xk");
    if (!reset || !frame) return;
    reset.addEventListener("click", () => {
      if (runner.active) runner.stop();
      targets = [];
      kind = "pick";
      for (const id of ["find", "searchCode", "places", "when"]) $(id).value = "";
      for (const day of $("days").children) day.setAttribute("aria-pressed", "false");
      $("mode").value = "one";
      $("period").value = $("limit").value = "15";
      $("from").value = "1";
      $("to").value = "12";
      $("avoid").checked = $("when").hidden = true;
      $("timed").checked = $("advanced").open = false;
      scan();
    });
    for (const example of ["pick", "category"]) {
      document.getElementById("preset-" + example)?.addEventListener("click", () => {
        if (runner.active || !frame.contentDocument?.getElementById("courses")) return;
        reset.click();
        kind = example;
        if (example === "category") {
          const doc = frame.contentDocument;
          doc.getElementById("kclbdm2").value = "美育课程";
          doc.getElementById("hasSeats").checked = true;
          doc.getElementById("queryButton").click();
        }
        toggle(true);
        if (example === "pick") {
          const sample = rows.find(row => row.code === "900000001_01");
          if (sample) {
            targets = [api.identity(sample)];
            update();
          }
        }
        document.getElementById("status").textContent = "示例已载入，请在面板中检查设置并启动。";
        $("start").focus({ preventScroll:true });
        dock.scrollIntoView?.({ block:"nearest" });
      });
    }
  }
  async function init() {
    let error = false;
    if (storage) {
      try {
        const saved = (await storage.get(cacheKey))[cacheKey];
        if (saved && Array.isArray(saved.targets)) {
          targets = saved.targets.filter(t => t && api.courseId.test(t.id) &&
            typeof t.name === "string" && t.code === t.id.split("_").slice(0, 2).join("_")).map(api.identity);
          for (const id of ["mode", "period", "limit"]) {
            if ([...$(id).options].some(o => o.value === saved[id])) $(id).value = saved[id];
          }
          $("searchCode").value = saved.searchCode || "";
          const filters = saved.filters;
          if (filters) {
            for (const id of ["from", "to"]) if (filters[id] >= 1 && filters[id] <= 12) $(id).value = filters[id];
            $("places").value = filters.places.join("、");
            $("avoid").checked = filters.avoid !== false;
            [...$("days").children].forEach((b, i) => b.setAttribute("aria-pressed", String(filters.days.includes(i + 1))));
          }
        }
      } catch { error = true; }
    }
    ready = true;
    if (api.demo) {
      if (dock) setupExamples();
      document.getElementById("open-helper")?.addEventListener("click", () => {
        toggle(true);
        dock?.scrollIntoView?.({ block:"nearest" });
      });
      document.getElementById("iframe-xk")?.addEventListener("load", scan);
    }
    toggle(api.demo || Boolean(targets.length));
    if (error) showStatus("未能读取本机预设，请重新选择。", "warn");
  }
  const initialized = init();
  if (!api.demo && globalThis.chrome?.runtime?.id) {
    $("planner").hidden = false;
    $("planner").onclick = async () => {
      try {
        const response = await chrome.runtime.sendMessage({type:"scu:planner"});
        if (response?.error) throw Error(response.error);
      } catch {
        showStatus("暂时无法打开预约页面，请从 Edge 扩展菜单进入。", "warn");
      }
    };
    const manualStop = $("stop").onclick;
    globalThis.scuPanel = {
      initialized,
      reserve(job, cancel) {
        if (runner.active || scheduled) throw Error("这个页面已有选课任务。");
        scheduled = true;
        const p = job.plan;
        toggle(true);
        showMode(true);
        $("miniText").textContent = job.preview ? "只读演练" : "预约运行中";
        $("queueTitle").textContent = job.preview ? "只读演练 · 不会提交" : "预约选课 · 最多一门";
        $("queue").replaceChildren(node("span", "pick", p.kind === "codes" ? p.codes.join("、") : p.category));
        const week = p.rules.days.map(n => weekdays[n - 1]).join("、");
        $("filterSummary").textContent = [p.rules.places.join(" / ") || "地点不限",
          week ? "周" + week : "星期不限", p.rules.from + "–" + p.rules.to + " 节",
          p.rules.avoid ? "避开课表冲突" : "不检查冲突"].join(" · ");
        $("filterLine").hidden = false;
        $("stop").onclick = cancel;
        $("fine").textContent = job.preview ? "本次只检查入口和首次查询" : "提交后停止，请在选课结果中核实";
        showStatus("正在进入自由选课…", "active");
      },
      status(message, end, warning) {
        if (!scheduled) return;
        if (end) {
          scheduled = false;
          $("miniText").textContent = miniLabel;
          $("stop").onclick = manualStop;
          $("fine").textContent = finePrint;
          scan();
        }
        showStatus(message, warning ? "warn" : end ? "" : "active");
      }
    };
  }
})();
