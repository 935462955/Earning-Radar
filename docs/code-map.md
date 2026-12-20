# Earnings Radar Code Map

This project has been refactored so HTTP routes enter stable feature modules first. `src/legacy/services.js` is now only a small compatibility facade for older imports; backend business logic lives under `src/features/*`, with shared primitives in `src/core`, source adapters in `src/clients`, and route wiring in `src/http`.

## Runtime Entry

- `server.js`: starts the Node HTTP server only.
- `src/config/runtime.js`: owns root paths, cache/public directories, `PORT`, and `SEC_USER_AGENT`.
- `src/config/ai.js`: reads optional local AI provider and analysis-context config files.
- `src/config/serviceSettings.js`: centralizes cache TTLs, ranking scan limits, research limits, and API pacing settings.
- `src/clients/*`: data-source clients for SEC, Nasdaq, Eastmoney, PDF, and public web/FRED/DuckDuckGo access.
- `src/http/routes.js`: owns API route mapping only.
- `src/http/responses.js`: JSON responses, request body parsing, and SSE wire formatting.
- `src/http/static.js`: static file serving and extension content types.
- `src/http/rankingStream.js`: ranking SSE progress stream orchestration.
- `src/core/`: small shared primitives such as JSON file reads, cache reads/writes, HTTP fetch timeouts, and symbol normalization.
- `src/features/*/index.js`: feature entrypoints used by HTTP routes.
- `src/legacy/services.js`: thin compatibility facade that re-exports selected feature services for older imports; it should not contain new business logic.

## Backend Feature Boundaries

| Feature | Current route entrypoint | Current implementation | Target internal module |
| --- | --- | --- | --- |
| US ranking | `src/features/ranking/index.js` | `src/features/ranking/usService.js` plus `src/features/us/*` helpers | `src/features/ranking/us/` |
| A-share ranking | `src/features/ranking/index.js` | `src/features/ranking/ashareService.js` plus `src/features/ashare/*` helpers | `src/features/ranking/cn/` |
| Earnings calendars | `src/features/calendar/index.js` | `src/features/calendar/us.js` and `src/features/calendar/ashare.js` | `src/features/calendar/` |
| Index dashboard | `src/features/indices/index.js` | `src/features/indices/service.js` | `src/features/indices/` |
| Company profiles | `src/features/companyProfiles/index.js` | `src/features/companyProfiles/service.js` | `src/features/companyProfiles/` |
| Financial statements | `src/features/financials/index.js` | `src/features/financials/service.js` | `src/features/financials/` |
| Financial AI analysis | `src/features/financials/index.js` | `src/features/financials/analysisService.js` plus `src/features/analysis/*` helpers | `src/features/analysis/` |
| Research radar | `src/features/research/index.js` | `src/features/research/service.js` plus `src/features/research/sources.js` | `src/features/research/` |
| Translation | `src/features/translation/index.js` | `src/features/translation/service.js` | `src/features/translation/` |
| Status | `src/features/status/index.js` | `src/config/runtime.js` + `src/features/universe/index.js` | `src/features/status/` |
| Universe config | `src/features/universe/index.js` | `config/universe.json` via `src/core/jsonFile.js` | `src/features/universe/` |

Shared ticker lookup:

