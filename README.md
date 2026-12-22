# CAIRO APPLE HUB

Zero-framework static storefront for unit-by-unit certified used iPhones in Egypt, localized in Arabic (RTL), Simplified Chinese (LTR), and English (LTR).

## Project layout

- `index.html`: Storefront entry document with Open Graph tags and modal shells.
- `src/app.js`: UI controller for language switching, filtering, sorting, SKU detail dialogs, and reservation handoff.
- `src/domain.js`: Pure schema validation, filtering, sorting, Egyptian mobile validation, deterministic reservation reference IDs, and WhatsApp URL builders.
- `src/i18n.js`: Trilingual copy tables (`ar`, `zh`, `en`).
- `src/styles.css`: Responsive RTL/LTR storefront styles.
- `data/inventory.json`: Per-SKU inventory catalog with 3uTools inspection fields.
- `config/store.json`: Store contact, pickup, and payment settings.
- `scripts/build.mjs`: Validates JSON data, injects JSON-LD `Product` schema, and writes production assets to `dist/`.
- `scripts/dev-server.mjs`: Static file server with MIME types and 404 responses.
- `scripts/verify-ui.mjs`: Zero-dependency headless Chrome CDP verifier covering desktop and mobile viewports across all three locales.

## Commands

Run all commands with Node 22 or newer:

```sh
npm test
npm run build
npm run verify:ui -- --dir dist
npm run dev
```

## Pre-launch checklist

1. Replace placeholder values in `config/store.json` (`whatsappNumber`, `instapayIpa`, `vodafoneCashNumber`, `pickupAddress`) and set `isPlaceholder` to `false`.
2. Update `data/inventory.json` with live SKUs, IMEI last-4 digits, and unit photos in `images[]`.
3. In repository settings, switch GitHub Pages source to GitHub Actions so `.github/workflows/pages.yml` deploys `dist/`.
