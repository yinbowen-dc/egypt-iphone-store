# CAIRO APPLE HUB pstack upgrade run log

Goal: upgrade `shopify-storefront-demo` (`yinbowen-dc/egypt-iphone-store`) from a single-file prototype into a modular, zero-framework static storefront with unit tests, headless Chrome UI verification, clean `dist/` build, and PR CI checks.

## Verification gates by unit

### Unit 0: Verification harness and baseline capture

- Harness added: `package.json`, `scripts/dev-server.mjs`, `scripts/verify-ui.mjs`, `test/dev-server.test.mjs`.
- Root cause resolved during setup: macOS Chrome 159 full app binary stalled on CDP `Page.navigate` under `--headless=new` in the local sandbox. `scripts/verify-ui.mjs` now adds per-operation CDP timeouts (10s), a 60s overall watchdog, Chrome stderr capture, `SIGTERM` to `SIGKILL` cleanup, `server.closeAllConnections()`, and prefers `chrome-headless-shell` on macOS while keeping `google-chrome` / `$CHROME_BIN` on Linux CI.
- Baseline `npm test`: **2/2 passed** (`test/dev-server.test.mjs`).
- Baseline `npm run verify:ui` against unmodified `index.html`: **7/20 passed, 13 failed** (exit code 1).
  - `FAIL no-operator-anno-leak`: `anno=3, annoBtn=1, showAnnoClass=true`
  - `FAIL query-lang-dir-zh`: `dir=rtl, lang=ar, activeBtn=false`
  - `FAIL query-lang-dir-en`: `dir=rtl, lang=ar, activeBtn=false`
  - `FAIL trilingual-localization-ar`: `zhInModal=true, arInModal=true, rawPaid=true`
  - `FAIL trilingual-localization-zh`: `zhInModal=true, arInModal=true, rawPaid=true`
  - `FAIL trilingual-localization-en`: `zhInModal=true, arInModal=true, rawPaid=true`
  - `FAIL dom-xss-protection`: `xssFired=true, injectedImgs=1, literalPayload=false`
  - `FAIL whatsapp-real-link-no-alert`: `tag=BUTTON, href=none, dialogs=1`
  - `FAIL phone-validation-and-reservation-handoff`: `blockedInvalid=false, hasWaHandoff=false, hasRefId=false`
  - `FAIL empty-filter-state-and-reset`: `emptyState=false, resetBtn=false, emptyCards=0, afterReset=0`
  - `FAIL sku-deep-link-and-series-integrity`: `opened=false, hasSku=false, has3uTools=false, series13PM=false`
  - `FAIL a11y-dialog-radios-and-escape-close`: `dialog=false, radiogroup=false, radios=0, escClosed=false`
  - `FAIL zero-runtime-and-network-errors`: `consoleErrors=0, pageErrors=0, failedRequests=1` (from XSS `<img src=x>` fetch)
  - Passing baseline checks (7): `query-lang-dir-ar`, and all 6 `no-overflow-{desktop,mobile}-{ar,zh,en}` checks.

### Unit 1: Subtract demo dead weight and fix DOM XSS

- Removed `.anno`, `.anno-btn`, `body.show-anno`, and the `window.alert()` stub from `index.html`.
- Added `escapeHtml` in `src/domain.js` with unit coverage in `test/domain.test.mjs`, and replaced raw `innerHTML` user interpolation in `submitReserve` and `openReserve` with DOM `textContent` construction.
- `npm test`: **3/3 passed**.
- `npm run verify:ui`: **10/20 passed, 10 failed** (up from 7/20).
  - Newly passing: `no-operator-anno-leak` (`anno=0, annoBtn=0, showAnnoClass=false`), `dom-xss-protection` (`xssFired=false, injectedImgs=0, literalPayload=true`), `zero-runtime-and-network-errors` (`consoleErrors=0, pageErrors=0, failedRequests=0`).
  - `whatsapp-real-link-no-alert` now records `dialogs=0` (alert removed; real `https://wa.me/` link scheduled for Unit 4).