- `src/features/ranking/constants.js`: ranking diagnostics and signal-pattern cache version constants.
- `src/features/ranking/usService.js`: US ranking orchestration, cache handling, ranking selection, next-earnings attachment, price reaction enrichment, and diagnostics packaging.
- `src/features/ranking/usFocused.js`: US manual focus-company fast path, including ticker resolution, companyfacts/release fallback, focused diagnostics, next-earnings attachment, and reaction enrichment.
- `src/features/ranking/usCandidates.js`: US candidate filing resolution, companyfacts candidate construction, earnings-release fallback construction, text-signal enrichment, and per-candidate analysis cache handling.
- `src/features/ranking/usFallbacks.js`: US SEC companyfacts and 8-K/6-K earnings-release fallback scan orchestration with progress/diagnostic reporting.
- `src/features/ranking/usUniverse.js`: US ranking universe assembly from static/Nasdaq/manual sources, SEC ticker matching, and SEC frames candidate scoring.
- `src/features/ranking/ashareService.js`: A-share ranking orchestration, including recent actual-report/forecast source assembly, shared scoring selection, announcement/PDF enrichment, and diagnostics packaging.
- `src/features/ranking/candidates.js`: ranking candidate disclosure-time sorting, bright-row filtering, and analysis cache key generation.
- `src/features/ranking/diagnostics.js`: ranking diagnostics object creation, candidate summaries, count aggregation, and diagnostic delta merging.
- `src/features/ranking/options.js`: ranking query-string option parsing, custom keyword parsing, focus-company parsing, and cache fingerprinting.
- `src/features/ranking/ranges.js`: ranking quarter/reporting-frame helpers and recent disclosure lookback windows.
- `src/features/ranking/releaseCandidates.js`: earnings-release fallback cache keys and cached candidate hydration.
- `src/features/ranking/reactionWindow.js`: shared post-disclosure price-reaction window calculation for US and A-share ranking rows.
- `src/features/ranking/reactionPreview.js`: shared pre-announcement preview scoring rules using price run-up, financial quality, cash flow, and signal strength.
- `src/features/ranking/reactions.js`: cross-market price-history fetching and attachment of reaction/preview payloads to ranking rows.
- `src/features/ranking/rows.js`: cross-market ranking row ordering helpers shared by US and A-share final ranked lists.
- `src/features/ranking/selection.js`: cross-market ranking limit/forced selection helpers for candidate enrichment and final display rows.
- `src/features/ranking/scoring.js`: shared ranking growth, margin, number display, scoring, custom finding, and metric payload helpers.
- `src/features/ranking/signals.js`: ranking signal regex catalog, custom keyword matching, evidence context extraction, and signal de-duplication.
- `src/features/ranking/textScan.js`: SEC text document selection, text fetch/strip, ranking signal scan, and scan diagnostics.
- `src/features/universe/tickerMap.js`: SEC ticker/name map loading, Chinese alias handling, and focus-company query matching.
- `src/features/ashare/appointments.js`: A-share next-report appointment lookup, per-ranking-row appointment grouping, and forecast base-period inference.
- `src/features/ashare/filters.js`: shared A-share row filters for valid exchange rows and ST-name exclusion.
- `src/features/ashare/format.js`: A-share money display helpers backed by shared numeric formatting.
- `src/features/ashare/market.js`: A-share secucode conversion, Eastmoney stock/report/notice URLs, market-cap display, and quote loading.
- `src/features/ashare/forecastData.js`: Eastmoney A-share performance forecast row fetching, forecast grouping hydration, and performance-notice mapping.
- `src/features/ashare/forecastMetrics.js`: A-share forecast net-income/growth extraction, range display formatting, and forecast text assembly.
- `src/features/ashare/prices.js`: A-share historical daily price loading from Eastmoney with Sina fallback.
- `src/features/ashare/quarterMetrics.js`: A-share cash-flow lookup metrics and cumulative-net-income single-quarter/QoQ derivation for ranking rows.
- `src/features/ashare/rankingCandidates.js`: A-share ranking candidate symbol extraction, manual focus matching, actual-report de-duplication, and actual/forecast candidate merging.
- `src/features/ashare/rankingRows.js`: compatibility facade for A-share ranking row helpers.
- `src/features/ashare/rankingScoring.js`: A-share actual-report/forecast scoring and custom finding extraction.
- `src/features/ashare/actualRankingRows.js`: A-share actual-report ranking row signal construction and metric payload shaping.
- `src/features/ashare/forecastRankingRows.js`: A-share performance-forecast ranking row construction, text-signal scan, and forecast payload shaping.
- `src/features/ashare/reporting.js`: A-share report-period labels, sequential report-date transitions, appointment/forecast disclosure dates, forecast grouping, and trading-session timing.
- `src/features/ashare/reportNotices.js`: A-share formal report announcement input/key normalization, title scoring, notice text extraction, and Eastmoney announcement lookup.
- `src/features/ashare/textSignals.js`: A-share PDF text signal scanning and merge-back scoring for ranking rows.
- `src/features/us/dates.js`: US filing/release date parsing helpers for English long dates and prior-year comparisons.
- `src/features/us/earningsRelease.js`: 8-K/6-K earnings-release exhibit discovery and release metric extraction.
- `src/features/us/filings.js`: SEC filing form groups, recent filing normalization, accession lookup, filing-date range checks, latest-by-form lookup, and ranking/release filing selection.
- `src/features/us/frameMetrics.js`: SEC XBRL frame fetching, frame metric maps, CIK metric assembly, accession extraction, and latest fact selection for US ranking.
- `src/features/us/market.js`: US stock quote links and SEC filing URL builders.
- `src/features/us/metrics.js`: SEC/XBRL concept mapping for US ranking metrics.
- `src/features/us/releaseTables.js`: earnings-release HTML table row extraction and numeric cell parsing.
- `src/features/calendar/shared.js`: cross-market calendar month bounds, by-date event grouping, event counting, next-earnings empty-state payloads, and reusable event sorting helpers.
- `src/features/calendar/us.js`: Nasdaq earnings calendar daily fetch/cache, monthly calendar payloads, ranking calendar universe discovery, and next-earnings lookahead.
- `src/features/calendar/ashare.js`: Eastmoney A-share earnings calendar service, default month discovery, appointments, performance forecasts, quote enrichment, and event shaping.
- `src/features/financials/metrics.js`: shared financial metric catalog, fiscal period labels, and free-cash-flow calculation.
- `src/features/financials/points.js`: shared financial point sorting, period labels, analysis value/change snapshots, and ranking raw-metric assembly from normalized points.
- `src/features/financials/ashareData.js`: Eastmoney A-share financial statement rows, HSF10 balance-sheet detail fetch, report-date market-cap alignment, latest market cap, and shareholder trend data.
- `src/features/financials/asharePoints.js`: A-share report-date parsing, Eastmoney percentage parsing, financial row merging, point normalization, and single-quarter derivation.
- `src/features/financials/service.js`: CN/US financial data orchestration, cache read/write, A-share statement assembly, US SEC companyfacts assembly, market-cap attachment, and public `getFinancials` dispatch.
- `src/features/financials/analysisService.js`: financial AI analysis orchestration, exact/latest cache handling, evidence/context assembly, provider invocation, and response packaging.
- `src/features/financials/analysisProgress.js`: per-request financial AI progress tracking, step timing, in-memory status snapshots, and active-run counting for progress polling.
- `src/features/financials/usFactBase.js`: US SEC companyfacts concept mapping, fiscal-period inference, and annual/quarterly fact selection.
- `src/features/financials/usFactDerivations.js`: US derived liabilities, YTD-to-quarterly flow derivation, merge helpers, and fiscal Q4 derivation.
- `src/features/financials/usFactSelection.js`: compatibility export facade for base US fact selection and derivation helpers.
- `src/features/financials/usFacts.js`: US shares outstanding extraction, market-cap attachment, latest-market-cap payloads, normalized annual/quarterly financial points, and compatibility re-exports for fact selection helpers.
- `src/features/us/prices.js`: Nasdaq historical-price parsing and fetch for US financial market-cap alignment and announcement reaction windows.
- `src/features/analysis/cache.js`: financial AI analysis cache symbol normalization, exact/latest cache naming, and offline cache lookup/migration.
- `src/features/analysis/context.js`: financial AI analysis context shaping, evidence/external context compaction, stable input hashing, and response schema definition.
- `src/features/analysis/evidence.js`: compatibility facade and final financial AI evidence-package coverage assembly.
- `src/features/analysis/evidenceExcerpts.js`: business/risk regex catalogs and evidence excerpt extraction shared by US SEC and A-share documents.
- `src/features/analysis/secEvidence.js`: US SEC filing evidence collection, primary-document text extraction, and filing coverage packaging.
- `src/features/analysis/ashareEvidence.js`: A-share announcement-list discovery, PDF evidence extraction, and announcement coverage packaging.
- `src/features/analysis/externalContext.js`: local/default macro and industry context, company profile context, A-share structured supplement orchestration, and external-context packaging.
- `src/features/analysis/externalAshare.js`: A-share 东方财富 F10, board market trend, business-segment, peer growth/valuation/quality, and structured industry-context helpers.
- `src/features/analysis/externalWeb.js`: FRED macro indicators, public web macro/industry search supplements, targeted gap-supplement search/fetch timing diagnostics, and supplement-needed helpers.
- `src/features/analysis/industryAdapters.js`: 33-family industry classifier, business-model formulas, industry-specific research questions, ceiling methods, bottleneck definitions, and effective-supply cycle guidance.
- `src/features/analysis/codexCli.js`: Codex CLI command discovery, setup hints, stdin/stdout process execution, and active child-process cleanup.
- `src/features/analysis/modelParsing.js`: OpenAI response text extraction and robust JSON parsing for model outputs.
- `src/features/analysis/providers.js`: shared OpenAI/Codex provider configuration plus financial/research analysis prompts and provider dispatch.
- `src/features/research/service.js`: research analysis orchestration, cache lookup/write, manual/source/discovered-source assembly, provider invocation, and response packaging.
- `src/features/research/sourceExtraction.js`: research URL parsing, HTML/PDF text extraction, source authority/impact scoring, and source payload normalization helpers.
- `src/features/research/discovery.js`: research search-query generation, public web search, deduplication, and discovered-source scoring.
- `src/features/research/sources.js`: research response schema, direction framework, analysis-context shaping, and compatibility exports for extraction/discovery helpers.

