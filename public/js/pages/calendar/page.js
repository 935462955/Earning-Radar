import { fetchJson } from "../../core/api.js";
import { $, escapeHtml, setStatus } from "../../core/dom.js";
import { formatDateTime } from "../../core/format.js";
import {
  calendarEndpoint,
  companyProfilesEndpoint,
  currentMarket,
  financialsUrl,
  isAshareMarket,
  isHkMarket
} from "../../core/market.js";
import { state } from "../../core/state.js";
import { stockLinksHtml } from "../../core/stockLinks.js";
import {
  businessExpansionKey,
  collapsedBusinessText,
  currentMonth,
  formatMarketCap,
  hasChineseText,
  isMegaCap,
  profileForEvent,
  shiftMonth,
  timeLabel,
  translationKey
} from "./helpers.js";

async function translateBusinessDescription(date, item) {
  const profile = profileForEvent(item);
  const sourceText = profile.businessDescription || "";
  if (!sourceText) return;
  const key = translationKey(item.symbol, sourceText);
  if (state.translationRequests.has(key)) return;
  state.translationRequests.add(key);
  state.businessTranslations[key] = { status: "loading", text: "" };
  renderDayPanel(date);
  try {
    const payload = await fetchJson(`/api/translate?text=${encodeURIComponent(sourceText)}`);
    state.businessTranslations[key] = {
      status: payload.status === "ok" || payload.status === "already-chinese" ? "ok" : "unchanged",
      text: payload.translatedText || sourceText
    };
  } catch (error) {
    state.translationRequests.delete(key);
    state.businessTranslations[key] = {
      status: "error",
      text: `翻译失败：${error.message}`
    };
  }
  if (state.selectedDate === date) renderDayPanel(date);
}

async function ensureCompanyProfiles(date, events) {
  const missing = [
    ...new Set(
      events
        .map((event) => event.symbol)
        .filter((symbol) => symbol && !state.companyProfiles[symbol])
    )
  ];
  if (!missing.length) return;
  const requestKey = `${date}:${missing.join(",")}`;
  if (state.profileRequests.has(requestKey)) return;
  state.profileRequests.add(requestKey);
  try {
    const payload = await fetchJson(
      `${companyProfilesEndpoint()}?symbols=${encodeURIComponent(missing.join(","))}`
    );
    Object.assign(state.companyProfiles, payload.profiles || {});
    if (state.selectedDate === date) renderDayPanel(date);
  } catch {
    for (const symbol of missing) {
      state.companyProfiles[symbol] = {
        symbol,
        businessDescription: "",
        status: "error"
      };
    }
    if (state.selectedDate === date) renderDayPanel(date);
  }
}