### Unit 2: Extract data schema, store config, and pure domain logic

- Extracted `data/inventory.json`, `config/store.json`, `src/i18n.js`, `src/domain.js`, `src/styles.css`, and `src/app.js`; updated `index.html` to load modular CSS and ES module entry point.
- Fixed `IP13PM-256-12` series to `iPhone 13 Pro Max`, added `storageGb`, `batteryCycles`, `imeiLast4`, localized `cosmeticNotes`, `status`, `inspection`, and `images[]`; wired `ntra` and `original` flags dynamically into card rendering.
- Kept `isPlaceholder: true` in `config/store.json` with configurable WhatsApp, InstaPay, Vodafone Cash, pickup address, and deposit fields.
- Added unit tests in `test/domain.test.mjs` and `test/data.test.mjs` covering schema validation, filtering/sorting/search, Egyptian mobile normalization, deterministic reservation IDs, WhatsApp URL assembly, and i18n key parity across `ar`, `zh`, and `en`.
- `npm test`: **14/14 passed** (`0` failures).
- `npm run verify:ui`: **11/20 passed, 9 failed** (`trilingual-localization-ar` now green, `rawPaid=false`, `series13PM=true`).

### Unit 3: Complete trilingual i18n, RTL parity, and accessibility

- Localized `<title>`, top bar, hero, filter dropdown options, card badges, and full reservation modal (title, labels, placeholders, delivery options, payment options, submit button, device summary, confirmation) across `ar` (RTL), `zh` (LTR), and `en` (LTR).
- Persisted language selection in `localStorage` and wired `?lang=ar|zh|en` URL query parameter support.
- Replaced clickable `.pay-card` `<div>` elements with `<button type="button" role="radio" aria-checked="...">` controls inside `role="radiogroup"`.
- Added `role="dialog"`, `aria-modal="true"`, Escape-key closing, backdrop click closing, and focus restoration to the trigger control.
- `npm test`: **14/14 passed**.
- `npm run verify:ui`: **16/20 passed, 4 failed** (up from 11/20).
  - Newly passing: `query-lang-dir-zh`, `query-lang-dir-en`, `trilingual-localization-zh`, `trilingual-localization-en`, `a11y-dialog-radios-and-escape-close`.
  - Remaining 4 failures are the Unit 4 features (`whatsapp-real-link-no-alert`, `phone-validation-and-reservation-handoff`, `empty-filter-state-and-reset`, `sku-deep-link-and-series-integrity`).

### Unit 4: Real conversion flow and per-SKU inspection detail view

- Wired card and detail WhatsApp actions to real `https://wa.me/<digits>?text=...` links localized across `ar`, `zh`, and `en`, with one-click copy-message fallbacks.
- Upgraded reservation modal with inline Egyptian mobile validation (`010/011/012/015` with optional `+20`/`20`/spaces/dashes), deterministic `CAH-*` reservation reference IDs, payment instructions from `config/store.json`, placeholder notice when `isPlaceholder: true`, and one-click WhatsApp confirmation handoff.
- Added deep-linkable SKU detail dialog (`?sku=<id>`) showing 3uTools score, battery health, charge cycles, IMEI last 4, NTRA and original-part verification, cosmetic notes, photo gallery with SVG device fallback, and copyable unit link.
- Added SKU/model search input, price and battery sorting, stock status badges (`available`/`reserved`/`sold`), and empty-filter state with one-click reset.
- Extended `scripts/verify-ui.mjs` to validate WhatsApp URLs and reservation phone validation/handoff across all 3 locales (`ar`, `zh`, `en`).
- `npm test`: **14/14 passed**.
- `npm run verify:ui`: **20/20 passed, 0 failed** (up from 16/20).

### Unit 5: SEO, WhatsApp share cards, trust footer, and static build

