import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startServer, getMimeType } from '../scripts/dev-server.mjs';

test('getMimeType maps storefront extensions accurately', () => {
  assert.equal(getMimeType('index.html'), 'text/html; charset=utf-8');
  assert.equal(getMimeType('styles.css'), 'text/css; charset=utf-8');
  assert.equal(getMimeType('app.js'), 'application/javascript; charset=utf-8');
  assert.equal(getMimeType('inventory.json'), 'application/json; charset=utf-8');
  assert.equal(getMimeType('favicon.svg'), 'image/svg+xml');
  assert.equal(getMimeType('og.png'), 'image/png');
  assert.equal(getMimeType('robots.txt'), 'text/plain; charset=utf-8');
});

test('dev-server serves files with right MIME types and returns 404 for missing assets', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cah-srv-'));
  await fs.writeFile(path.join(tmpDir, 'index.html'), '<h1>ok</h1>');
  await fs.writeFile(path.join(tmpDir, 'data.json'), '{"ok":true}');

  const srv = await startServer({ rootDir: tmpDir, port: 0 });
  try {
    const htmlRes = await fetch(`${srv.baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    assert.equal(htmlRes.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(await htmlRes.text(), '<h1>ok</h1>');

    const jsonRes = await fetch(`${srv.baseUrl}/data.json`);
    assert.equal(jsonRes.status, 200);
    assert.equal(jsonRes.headers.get('content-type'), 'application/json; charset=utf-8');

    const missingRes = await fetch(`${srv.baseUrl}/does-not-exist.js`);
    assert.equal(missingRes.status, 404);
  } finally {
    await srv.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