## Backend Core Utilities

- `src/core/jsonFile.js`: generic JSON file reader.
- `src/core/cache.js`: cache directory creation, JSON cache read/write, and stable SHA-1 cache keys.
- `src/core/collections.js`: small collection helpers such as stable unique non-empty lists.
- `src/core/date.js`: date parsing, date ranges, latest-date selection, day offsets, and A-share date normalization.
- `src/core/format.js`: shared compact numeric display formatting.
- `src/core/httpClient.js`: `fetch` wrapper with timeout and a small async delay helper.
- `src/core/async.js`: small async control-flow helpers, currently bounded parallel `mapLimit`.
- `src/core/htmlText.js`: HTML entity decoding, HTML-fragment text extraction, and full HTML stripping for SEC/web evidence scans.
- `src/core/number.js`: numeric coercion/clamping helpers shared by route option parsing, financial metrics, and clients.
- `src/core/progress.js`: shared progress callback emitter used by long-running feature services.
- `src/core/text.js`: shared text normalization used by signal scanning and PDF extraction.
- `src/core/symbols.js`: ticker normalization and SEC CIK formatting helpers.

## Backend Data Clients

- `src/clients/sec.js`: SEC request pacing plus cached JSON/text retrieval.
- `src/clients/nasdaq.js`: Nasdaq calendar/profile JSON fetch and cache wrapper.
- `src/clients/eastmoney.js`: Eastmoney headers, API URL builders, cached JSON retrieval, and paged report loading.
- `src/clients/pdf.js`: cached PDF text extraction with page limits.
- `src/clients/web.js`: public text fetch cache, FRED CSV parsing, DuckDuckGo Lite parsing, and search-result flattening.

