// A file missing from the service worker list would break the app offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const cached = [...read('sw.js').match(/const ASSETS = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)]
  .map((m) => m[1]);

test('every app file is cached for offline use', () => {
  for (const folder of ['js', 'css', 'icons']) {
    for (const file of readdirSync(new URL(`${folder}/`, root))) {
      assert.ok(cached.includes(`${folder}/${file}`), `${folder}/${file} is not in sw.js`);
    }
  }
});

test('every cached path exists', () => {
  for (const path of cached) assert.ok(existsSync(new URL(path, root)), path);
});

test('manifest is installable and its icons exist', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.display, 'standalone');
  const sizes = manifest.icons.map((i) => i.sizes);
  assert.ok(sizes.includes('192x192') && sizes.includes('512x512'));
  for (const icon of manifest.icons) assert.ok(existsSync(new URL(icon.src, root)), icon.src);
});
