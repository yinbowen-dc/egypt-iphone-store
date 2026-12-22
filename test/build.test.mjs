import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildSite } from '../scripts/build.mjs';

test('buildSite outputs only production files and injects valid Product JSON-LD', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cah-build-'));
  try {
    const res = await buildSite({ rootDir: process.cwd(), outDir: tmpDir });
    assert.equal(res.productCount, 5);

    const html = await fs.readFile(path.join(tmpDir, 'index.html'), 'utf8');
    const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(ldMatch, 'expected JSON-LD script in built index.html');
    const parsed = JSON.parse(ldMatch[1]);
    assert.equal(parsed['@type'], 'ItemList');
    assert.equal(parsed.itemListElement.length, 5);
    assert.equal(parsed.itemListElement[0].item['@type'], 'Product');
    assert.equal(parsed.itemListElement[0].item.offers.priceCurrency, 'EGP');

    for (const forbidden of ['test', 'scripts', 'docs', 'package.json', 'README.md', '.github']) {
      await assert.rejects(fs.access(path.join(tmpDir, forbidden)));
    }

    for (const required of [
      'index.html',
      'robots.txt',
      'assets/favicon.svg',
      'assets/og-card.png',
      'config/store.json',
      'data/inventory.json',
      'src/app.js',
      'src/domain.js',
      'src/i18n.js',
      'src/styles.css',
    ]) {
      await fs.access(path.join(tmpDir, required));
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
