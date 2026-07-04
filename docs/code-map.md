# Earnings Radar Code Map

This project is being refactored in small, verifiable steps. The current split keeps the large business implementation in a legacy module while moving entry, routing, and developer tooling into dedicated files.

## Runtime Entry

- `server.js`: starts the Node HTTP server only.
- `src/http/routes.js`: owns HTTP routing, JSON responses, SSE ranking streams, request body parsing, and static file serving.
- `src/legacy/services.js`: temporary service facade containing the existing business logic. Future refactors should move code from here into feature modules.

## Backend Feature Boundaries

| Feature | Current implementation | Target module |
| --- | --- | --- |
| US ranking | `src/legacy/services.js` `getRankings` and related SEC helpers | `src/features/ranking/us/` |
| A-share ranking | `src/legacy/services.js` `getAshareRankings` and Eastmoney helpers | `src/features/ranking/cn/` |
| Earnings calendars | `src/legacy/services.js` `getCalendar`, `getAshareCalendar` | `src/features/calendar/` |
| Company profiles | `src/legacy/services.js` `getCompanyProfiles`, `getAshareCompanyProfiles` | `src/features/companyProfiles/` |
| Financial statements | `src/legacy/services.js` `getFinancials`, `getUsFinancials`, `getAshareFinancials` | `src/features/financials/` |
| Financial AI analysis | `src/legacy/services.js` `getFinancialLlmAnalysis` and evidence/context helpers | `src/features/analysis/` |
| Research radar | `src/legacy/services.js` `getResearchAnalysis` | `src/features/research/` |
| Translation | `src/legacy/services.js` `getChineseTranslation` | `src/features/translation/` |

## API Routes

All API route wiring is centralized in `src/http/routes.js`.

- `/api/rankings`, `/api/rankings/stream`
- `/api/ashare-rankings`, `/api/ashare-rankings/stream`
- `/api/calendar`, `/api/ashare-calendar`
- `/api/company-profiles`, `/api/ashare-company-profiles`
- `/api/financials`, `/api/financials/analyze`
- `/api/research/analyze`
- `/api/translate`
- `/api/status`

## Frontend Map

- `public/app.js`: current browser implementation for ranking, calendar, financials, and research pages.
- `public/styles.css`: current shared and page-specific styles.
- `public/*.html`: static page shells.
- `public/vendor/echarts.min.js`: local chart library used by `financials.html`.

Target frontend split:

- `public/js/main.js`: page bootstrap.
- `public/js/core/`: API client, DOM helpers, formatting, shared state helpers.
- `public/js/pages/ranking/`: ranking table, diagnostics, progress stream, controls.
- `public/js/pages/calendar/`: calendar grid, day panel, profile translation.
- `public/js/pages/financials/`: cards, charts, table, AI panel.
- `public/js/pages/research/`: research input, source cards, AI result rendering.

## Developer Tooling

- `pnpm start`: run Node directly on port 4173.
- `pnpm dev`: run Node with `--watch` plus Vite dev server.
- `pnpm dev:server`: run only the watched API/static server.
- `pnpm dev:web`: run only Vite and proxy `/api` to the Node server.
- `pnpm build`: build the static frontend with Vite.

During the transition, prefer moving one feature at a time out of `src/legacy/services.js`, then verifying the matching API route before moving the next feature.