function renderDayPanel(date) {
  state.selectedDate = date;
  $("#day-title").textContent = date || "选择日期";
  const events = date ? state.calendar?.byDate?.[date] || [] : [];
  const panel = $("#day-events");
  if (!date) {
    panel.innerHTML = '<div class="empty-cell">点击日历中的日期查看公司。</div>';
    return;
  }
  if (!events.length) {
    panel.innerHTML = '<div class="empty-cell">当天暂无财报事件。</div>';
    return;
  }
  panel.innerHTML = events
    .map(
      (item) => {
        const profile = profileForEvent(item);
        const sourceDescription =
          profile.businessDescription ||
          (profile.status ? "主营业务：暂无公开简介" : "主营业务：加载中...");
        const translation = profile.businessDescription
          ? state.businessTranslations[translationKey(item.symbol, profile.businessDescription)]
          : null;
        const fullDescription = translation?.text || sourceDescription;
        const expansionKey = businessExpansionKey(item.symbol, fullDescription);
        const isExpanded = state.expandedBusinessDescriptions.has(expansionKey);
        const description = collapsedBusinessText(fullDescription, isExpanded);
        const canExpand = String(fullDescription || "").replace(/\s+/g, " ").trim().length > 170;
        const canTranslate =
          Boolean(profile.businessDescription) &&
          !hasChineseText(profile.businessDescription) &&
          (!translation || translation.status === "error");
        const translateLabel =
          {
            loading: "翻译中",
            error: "重试翻译",
            unchanged: "无中文结果",
            ok: "已翻译"
          }[translation?.status] || "翻译";
        const industry = [profile.sector, profile.industry || item.industry].filter(Boolean).join(" / ");
        const megaCap = isMegaCap(item);
        return `<article class="event-row ${megaCap ? "is-mega-cap" : ""}">
        <div>
          <a href="${escapeHtml(item.stockUrl)}" target="_blank" rel="noreferrer">${escapeHtml(
        item.symbol
      )}</a>
          <strong>${escapeHtml(item.name)}</strong>
          ${
            profile.chineseName
              ? `<span class="company-cn-name">${escapeHtml(profile.chineseName)}</span>`
              : ""
          }
        </div>
        <div class="event-meta">
          ${item.eventTypeLabel ? `<span class="event-type-badge">${escapeHtml(item.eventTypeLabel)}</span>` : ""}
          <span>${timeLabel(item.time)}</span>
          ${megaCap ? "<span class=\"mega-cap-badge\">千亿市值</span>" : ""}
          <span>市值 ${escapeHtml(formatMarketCap(item.marketCap, item.marketCapCurrency || "$"))}</span>
          <span>${escapeHtml(item.fiscalQuarterEnding || "")}</span>
          <span>${escapeHtml(item.metricLabel || `EPS ${item.epsForecast || "--"}`)}</span>
          ${industry ? `<span>${escapeHtml(industry)}</span>` : ""}
        </div>
        ${
          item.eventSummary
            ? `<p class="event-highlight">${escapeHtml(item.eventSummary)}</p>`
            : ""
        }
        ${
          item.eventReason
            ? `<p class="event-reason">${escapeHtml(item.eventReason)}</p>`
            : ""
        }
        <div class="event-business-block">
          <p class="event-business">${escapeHtml(description)}</p>
          <div class="event-business-actions">
            ${
              canExpand
                ? `<button class="text-action-button" type="button" data-expand-symbol="${escapeHtml(
                    item.symbol
                  )}" data-expand-key="${escapeHtml(expansionKey)}">${
                    isExpanded ? "收起" : "展开"
                  }</button>`
                : ""
            }
          ${
            profile.businessDescription
              ? `<button class="translate-button text-action-button" type="button" data-translate-symbol="${escapeHtml(
                  item.symbol
                )}" ${canTranslate ? "" : "disabled"}>${escapeHtml(translateLabel)}</button>`
              : ""
          }
          </div>
        </div>
        <div class="link-cell">
          ${stockLinksHtml(item)}
          <a href="${escapeHtml(item.nasdaqUrl)}" target="_blank" rel="noreferrer">${escapeHtml(
            item.calendarLabel || "日历页"
          )}</a>
          ${isHkMarket() ? "" : `<a href="${escapeHtml(financialsUrl(item.symbol, currentMarket(), item.name))}" target="_blank" rel="noreferrer">财务分析</a>`}
        </div>
      </article>`;
      }
    )
    .join("");
  panel.querySelectorAll("[data-translate-symbol]").forEach((button) => {
    button.addEventListener("click", () => {
      const item = events.find((event) => event.symbol === button.dataset.translateSymbol);
      if (item) void translateBusinessDescription(date, item);
    });
  });
  panel.querySelectorAll("[data-expand-key]").forEach((button) => {
    button.addEventListener("click", () => {
      const key = button.dataset.expandKey;
      if (!key) return;
      if (state.expandedBusinessDescriptions.has(key)) {
        state.expandedBusinessDescriptions.delete(key);
      } else {
        state.expandedBusinessDescriptions.add(key);
      }
      renderDayPanel(date);
    });
  });
  void ensureCompanyProfiles(date, events);
}

function renderCalendar(payload) {
  state.calendar = payload;
  $("#month-input").value = payload.month || $("#month-input").value || currentMonth();
  $("#calendar-subtitle").textContent = `${payload.month} | ${payload.totalEvents} 个财报事件 | 更新 ${formatDateTime(payload.generatedAt)}`;
  const grid = $("#calendar-grid");
  const [year, monthIndex] = payload.month.split("-").map(Number);
  const first = new Date(Date.UTC(year, monthIndex - 1, 1));
  const firstWeekday = (first.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, monthIndex, 0)).getUTCDate();
  const cells = [];

  for (let index = 0; index < firstWeekday; index += 1) {
    cells.push('<div class="calendar-cell muted-cell"></div>');
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = `${payload.month}-${String(day).padStart(2, "0")}`;
    const events = payload.byDate[date] || [];
    const hasMegaCap = events.some(isMegaCap);
    const previewLimit = isAshareMarket() || isHkMarket() ? 4 : 5;
    const preview = events
      .slice(0, previewLimit)
      .map(
        (item) => {
          const label = isAshareMarket() || isHkMarket() ? item.name || item.symbol : item.symbol;
          return `<span class="${isMegaCap(item) ? "is-mega-cap" : ""}" title="${escapeHtml(
            `${item.name || item.symbol} ${item.symbol || ""}`.trim()
          )}">${escapeHtml(label)}</span>`;
        }
      )
      .join("");
    const more = events.length > previewLimit ? `<em>+${events.length - previewLimit}</em>` : "";
    cells.push(`<button class="calendar-cell ${events.length ? "has-events" : ""} ${
      hasMegaCap ? "has-mega-cap" : ""
    }" data-date="${date}" type="button">
      <strong>${day}</strong>
      <small>${events.length ? `${events.length} 家` : ""}</small>
      <div class="ticker-stack">${preview}${more}</div>
    </button>`);
  }

  grid.innerHTML = cells.join("");
  grid.querySelectorAll("[data-date]").forEach((cell) => {
    cell.addEventListener("click", () => {
      grid.querySelectorAll(".selected").forEach((item) => item.classList.remove("selected"));
      cell.classList.add("selected");
      renderDayPanel(cell.dataset.date);
    });
  });

  const today = new Date().toISOString().slice(0, 10);
  const preferred = payload.byDate[today] ? today : Object.keys(payload.byDate).find((date) => payload.byDate[date]?.length);
  if (preferred) {
    const cell = grid.querySelector(`[data-date="${preferred}"]`);
    cell?.classList.add("selected");
    renderDayPanel(preferred);
  } else {
    renderDayPanel(null);
  }
}

