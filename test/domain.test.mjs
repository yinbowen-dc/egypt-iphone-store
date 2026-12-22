import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {
  escapeHtml,
  normalizeLang,
  getLocalizedField,
  getAvailableSeries,
  filterAndSortInventory,
  validateEgyptPhone,
  generateReservationRef,
  buildWhatsappInquiryUrl,
  buildReservationWhatsappUrl,
  validateStoreConfig,
  validateInventory,
} from '../src/domain.js';
import { COPY } from '../src/i18n.js';

const inventory = JSON.parse(await fs.readFile(new URL('../data/inventory.json', import.meta.url), 'utf8'));
const storeConfig = JSON.parse(await fs.readFile(new URL('../config/store.json', import.meta.url), 'utf8'));

test('escapeHtml neutralizes HTML and attribute injection characters', () => {
  assert.equal(
    escapeHtml('<img src=x onerror="window.__xss=1">'),
    '&lt;img src=x onerror=&quot;window.__xss=1&quot;&gt;'
  );
  assert.equal(escapeHtml("A & 'B'"), 'A &amp; &#39;B&#39;');
  assert.equal(escapeHtml(null), '');
});

test('normalizeLang handles supported locales, regional codes, and fallbacks', () => {
  assert.equal(normalizeLang('ar'), 'ar');
  assert.equal(normalizeLang('zh-CN'), 'zh');
  assert.equal(normalizeLang('EN-us'), 'en');
  assert.equal(normalizeLang('fr'), 'ar');
  assert.equal(normalizeLang(null), 'ar');
});

test('getLocalizedField selects active locale across ar, zh, and en', () => {
  const field = { ar: 'عربي', zh: '中文', en: 'English' };
  assert.equal(getLocalizedField(field, 'ar'), 'عربي');
  assert.equal(getLocalizedField(field, 'zh'), '中文');
  assert.equal(getLocalizedField(field, 'en'), 'English');
});

test('getAvailableSeries includes iPhone 13 Pro Max as its own series', () => {
  const series = getAvailableSeries(inventory);
  assert.equal(series[0], 'ALL');
  assert.ok(series.includes('iPhone 13 Pro Max'));
  assert.ok(series.includes('iPhone 13'));
});

test('filterAndSortInventory filters by series, battery, status, search, and sorts accurately', () => {
  const proMax = filterAndSortInventory(inventory, { series: 'iPhone 13 Pro Max' });
  assert.equal(proMax.length, 1);
  assert.equal(proMax[0].sku, 'IP13PM-256-12');

  const highBatt = filterAndSortInventory(inventory, { minBattery: 90 });
  assert.deepEqual(
    highBatt.map((i) => i.sku),
    ['IP15P-256-01', 'IP14P-128-04']
  );

  const searchBySku = filterAndSortInventory(inventory, { search: 'ip14p' });
  assert.equal(searchBySku.length, 1);
  assert.equal(searchBySku[0].sku, 'IP14P-128-04');

  const searchByZh = filterAndSortInventory(inventory, { search: '远峰蓝' });
  assert.equal(searchByZh.length, 1);
  assert.equal(searchByZh[0].sku, 'IP13PM-256-12');

  const searchEmpty = filterAndSortInventory(inventory, { search: 'DOES-NOT-EXIST' });
  assert.equal(searchEmpty.length, 0);

  const byPriceAsc = filterAndSortInventory(inventory, { sortBy: 'price-asc' });
  assert.equal(byPriceAsc[0].sku, 'IP12-128-15');
  assert.equal(byPriceAsc[byPriceAsc.length - 1].sku, 'IP15P-256-01');

  const byPriceDesc = filterAndSortInventory(inventory, { sortBy: 'price-desc' });
  assert.equal(byPriceDesc[0].sku, 'IP15P-256-01');

  const byBatteryDesc = filterAndSortInventory(inventory, { sortBy: 'battery-desc' });
  assert.equal(byBatteryDesc[0].battery, 94);
  assert.equal(byBatteryDesc[byBatteryDesc.length - 1].battery, 86);

  const mixedStatuses = [
    { ...inventory[0], status: 'available' },
    { ...inventory[1], status: 'reserved' },
    { ...inventory[2], status: 'sold' },
  ];
  assert.equal(filterAndSortInventory(mixedStatuses, { status: 'reserved' }).length, 1);
  assert.equal(filterAndSortInventory(mixedStatuses, { status: 'sold' }).length, 1);
});