- Added `<meta name="description">`, Open Graph (`og:title`, `og:description`, `og:image`, `og:url`, `og:type`), Twitter card tags, `assets/favicon.svg`, `assets/og-card.png` (1200x630 PNG verified visually), `robots.txt`, and localized trilingual trust footer (warranty policy, Cairo/Giza pickup address & working hours from `config/store.json`, payment methods).
- Added `scripts/build.mjs` (`npm run build`) to validate `data/inventory.json` and `config/store.json`, inject JSON-LD `ItemList` / `Product` schema into `dist/index.html`, and copy only the 10 production files into `dist/` (excluding tests, scripts, docs, workflows, and `package.json`).
- Added `test/build.test.mjs` and ignored `dist/` in `.gitignore`.
- `npm test`: **15/15 passed**.
- `npm run build`: exited 0, produced 10 production files and 5 JSON-LD `Product` entries, emitted placeholder warning for `isPlaceholder: true`.
- `npm run verify:ui -- --dir dist`: **20/20 passed, 0 failed**.

### Unit 6: CI workflow, cleanup, and PR verification

- Updated `.github/workflows/pages.yml` with `verify` (`pull_request`, `push` to `main`, `workflow_dispatch`) and `deploy` (`push` to `main`, `workflow_dispatch`) jobs using Node 24 and current action majors (`checkout@v7`, `setup-node@v7`, `configure-pages@v6`, `upload-pages-artifact@v5`, `deploy-pages@v5`).
- Added explicit `::warning::` annotation in CI when `config/store.json` has `isPlaceholder: true`, and configured `deploy` to publish `dist/` instead of `.`.
- Audited all source, script, and test files for redundant comments (`0` comments found) and updated `README.md`.

## Before vs after summary

| Metric / Check | Baseline (Unit 0) | Final (`dist/`, Unit 6) |
| --- | --- | --- |
| `npm test` | 2/2 passed (server only) | 15/15 passed (server, domain, data, build) |
| `npm run build` | Missing | Exits 0; 10 prod files + 5 JSON-LD `Product` entries |
| `npm run verify:ui` total | 7/20 passed, 13 failed | 20/20 passed, 0 failed (`--dir dist`) |
| Operator `.anno` leak | FAIL (`anno=3, annoBtn=1, showAnnoClass=true`) | PASS (`anno=0, annoBtn=0, showAnnoClass=false`) |
| DOM XSS protection | FAIL (`xssFired=true, injectedImgs=1`) | PASS (`xssFired=false, injectedImgs=0, literalPayload=true`) |
| WhatsApp inquiry links | FAIL (`window.alert` stub, `dialogs=1`) | PASS (`https://wa.me/` across `ar`/`zh`/`en`, `dialogs=0`) |
| Trilingual localization (`ar`/`zh`/`en`) | FAIL (all 3 locales had mixed language + raw `Paid`) | PASS (all 3 locales clean, `?lang=` + `localStorage`) |
| Phone validation & reservation handoff | FAIL (unvalidated, no ref ID or `wa.me` handoff) | PASS (all 3 locales block invalid phone, emit `CAH-*` ref + `wa.me` link) |
| SKU deep link & series integrity | FAIL (`IP13PM-256-12` under `iPhone 13`, no detail view) | PASS (`?sku=IP13PM-256-12` opens 3uTools modal, `iPhone 13 Pro Max` series) |
| Empty filter state & reset | FAIL (blank grid, no reset) | PASS (localized empty state + reset restores 5 cards) |
| Accessibility & keyboard close | FAIL (clickable `div`, no `dialog` role, no Escape close) | PASS (`role="dialog"`, `role="radiogroup"`, Escape closes & restores focus) |
| Runtime & network errors | FAIL (`failedRequests=1` from XSS `<img>`) | PASS (`consoleErrors=0, pageErrors=0, failedRequests=0`) |

## Decision trail