## API Routes

All API route wiring is centralized in `src/http/routes.js`. Shared response helpers, static serving, and SSE stream handling live next to it under `src/http/`.

- `/api/rankings`, `/api/rankings/stream`
- `/api/ashare-rankings`, `/api/ashare-rankings/stream`
- `/api/calendar`, `/api/ashare-calendar`
- `/api/index-dashboard`, `/api/index-dashboard/history?key=csi500`
- `/api/company-profiles`, `/api/ashare-company-profiles`
- `/api/financials`, `/api/financials/minesweeper`, `/api/financials/analyze`, `/api/financials/analyze/progress`, `/api/financials/analyze/active`
- `/api/research/analyze`
- `/api/translate`
- `/api/status`

## Frontend Map

- `public/app.js`: thin browser bootstrap that dispatches by `body[data-page]`.
- `public/js/core/state.js`: shared browser state used across pages.
- `public/js/core/dom.js`: DOM lookup, HTML escaping, and status-line helpers.
- `public/js/core/api.js`: browser JSON fetch helper with empty/malformed-response handling.
- `public/js/core/format.js`: shared date and percentage formatting helpers.
- `public/js/core/market.js`: market detection and API/page URL helpers.
- `public/js/core/render.js`: small shared HTML render helpers for AI sections and list blocks.
- `public/js/core/stockLinks.js`: stock quote link rendering shared by ranking and calendar views.
- `public/js/pages/ranking/cache.js`: ranking localStorage cache.
- `public/js/pages/ranking/cells.js`: ranking table metric, next-earnings, preview, and reaction cells.
- `public/js/pages/ranking/diagnostics.js`: ranking diagnostics coverage summary, issue badge, and diagnostic detail-group rendering.
- `public/js/pages/ranking/filters.js`: ranking company/focus text normalization and row filtering.
- `public/js/pages/ranking/options.js`: ranking control form persistence and query string generation.
- `public/js/pages/ranking/progress.js`: ranking progress panel and EventSource progress labels.
- `public/js/pages/ranking/sort.js`: ranking table sortable-value extraction, sort-state mutation, header indicators, and table scroll positioning.
- `public/js/pages/ranking/table.js`: ranking table empty states, row rendering, links, and per-row cell composition.
- `public/js/pages/ranking/page.js`: ranking page event binding, focus auto-search, SSE refresh flow, local cache use, and summary/diagnostic orchestration.
- `public/js/pages/calendar/helpers.js`: calendar/date, market-cap, profile text, and expansion helpers.
- `public/js/pages/calendar/page.js`: calendar page event binding, month grid, day panel, company-profile hydration, translation, and calendar API calls.
- `public/js/pages/indices/page.js`: index selection, quarterly/annual history rendering, snapshot tables, and dual-axis chart orchestration.
- `public/js/pages/financials/helpers.js`: financial page params, metric formatting, point selection, and ECharts option helpers.
- `public/js/pages/financials/summary.js`: financial summary cards, period table, and source/accuracy-method panel rendering.
- `public/js/pages/financials/charts.js`: financial ECharts lifecycle, chart definitions, and chart rendering.
- `public/js/pages/financials/aiPanel.js`: financial AI analysis panel rendering, live step/timing timeline, standalone Minesweeper panel rendering, evidence coverage rendering, and rerun binding.
- `public/js/pages/financials/page.js`: financial page event binding, page state orchestration, financials/AI API calls, and analysis-progress polling/error preservation.
- `public/js/pages/research/page.js`: research page event binding, source/result rendering, and research-analysis API calls.
- `public/styles.css`: current shared and page-specific styles.
- `public/*.html`: static page shells.
- `public/vendor/echarts.min.js`: local chart library used by `financials.html` and `indices.html`.

