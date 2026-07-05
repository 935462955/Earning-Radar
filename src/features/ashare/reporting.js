const { ashareDate } = require("../../core/date");

function ashareReportInfo(now = new Date()) {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1;
  if (month >= 11) return { date: `${year}-09-30`, label: `${year} 三季报` };
  if (month >= 9) return { date: `${year}-06-30`, label: `${year} 半年报` };
  if (month >= 5) return { date: `${year}-03-31`, label: `${year} 一季报` };
  return { date: `${year - 1}-12-31`, label: `${year - 1} 年报` };
}

function asharePeriodLabel(reportDate) {
  const value = String(reportDate || "").slice(0, 10);
  const year = value.slice(0, 4);
  if (value.endsWith("-03-31")) return `${year} 一季报`;
  if (value.endsWith("-06-30")) return `${year} 半年报`;
  if (value.endsWith("-09-30")) return `${year} 三季报`;
  if (value.endsWith("-12-31")) return `${year} 年报`;
  return value || "财报";
}

function nextAshareReportInfo(reportDate) {
  const value = ashareDate(reportDate);
  const year = Number(value.slice(0, 4));
  if (!year) return ashareReportInfo();
  if (value.endsWith("-03-31")) return { date: `${year}-06-30`, label: `${year} 半年报` };
  if (value.endsWith("-06-30")) return { date: `${year}-09-30`, label: `${year} 三季报` };
  if (value.endsWith("-09-30")) return { date: `${year}-12-31`, label: `${year} 年报` };
  return { date: `${year + 1}-03-31`, label: `${year + 1} 一季报` };
}

function previousSequentialAshareReportDate(reportDate) {
  const value = ashareDate(reportDate);
  const year = Number(value.slice(0, 4));
  if (!year) return "";
  if (value.endsWith("-03-31")) return `${year - 1}-12-31`;
  if (value.endsWith("-06-30")) return `${year}-03-31`;
  if (value.endsWith("-09-30")) return `${year}-06-30`;
  if (value.endsWith("-12-31")) return `${year}-09-30`;
  return "";
}

function ashareAppointmentDate(row) {
  return (
    ashareDate(row?.APPOINT_PUBLISH_DATE) ||
    ashareDate(row?.THIRD_CHANGE_DATE) ||
    ashareDate(row?.SECOND_CHANGE_DATE) ||
    ashareDate(row?.FIRST_CHANGE_DATE) ||
    ashareDate(row?.FIRST_APPOINT_DATE) ||
    ashareDate(row?.ACTUAL_PUBLISH_DATE)
  );
}

function ashareForecastNoticeDate(row) {
  return ashareDate(row?.NOTICE_DATE || row?.display_time || row?.date);
}

function timeMinutes(value) {
  const match = String(value || "").match(/(?:T|\s|^)(\d{1,2}):(\d{2})(?::\d{2})?/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
  return hour * 60 + minute;
}

function ashareDisclosureTiming(displayTime) {
  const minutes = timeMinutes(displayTime);
  const time = String(displayTime || "").match(/(\d{1,2}:\d{2})/)?.[1] || "";
  if (minutes == null) {
    return {
      displayTime: displayTime || "",
      time,
      session: "unknown",
      label: "未知",
      baseMode: "event-close",
      note: "公告源未提供具体发布时间"
    };
  }
  if (minutes < 9 * 60 + 30) {
    return { displayTime, time, session: "pre-market", label: "盘前", baseMode: "previous-close" };
  }
  if ((minutes >= 9 * 60 + 30 && minutes <= 11 * 60 + 30) || (minutes >= 13 * 60 && minutes <= 15 * 60)) {
    return { displayTime, time, session: "in-market", label: "盘中", baseMode: "previous-close" };
  }
  if (minutes > 11 * 60 + 30 && minutes < 13 * 60) {
    return { displayTime, time, session: "midday-break", label: "午间", baseMode: "previous-close" };
  }
  return { displayTime, time, session: "post-market", label: "盘后", baseMode: "event-close" };
}

function ashareForecastReportDate(row) {
  return ashareDate(row?.REPORT_DATE || row?.REPORTDATE || row?.reportDate);
}

function ashareForecastGroupKey(row) {
  return `${String(row?.SECURITY_CODE || "").slice(0, 6)}:${ashareForecastNoticeDate(row)}:${ashareForecastReportDate(row)}`;
}

function ashareForecastPriority(row) {
  const financeCode = String(row?.PREDICT_FINANCE_CODE || "");
  const financeName = String(row?.PREDICT_FINANCE || "");
  if (financeCode === "004" || /归属于上市公司股东的净利润/.test(financeName)) return 0;
  if (financeCode === "005" || /扣除非经常性损益/.test(financeName)) return 1;
  if (financeCode === "003" || /每股收益/.test(financeName)) return 2;
  return 3;
}

function groupAshareForecastRows(rows = []) {
  const groups = new Map();
  for (const row of rows) {
    const key = ashareForecastGroupKey(row);
    const existing = groups.get(key);
    if (!existing || ashareForecastPriority(row) < ashareForecastPriority(existing)) {
      groups.set(key, row);
    }
  }
  return [...groups.values()].sort((a, b) => {
    const dateDiff = String(ashareForecastNoticeDate(a)).localeCompare(String(ashareForecastNoticeDate(b)));
    if (dateDiff !== 0) return dateDiff;
    return String(a.SECURITY_CODE || "").localeCompare(String(b.SECURITY_CODE || ""));
  });
}

function ashareForecastDisclosureDate(row) {
  return row?._performanceNotice?.displayDate || ashareForecastNoticeDate(row);
}

function isAshareForecastInDisclosureRange(row, range) {
  const disclosureDate = ashareForecastDisclosureDate(row);
  return Boolean(disclosureDate && disclosureDate >= range.start && disclosureDate <= range.today);
}

module.exports = {
  ashareReportInfo,
  asharePeriodLabel,
  nextAshareReportInfo,
  previousSequentialAshareReportDate,
  ashareAppointmentDate,
  ashareForecastNoticeDate,
  timeMinutes,
  ashareDisclosureTiming,
  ashareForecastReportDate,
  ashareForecastGroupKey,
  ashareForecastPriority,
  groupAshareForecastRows,
  ashareForecastDisclosureDate,
  isAshareForecastInDisclosureRange
};