| Timestamp (UTC) | Unit | Decision | Reason | Evidence | Result |
| --- | --- | --- | --- | --- | --- |
| 2026-12-22T10:19:45Z | Unit 0 | Built zero-dependency CDP verifier using Node built-in `WebSocket` and `fetch`, preferring `chrome-headless-shell` on macOS and `google-chrome` on Linux. | Avoids heavy browser-framework installs, fixes macOS Chrome 159 headless `Page.navigate` stall, and works in GitHub Actions `ubuntu-latest`. | `scripts/verify-ui.mjs`, `scripts/dev-server.mjs`, `test/dev-server.test.mjs` | Baseline captured: `npm test` 2/2 pass, `verify:ui` 7/20 pass (13 expected fails) |
| 2026-12-22T10:21:05Z | Unit 1 | Removed `.anno` blocks, `.anno-btn`, `show-anno`, and `window.alert()`; introduced tested `escapeHtml` and `textContent` DOM rendering for reservation output. | Subtract demo dead weight and neutralize DOM XSS before extracting data and domain modules. | `index.html`, `src/domain.js`, `test/domain.test.mjs` | `npm test` 3/3 pass, `verify:ui` 10/20 pass (`no-operator-anno-leak`, `dom-xss-protection`, `zero-runtime-and-network-errors` green) |
| 2026-12-22T10:23:58Z | Unit 2 | Extracted `data/inventory.json`, `config/store.json` (`isPlaceholder: true`), `src/i18n.js`, `src/domain.js`, `src/styles.css`, and `src/app.js`. | Separate boundary data and pure domain logic from DOM shell so schema, phone validation, and URL builders are unit tested. | `data/inventory.json`, `config/store.json`, `src/domain.js`, `test/domain.test.mjs`, `test/data.test.mjs` | `npm test` 14/14 pass, `verify:ui` 11/20 pass (`series13PM=true`) |
| 2026-12-22T10:24:54Z | Unit 3 | Completed trilingual localization, `localStorage` + `?lang=` persistence, ARIA radiogroup buttons, dialog semantics, Escape close, and focus restoration. | Eliminate mixed-language modal leaks and bring interactive controls to accessible keyboard semantics across RTL and LTR. | `index.html`, `src/app.js` | `npm test` 14/14 pass, `verify:ui` 16/20 pass (zero mixed-language leaks, a11y green) |
| 2026-12-22T10:26:36Z | Unit 4 | Wired real localized `wa.me` links, copy fallbacks, inline Egyptian phone validation, deterministic reservation refs, payment instructions, `?sku=` detail modal, search/sort/status badges, and empty-filter reset. | Replace prototype stubs with a complete WhatsApp and deposit/installment conversion loop and per-SKU inspection view. | `index.html`, `src/app.js`, `scripts/verify-ui.mjs` | `npm test` 14/14 pass, `verify:ui` 20/20 pass |
| 2026-12-22T10:27:56Z | Unit 5 | Added SEO/OG meta tags, `assets/favicon.svg`, 1200x630 `assets/og-card.png`, `robots.txt`, localized trust footer, and `scripts/build.mjs` with JSON-LD `Product` injection into clean `dist/`. | Give WhatsApp and search engines valid share previews and structured product data while keeping test/script/doc files out of deployed output. | `scripts/build.mjs`, `test/build.test.mjs`, `assets/og-card.png`, `index.html` | `npm test` 15/15 pass, `npm run build` exit 0, `verify:ui -- --dir dist` 20/20 pass |
| 2026-12-22T10:29:25Z | Unit 6 | Upgraded `.github/workflows/pages.yml` to run PR verification on Node 24 with current action majors (`v7`/`v6`/`v5`), warn on `isPlaceholder: true`, and deploy `dist/` on `main`. | Gate every PR with automated unit tests, static build, and headless Chrome UI verification without Node 20 deprecation warnings. | `.github/workflows/pages.yml`, `README.md` | `npm test` 15/15 pass, `npm run build` exit 0, `verify:ui -- --dir dist` 20/20 pass |