async function loadCalendar(force = false) {
  const month = $("#month-input").value || (isAshareMarket() ? "" : currentMonth());
  const button = $("#refresh-calendar");
  button.disabled = true;
  button.classList.add("loading");
  setStatus(
    "#calendar-status",
    force
      ? isAshareMarket()
        ? "正在刷新东方财富 A股财报日历..."
        : isHkMarket()
          ? "正在刷新港股预计财报发布日期..."
        : "正在刷新 Nasdaq 财报日历..."
      : "正在读取日历..."
  );
  try {
    const params = new URLSearchParams();
    if (month) params.set("month", month);
    if (force) params.set("force", "1");
    const payload = await fetchJson(`${calendarEndpoint()}?${params.toString()}`);
    renderCalendar(payload);
    setStatus(
      "#calendar-status",
      `完成：${payload.totalEvents} 个事件，用时 ${(payload.elapsedMs / 1000).toFixed(1)} 秒。`,
      "ok"
    );
  } catch (error) {
    setStatus("#calendar-status", `刷新失败：${error.message}`, "error");
  } finally {
    button.disabled = false;
    button.classList.remove("loading");
  }
}

export function initCalendar() {
  const monthInput = $("#month-input");
  monthInput.value = isAshareMarket() ? "" : currentMonth();
  $("#refresh-calendar").addEventListener("click", () => loadCalendar(true));
  $("#prev-month").addEventListener("click", () => {
    monthInput.value = shiftMonth(monthInput.value || currentMonth(), -1);
    loadCalendar(false);
  });
  $("#next-month").addEventListener("click", () => {
    monthInput.value = shiftMonth(monthInput.value || currentMonth(), 1);
    loadCalendar(false);
  });
  monthInput.addEventListener("change", () => loadCalendar(false));
  loadCalendar(false);
}