Target frontend split:

- `public/js/main.js`: page bootstrap.
- `public/js/core/`: API client, DOM helpers, formatting, market routing, stock links, shared state helpers. The first core modules already live here.
- `public/js/pages/ranking/`: ranking table, diagnostics, progress stream, controls. Page orchestration now lives in `page.js`; smaller cache/cell/option/progress helpers stay beside it.
- `public/js/pages/calendar/`: calendar grid, day panel, profile translation. Page orchestration now lives in `page.js`; shared calculations live in `helpers.js`.
- `public/js/pages/financials/`: cards, charts, table, AI panel. Page orchestration now lives in `page.js`; calculations and chart-option helpers live in `helpers.js`.
- `public/js/pages/research/`: research input, source cards, AI result rendering. Page orchestration now lives in `page.js`.

## Developer Tooling

- `pnpm start`: run Node directly on port 4173.
- `pnpm dev`: run Vite plus the custom backend watcher; backend restarts are deferred while financial AI analysis is running.
- `pnpm dev:server`: run only the custom-watched API/static server.
- `pnpm dev:web`: run only Vite and proxy `/api` to the Node server.
- `pnpm build`: build the static frontend with Vite.

When adding or changing backend behavior, prefer the feature service under `src/features/*` as the primary home, keep `features/*/index.js` as the HTTP-facing public interface, and leave `src/legacy/services.js` as a compatibility re-export only.
