// Offline compression: small servers only serve ready-made bytes, not CPU-heavy compression.
import fs from 'node:fs/promises';
import path from 'node:path';
import { brotliCompressSync, gzipSync, constants } from 'node:zlib';
import { fileURLToPath } from 'node:url';

export async function precompress(root) {
  const report = [];
  async function walk(dir) {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { await walk(full); continue; }
      if (!/\.(?:html|js|mjs|css|json|wasm|task|txt|md)$/.test(entry.name)) continue;
      const input = await fs.readFile(full);
      if (input.length < 512) continue;
      const gzip = gzipSync(input, { level: 9 });
      const br = brotliCompressSync(input, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } });
      if (gzip.length < input.length * .95) await fs.writeFile(full + '.gz', gzip);
      if (br.length < input.length * .95) await fs.writeFile(full + '.br', br);
      report.push({ file: path.relative(root, full).replaceAll('\\', '/'), raw: input.length, gzip: gzip.length, br: br.length });
    }
  }
  await walk(root);
  await fs.writeFile(path.join(root, 'transfer-report.json'), JSON.stringify(report, null, 2));
  return report;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await precompress(path.resolve(process.argv[2] ?? 'dist'));
}
