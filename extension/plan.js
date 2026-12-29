(() => {
  "use strict";
  const entry = "http://zhjw.scu.edu.cn/student/courseSelect/courseSelect/index#iframe-xk";
  const code = /^\d{9}_\d{2}$/;
  const badText = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]/u;
  const inRange = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;

  function checkedCodes(values) {
    if (!Array.isArray(values) || !inRange(values.length, 1, 12)) throw Error("请填写 1 至 12 个教学班编号。");
    const codes = [...values];
    if (!codes.every(x => typeof x === "string" && code.test(x))) throw Error("教学班编号应为九位数字、下划线和两位班号。");
    if (new Set(codes).size !== codes.length) throw Error("教学班编号重复，请检查。");
    return codes;
  }

  function parseCodes(text) {
    if (typeof text !== "string" || text.length > 4096) throw Error("请粘贴有效的教学班编号或课程名和编号。");
    // Consume complete entries from the start. Never search past a malformed code.
    const item = /^(?:(\d{9}_\d{2})|([^_\r\n,，、;；]{0,160}?)(?:\(\s*(\d{9}_\d{2})\s*\)|（\s*(\d{9}_\d{2})\s*）))(?=$|[\s,，、;；])/u;
    const codes = [];
    let rest = text.trim();
    while (rest) {
      const m = item.exec(rest);
      const name = m?.[2]?.trim();
      if (!m || (name && (badText.test(name) || !/\p{L}/u.test(name) || /\d{6}/.test(name)))) {
        throw Error(`第 ${codes.length + 1} 个教学班格式有误，请按 900000001_01 的格式填写。`);
      }
      codes.push(m[1] || m[3] || m[4]);
      rest = rest.slice(m[0].length).trimStart();
      if (/^[,，、;；]/.test(rest)) {
        rest = rest.slice(1).trimStart();
        if (!rest) throw Error("分隔符后缺少教学班编号。");
      }
    }
    return checkedCodes(codes);
  }

  function checkedCategory(value) {
    const category = typeof value === "string" ? value.trim() : "";
    const key = category.replace(/[^\p{L}\p{N}]/gu, "");
    if (!category || value.length > 60 || badText.test(value) || !/\p{L}.*\p{L}/u.test(key) ||
        /^(全部|所有|不限|不限制|请选择|任意|全选|待定)|^(?:无|课程类别[12一二]?|选择课程类别[12一二]?|all|null|undefined|none|false|true|nan)$/i.test(key)) {
      throw Error("请填写「课程类别2」中的具体名称，例如美育课程。");
    }
    return category;
  }

  function normalize(input) {
    if (!input || !["codes", "category"].includes(input.kind)) throw Error("请选择按教学班编号或课程类别选课。");
    const { kind, at, interval, minutes, rules } = input;
    const codes = kind === "codes" ? checkedCodes(input.codes) : [];
    const category = kind === "category" ? checkedCategory(input.category) : "";
    if (!inRange(at, 1, 8640000000000000)) throw Error("请设置有效的启动日期和时间。");
    if (![1, 5, 10, 15, 30, 60].includes(interval)) throw Error("请选择有效的查询间隔。");
    if (![5, 15, 30, 60].includes(minutes)) throw Error("请选择有效的运行时长。");
    if (!rules || !Array.isArray(rules.days) || !Array.isArray(rules.places) || typeof rules.avoid !== "boolean") {
      throw Error("请检查上课时间、地点和冲突设置。");
    }
    const { from, to, avoid } = rules;
    const days = [...rules.days];
    if (days.length > 7 || !days.every(n => inRange(n, 1, 7)) || new Set(days).size !== days.length) {
      throw Error("请检查可上课的星期。");
    }
    if (!inRange(from, 1, 12) || !inRange(to, from, 12)) throw Error("上课节次应在第 1 至 12 节内，最早节次不能晚于最晚节次。");
    const places = [...rules.places];
    if (!places.every(p => typeof p === "string" && p.trim() && !badText.test(p)) || places.join("、").length > 100) {
      throw Error("请检查上课地点，多个地点合计不超过 100 字。");
    }
    return { kind, codes, category, at, interval, minutes,
      rules: { days, from, to, places: [...new Set(places.map(p => p.trim()))], avoid } };
  }

  function summary(plan) {
    const { kind, codes, category, at, interval, minutes, rules } = normalize(plan);
    const { days, from, to, places, avoid } = rules;
    const target = kind === "codes" ? codes.join("、") : `「${category}」中首个符合条件的教学班`;
    const week = days.length ? "周" + days.map(d => "一二三四五六日"[d - 1]).join("、") : "星期不限";
    const start = new Date(at).toLocaleString("zh-CN", { hour12: false });
    return `${start} 启动，目标为${target}，${week}，第 ${from}–${to} 节内，${places.join("或") || "地点不限"}，` +
      `${avoid ? "避开课表冲突" : "不检查课表冲突"}，每 ${interval} 秒查询一次，最长 ${minutes} 分钟。`;
  }

  globalThis.ScuPlan = { normalize, parseCodes, summary, entry };
})();