test('validateEgyptPhone accepts valid 010/011/012/015 formats and rejects invalid numbers', () => {
  for (const valid of [
    '01012345678',
    '011 2345 6789',
    '012-3456-7890',
    '01598765432',
    '+20 101 234 5678',
    '201123456789',
    '0020 123-456-7890',
  ]) {
    const res = validateEgyptPhone(valid);
    assert.equal(res.valid, true, `expected valid for ${valid}`);
    assert.match(res.normalizedLocal, /^01[0125]\d{8}$/);
    assert.match(res.normalizedIntl, /^201[0125]\d{8}$/);
  }

  assert.deepEqual(validateEgyptPhone(''), { valid: false, reason: 'empty' });
  for (const invalid of ['12345', '01312345678', '01912345678', '0101234567', '010123456789', '01012abc678']) {
    const res = validateEgyptPhone(invalid);
    assert.equal(res.valid, false, `expected invalid for ${invalid}`);
  }
});

test('generateReservationRef is deterministic and formatted with CAH prefix', () => {
  const input = {
    sku: 'IP15P-256-01',
    phoneLocal: '01012345678',
    payMode: 'deposit',
    delivery: 'cairo',
  };
  const ref1 = generateReservationRef(input);
  const ref2 = generateReservationRef(input);
  const refOther = generateReservationRef({ ...input, payMode: 'valu' });
  assert.equal(ref1, ref2);
  assert.notEqual(ref1, refOther);
  assert.match(ref1, /^CAH-IP15P2-[A-Z0-9]{4}$/);
});

test('WhatsApp inquiry and reservation URLs localize cleanly across ar, zh, and en', () => {
  const item = inventory[0];
  for (const lang of ['ar', 'zh', 'en']) {
    const inqUrl = buildWhatsappInquiryUrl({ storeConfig, item, lang, copy: COPY[lang] });
    assert.match(inqUrl, /^https:\/\/wa\.me\/201000000000\?text=/);
    const decodedInq = decodeURIComponent(inqUrl.split('?text=')[1]);
    assert.ok(decodedInq.includes(item.sku));
    assert.ok(decodedInq.includes(`${item.battery}%`));

    const resUrl = buildReservationWhatsappUrl({
      storeConfig,
      item,
      lang,
      copy: COPY[lang],
      reservation: {
        refId: 'CAH-IP15P2-1234',
        name: 'Karim',
        phoneLocal: '01012345678',
        delivery: 'cairo',
        payMode: 'deposit',
      },
    });
    assert.match(resUrl, /^https:\/\/wa\.me\/201000000000\?text=/);
    const decodedRes = decodeURIComponent(resUrl.split('?text=')[1]);
    assert.ok(decodedRes.includes('CAH-IP15P2-1234'));
    assert.ok(decodedRes.includes('01012345678'));
  }
});

test('schema validators reject malformed store config and inventory items', () => {
  const badStore = validateStoreConfig({ ...storeConfig, whatsappNumber: '123', instapayIpa: 'bad', depositEgp: -5 });
  assert.equal(badStore.valid, false);
  assert.ok(badStore.errors.length >= 3);

  const dupInventory = validateInventory([inventory[0], inventory[0]]);
  assert.equal(dupInventory.valid, false);
  assert.ok(dupInventory.errors.some((e) => e.includes('duplicate SKU')));

  const badStatus = validateInventory([{ ...inventory[0], status: 'unknown', imeiLast4: '12' }]);
  assert.equal(badStatus.valid, false);
  assert.ok(badStatus.errors.length >= 2);
});
