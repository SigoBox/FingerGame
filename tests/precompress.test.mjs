import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync, brotliDecompressSync } from 'node:zlib';
import { precompress } from '../tools/precompress.mjs';

test('precompression is lossless and leaves binary media untouched', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'magic-compression-'));
  try {
    const content = Buffer.from('const test = "one unchanged module";\n'.repeat(300));
    await fs.writeFile(path.join(root, 'main.js'), content);
    await fs.writeFile(path.join(root, 'photo.webp'), content);
    const report = await precompress(root);
    assert.deepEqual(gunzipSync(await fs.readFile(path.join(root, 'main.js.gz'))), content);
    assert.deepEqual(brotliDecompressSync(await fs.readFile(path.join(root, 'main.js.br'))), content);
    assert.equal(report.length, 1); assert.ok(report[0].br < report[0].raw);
    await assert.rejects(fs.access(path.join(root, 'photo.webp.br')));
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
