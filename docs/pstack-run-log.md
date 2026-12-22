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

## Decision trail

| Timestamp (UTC) | Unit | Decision | Reason | Evidence | Result |
| --- | --- | --- | --- | --- | --- |
| 2026-12-22T10:19:45Z | Unit 0 | Built zero-dependency CDP verifier using Node built-in `WebSocket` and `fetch`, preferring `chrome-headless-shell` on macOS and `google-chrome` on Linux. | Avoids heavy browser-framework installs, fixes macOS Chrome 159 headless `Page.navigate` stall, and works in GitHub Actions `ubuntu-latest`. | `scripts/verify-ui.mjs`, `scripts/dev-server.mjs`, `test/dev-server.test.mjs` | Baseline captured: `npm test` 2/2 pass, `verify:ui` 7/20 pass (13 expected fails) |
| 2026-12-22T10:21:05Z | Unit 1 | Removed `.anno` blocks, `.anno-btn`, `show-anno`, and `window.alert()`; introduced tested `escapeHtml` and `textContent` DOM rendering for reservation output. | Subtract demo dead weight and neutralize DOM XSS before extracting data and domain modules. | `index.html`, `src/domain.js`, `test/domain.test.mjs` | `npm test` 3/3 pass, `verify:ui` 10/20 pass (`no-operator-anno-leak`, `dom-xss-protection`, `zero-runtime-and-network-errors` green) |
