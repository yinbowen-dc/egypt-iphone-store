import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { validateInventory, validateStoreConfig, SUPPORTED_LANGS } from '../src/domain.js';
import { COPY } from '../src/i18n.js';

const inventory = JSON.parse(await fs.readFile(new URL('../data/inventory.json', import.meta.url), 'utf8'));
const storeConfig = JSON.parse(await fs.readFile(new URL('../config/store.json', import.meta.url), 'utf8'));

test('config/store.json passes schema validation and marks placeholder credentials explicitly', () => {
  const result = validateStoreConfig(storeConfig);
  assert.deepEqual(result.errors, []);
  assert.equal(result.valid, true);
  assert.equal(storeConfig.isPlaceholder, true);
});

test('data/inventory.json passes schema validation and fixes IP13PM-256-12 series', () => {
  const result = validateInventory(inventory);
  assert.deepEqual(result.errors, []);
  assert.equal(result.valid, true);

  const ip13pm = inventory.find((item) => item.sku === 'IP13PM-256-12');
  assert.ok(ip13pm);
  assert.equal(ip13pm.series, 'iPhone 13 Pro Max');
  assert.equal(ip13pm.storageGb, 256);
});

test('src/i18n.js provides identical keys across ar, zh, and en', () => {
  const enKeys = Object.keys(COPY.en).sort();
  for (const lang of SUPPORTED_LANGS) {
    assert.deepEqual(Object.keys(COPY[lang]).sort(), enKeys, `key mismatch for ${lang}`);
  }
});
