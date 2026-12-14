/* apply-link-plan.mjs — يطبّق خطة الروابط الداخلية (موجة آمنة)
 * يبدّل كتلة "غرف ذات صلة" المكررة فقط بكتلة مبنية من seo/link-plan.json.
 * لا يلمس أي ملف لا يحتوي الكتلة المطابقة تماماً. لا يحذف صفحات.
 * الاستخدام: node scripts/apply-link-plan.mjs [--write]
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const write = process.argv.includes('--write');
const plan = JSON.parse(fs.readFileSync(path.join(ROOT, 'seo', 'link-plan.json'), 'utf8'));

const BOILERPLATE_RE = /<section class="ds-card ds-related-wrap ds-rb"><h2 class="ds-sec">غرف ذات صلة<\/h2><div class="ds-related"><a class="ds-pill" href="https:\/\/chat-iraq\.com\/a1\/">شات نجمة الحب<\/a><a class="ds-pill" href="https:\/\/chat-iraq\.com\/a2\/">دردشة بغداد للجوال<\/a><a class="ds-pill" href="https:\/\/chat-iraq\.com\/a3\/">شات بنوتة الخليج<\/a><a class="ds-pill" href="https:\/\/chat-iraq\.com\/aaalm-alrwmansyh\/">شات عالم الرومانسية للجوال<\/a><\/div><\/section>/g;

const escapeHtml = (s) => String(s)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const bySource = new Map();
for (const row of plan.rows) {
  if (!bySource.has(row.sourceFile)) bySource.set(row.sourceFile, []);
  bySource.get(row.sourceFile).push(row);
}

let changed = 0;
let skippedNoMatch = 0;
let skippedMulti = 0;
let missing = 0;

for (const [sourceFile, rows] of bySource) {
  const file = path.join(ROOT, sourceFile);
  if (!fs.existsSync(file)) { missing += 1; continue; }
  const html = fs.readFileSync(file, 'utf8');
  const matches = html.match(BOILERPLATE_RE);
  if (!matches) { skippedNoMatch += 1; continue; }
  if (matches.length !== 1) { skippedMulti += 1; continue; }

  const links = rows.map((row) => {
    const href = `https://chat-iraq.com${row.target}`;
    return `<a class="ds-pill" href="${href}">${escapeHtml(row.anchor)}</a>`;
  }).join('');

  const replacement = `<section class="ds-card ds-related-wrap ds-rb"><h2 class="ds-sec">غرف ذات صلة</h2><div class="ds-related">${links}</div></section>`;
  const next = html.replace(BOILERPLATE_RE, replacement);
  if (next === html) { skippedNoMatch += 1; continue; }
  changed += 1;
  if (write) fs.writeFileSync(file, next, 'utf8');
}

console.log(`${write ? 'WROTE' : 'DRY-RUN'} link plan`);
console.log(`sources in plan: ${bySource.size}`);
console.log(`changed: ${changed}`);
console.log(`skipped no-match: ${skippedNoMatch}`);
console.log(`skipped multi-block: ${skippedMulti}`);
console.log(`missing files: ${missing}`);
