// Audit the exact staged bytes, not ignored build output. Never print matched secret values.
import { execFileSync } from 'node:child_process';

const paths = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const forbidden = /(?:^|\/)(?:\.env(?:\..*)?|\.npmrc|\.ssh|\.codex|\.claude|\.vscode|\.idea|node_modules|dist|shots|deploy|DEPLOYMENT\.md|coverage|test-results|playwright-report)(?:\/|$)|\.(?:pem|key|p12|pfx|jks|log)$/i;
const patterns = [
  ['private-key', /-----BEGIN (?:[A-Z ]+)?PRIVATE KEY-----/g],
  ['access-token', /(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16})/g],
  ['machine-path', /(?<![A-Za-z])(?:[A-Za-z]:[\\/])|\/(?:home|Users)\/[A-Za-z0-9_.-]+/g],
  ['credential-assignment', /(?:password|passwd|api[_-]?key|client[_-]?secret|access[_-]?token)\s*[:=]\s*["'][^"']+["']/gi],
  ['authenticated-url', /https?:\/\/[^\s/@:]+:[^\s/@]+@/gi],
];
const privateTerms = (process.env.PRIVATE_TERMS ?? '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const failures = [];
for (const file of paths) {
  if (forbidden.test(file)) failures.push({ file, kind: 'private-or-generated-path' });
  const content = execFileSync('git', ['show', `:${file}`], { maxBuffer: 20 * 1024 * 1024 }).toString('utf8');
  for (const [kind, expression] of patterns) {
    // Encoded image/audio bytes can resemble a drive prefix. Media metadata is reviewed separately.
    if (kind === 'machine-path' && /\.(?:jpe?g|png|webp|ogg)$/i.test(file)) continue;
    expression.lastIndex = 0;
    if (expression.test(content)) failures.push({ file, kind });
  }
  if (privateTerms.some(term => content.toLowerCase().includes(term))) failures.push({ file, kind: 'private-term' });
}
if (failures.length) {
  console.error(JSON.stringify({ ok: false, failures }, null, 2));
  process.exitCode = 1;
} else console.log(JSON.stringify({ ok: true, scannedFiles: paths.length, source: 'git-index' }));
