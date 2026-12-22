import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml } from '../src/domain.js';

test('escapeHtml neutralizes HTML and attribute injection characters', () => {
  assert.equal(
    escapeHtml('<img src=x onerror="window.__xss=1">'),
    '&lt;img src=x onerror=&quot;window.__xss=1&quot;&gt;'
  );
  assert.equal(escapeHtml("A & 'B'"), 'A &amp; &#39;B&#39;');
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(12345), '12345');
});
