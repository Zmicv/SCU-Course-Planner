(() => {
  "use strict";
  const days = "一二三四五六日";
  // The optional week range is recognized but not used to rule out a clash.
  const slot = /^(?:第?\d{1,2}(?:[-–—~～至]\d{1,2})?周(?:[(（]?[单双]周?[）)]?)?[\/／]?)?(?:星期|周)([一二三四五六日天1-7])[\/／]?第?(\d{1,2})[-–—~～至](\d{1,2})节$/;
  function parse(time) {
    const match = typeof time === "string" && slot.exec(time.replace(/\s/g, ""));
    if (!match) return null;
    const day = Number(match[1]) || days.indexOf(match[1].replace("天", "日")) + 1;
    const from = Number(match[2]), to = Number(match[3]);
    return 1 <= from && from <= to && to <= 12 ? { day, from, to } : null;
  }

  const meetings = row => row?.meetings ?? [row];
  const occupied = value => Boolean(value?.replace(/[\s\u200b\u200c\u200d]/g, ""));

  function reason(doc, row, rules = {}) {
    const { days: allowed = [], from = 1, to = 12, places = [], avoid = false } = rules;
    if (!allowed.length && from === 1 && to === 12 && !places.length && !avoid) return "";
    const parts = meetings(row);
    if (!parts.length) return "上课时间不明确";
    const table = avoid && doc?.querySelector("table#courseTable");
    for (const part of parts) {
      const when = parse(part?.time);
      if (!when) return "上课时间不明确";
      if (allowed.length && !allowed.includes(when.day)) return "上课星期不符合要求";
      if (when.from < from || when.to > to) return "上课节次超出范围";
      if (places.length) {
        const place = part.place?.trim();
        if (!place || /待定|未定|待通知/.test(place)) return "上课地点不明确";
        if (!places.some(p => p.trim() && place.includes(p.trim()))) return "上课地点不符合要求";
      }
      if (!avoid) continue;
      if (!table) return "未找到已有课表";
      for (let n = when.from; n <= when.to; n++) {
        const cell = table.querySelector(`td[id="${when.day}_${n}"]`);
        if (!cell) return "已有课表不完整";
        if (occupied(cell.textContent) || occupied(cell.title)) {
          return `周${days[when.day - 1]}第${n}节与已有课程冲突`;
        }
      }
    }
    return "";
  }

  function clashes(a, b) {
    const known = row => meetings(row).map(m => parse(m?.time)).filter(Boolean);
    const other = known(b);
    return known(a).some(x => other.some(y =>
      x.day === y.day && x.from <= y.to && y.from <= x.to));
  }

  globalThis.scuSchedule = { parse, reason, clashes };
})();
