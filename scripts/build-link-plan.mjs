/* build-link-plan.mjs — بناء خطة روابط داخلية من تقرير الرسم (قراءة فقط)
 * يقرأ seo/LINK_GRAPH.json ويبحث عن الصفحات التي تحمل كتلة «غرف ذات صلة» المكررة
 * (/a1/, /a2/, /a3/, /aaalm-alrwmansyh/) ويقترح لها 4 روابط موضوعية.
 * المخرجات: seo/link-plan.csv و seo/link-plan.json
 * الاستخدام: node scripts/build-link-plan.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const GRAPH = path.join(ROOT, 'seo', 'LINK_GRAPH.json');
const OUT_CSV = path.join(ROOT, 'seo', 'link-plan.csv');
const OUT_JSON = path.join(ROOT, 'seo', 'link-plan.json');

const BOILERPLATE = '/a1/|/a2/|/a3/|/aaalm-alrwmansyh/';
const MAX_LINKS = 4;
const UTILITY = new Set(['/', '/contact/', '/rules/', '/privacy/', '/terms/', '/search/', '/sub/', '/404/', '/sitemap/', '/news/', '/Forum/', '/brand/']);
const GENERIC = new Set(['chat', 'drdsh', 'taym', 'drr', 'free', 'mobile', 'voice', 'voicechat', 'girls', 'text', 'room', 'rooms', 'dardasha', 'index', 'amp', 'html', 'htm', 'page', 'site', 'www', 'com', 'net', 'org', 'top', 'new', 'best', 'online', 'chatiraq']);
const STOP = new Set(['في', 'من', 'على', 'عن', 'الى', 'إلى', 'او', 'أو', 'و', 'مع', 'هو', 'هي', 'هذا', 'هذه', 'ذلك', 'التي', 'الذي', 'كل', 'بين', 'بعد', 'قبل', 'حتى', 'ان', 'أن', 'إن', 'ما', 'لا', 'شات', 'دردشة', 'غرف', 'غرفة', 'موقع', 'افضل', 'أفضل', 'احلى', 'أحلى', 'جديد', 'مجاني', 'مجانا', 'بدون', 'تحميل', 'تسجيل', 'دخول', 'رابط', 'صفحة', 'عسل', 'تايم', 'دردشه', 'chat', 'time', 'the', 'and', 'for', 'with']);

const normalizeArabic = (value) => (value || '')
  .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
  .replace(/[أإآٱ]/g, 'ا')
  .replace(/ى/g, 'ي')
  .replace(/ة/g, 'ه')
  .toLowerCase();

function words(...values) {
  const out = new Set();
  for (const value of values) {
    for (const raw of normalizeArabic(value).split(/[^\p{L}\p{N}]+/u)) {
      if (raw.length < 3 || STOP.has(raw)) continue;
      out.add(raw);
    }
  }
  return out;
}

const slugWords = (p) => new Set(
  p.toLowerCase().split(/[/\-_.]+/).filter((token) => token.length >= 3 && !GENERIC.has(token) && !/^\d+$/.test(token)),
);

const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const graph = JSON.parse(fs.readFileSync(GRAPH, 'utf8'));
const nodes = graph.nodes;
const byPath = new Map(nodes.map((node) => [node.path, node]));
const maxImpr = Math.max(1, ...nodes.map((node) => node.gsc.impressions));
const valueOf = (node) => {
  if (node.gsc.impressions === 0) {
    return /-(?:taym|drr)\/$/.test(node.path) ? 0.4 : 0.05;
  }
  const impr = Math.log10(1 + node.gsc.impressions) / Math.log10(1 + maxImpr);
  const striking = node.gsc.best >= 4 && node.gsc.best <= 20 ? 0.25 : 0;
  const linked = Math.min(0.2, node.inBody / 100);
  return Math.min(1, impr * 0.75 + striking + linked);
};

function anchorVariants(node) {
  const raw = (node.h1 || node.title || '').split(/\s*[|—–]\s*/u)[0].trim();
  const topic = raw.replace(/^(?:شات|دردشة|غرفة)\s+/u, '').replace(/\s+(?:تايم|دردشة|شات)$/u, '').trim();
  const base = topic || node.path.replace(/^\/|\/$/g, '').replace(/-/g, ' ');
  const short = topic ? topic.split(/\s+/).slice(0, 5).join(' ') : base;
  return [
    `دردشة ${short}`,
    `شات ${short}`,
    `غرفة ${short}`,
    `دردشة ${short} من الجوال`,
  ].map((text) => text.trim());
}

const pickAnchor = (node, index) => {
  const variants = anchorVariants(node);
  return variants[index % variants.length];
};

// suffix families: base /nar-alhb/ <-> /drdsh-nar-alhb-taym/
const stripAffixes = (token) => token
  .replace(/^(drdsh|ddrsh|drr|chat)-?/, '')
  .replace(/-?(taym|drr|chat)$/, '');

function familyMatch(a, b) {
  const as = slugWords(a);
  const bs = slugWords(b);
  for (const x of as) {
    for (const y of bs) {
      if (x === y) continue;
      if (stripAffixes(x) === stripAffixes(y) && stripAffixes(x).length >= 3) return true;
    }
  }
  return false;
}

const rows = [];
const usedTargets = new Map();
const skipped = { noNode: 0, noCandidate: 0, alias: 0, alreadyHasBlock: 0 };

function fileToPath(rel) {
  if (rel === 'index.html' || rel === 'index.htm') return '/';
  const m = rel.match(/^(.*)\/index\.html?$/i);
  if (m) return `/${m[1]}/`;
  return `/${rel}`;
}
function normalizePath(p) {
  if (!p) return '/';
  let s = p;
  try {
    if (/^https?:\/\//i.test(s)) s = new URL(s).pathname;
  } catch { return null; }
  s = s.split('#')[0].split('?')[0];
  if (!s.startsWith('/')) s = `/${s}`;
  if (s.length > 1 && !s.endsWith('/') && !/\.[a-z0-9]+$/i.test(s)) s += '/';
  return s;
}
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', '.github', 'seo', 'scripts', 'src', 'public', 'admin']);

function* walkHtml(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) yield* walkHtml(full);
      continue;
    }
    if (/\.html?$/i.test(entry.name)) yield full;
  }
}

for (const file of walkHtml(ROOT)) {
  const rel = path.relative(ROOT, file).split(path.sep).join('/');
  const ownPath = fileToPath(rel);
  const html = fs.readFileSync(file, 'utf8');
  const canonicalRaw = (html.match(/<link\b[^>]*rel="canonical"[^>]*href="([^"]*)"/i) || [])[1] || '';
  const canonicalPath = normalizePath(canonicalRaw);
  if (canonicalPath && canonicalPath !== ownPath) { skipped.alias += 1; continue; }
  const node = byPath.get(canonicalPath || ownPath);
  if (!node) { skipped.noNode += 1; continue; }

  const blocks = [...html.matchAll(/<section class="ds-card ds-related-wrap ds-rb">[\s\S]*?<\/section>/g)];
  if (!blocks.length) { skipped.alreadyHasBlock += 1; continue; }
  const links = [...blocks[0][0].matchAll(/href="https:\/\/chat-iraq\.com([^"]*)"/g)].map((x) => x[1]);
  if (links.join('|') !== BOILERPLATE) continue;
  if (blocks.length > 1) continue;
  const present = new Set([...html.matchAll(/href="(?:https:\/\/chat-iraq\.com)?([^"]*)"/g)].map((m) => m[1]));
  const pText = words(node.title, node.h1);
  const pSlug = slugWords(node.path);

  const candidates = [];
  for (const target of nodes) {
    if (target.path === node.path) continue;
    if (UTILITY.has(target.path)) continue;
    if (target.textLength < 300) continue;
    if (present.has(target.path)) continue;

    const tText = words(target.title, target.h1);
    const tSlug = slugWords(target.path);
    const sharedText = [...pText].filter((token) => tText.has(token));
    const sharedSlug = [...pSlug].filter((token) => tSlug.has(token));
    const sameCluster = node.cluster === target.cluster && node.cluster !== 'root';
    const family = familyMatch(node.path, target.path);
    if (!sharedText.length && !sharedSlug.length && !sameCluster && !family) continue;

    const relevance = Math.min(1,
      sharedText.length * 0.12 + sharedSlug.length * 0.18 + (sameCluster ? 0.15 : 0) + (family ? 0.5 : 0));
    if (relevance < 0.15) continue;
    const score = relevance * 0.45 + valueOf(target) * 0.55;
    candidates.push({ target, relevance, score, family, shared: [...new Set([...sharedText, ...sharedSlug])].slice(0, 4) });
  }

  if (!candidates.length) { skipped.noCandidate += 1; continue; }
  candidates.sort((a, b) => b.score - a.score);

  const chosen = [];
  const clusters = new Set();
  for (const candidate of candidates) {
    if (chosen.length >= MAX_LINKS) break;
    if (clusters.has(candidate.target.cluster) && candidate.relevance < 0.5) continue;
    chosen.push(candidate);
    clusters.add(candidate.target.cluster);
  }
  for (const item of chosen) {
    usedTargets.set(item.target.path, (usedTargets.get(item.target.path) || 0) + 1);
    rows.push({
      source: node.path,
      sourceFile: rel,
      sourceTitle: node.title,
      sourceImpressions: node.gsc.impressions,
      target: item.target.path,
      targetTitle: item.target.title,
      anchor: pickAnchor(item.target, chosen.length - 1),
      relevance: Number(item.relevance.toFixed(2)),
      targetImpressions: item.target.gsc.impressions,
      targetClicks: item.target.gsc.clicks,
      targetBest: item.target.gsc.best,
      shared: item.shared.join(' '),
    });
  }
}

rows.sort((a, b) => b.sourceImpressions - a.sourceImpressions || a.source.localeCompare(b.source));

const csvEscape = (value) => {
  const s = String(value ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const header = ['source', 'target', 'anchor', 'relevance', 'source_impressions', 'target_impressions', 'target_clicks', 'target_best', 'shared'];
const csv = [header.join(','), ...rows.map((row) => [row.source, row.target, row.anchor, row.relevance, row.sourceImpressions, row.targetImpressions, row.targetClicks, row.targetBest, row.shared].map(csvEscape).join(','))].join('\n');
fs.writeFileSync(OUT_CSV, `${csv}\n`, 'utf8');
fs.writeFileSync(OUT_JSON, `${JSON.stringify({ generatedAt: new Date().toISOString(), boilerplate: BOILERPLATE, rows, skipped }, null, 2)}\n`, 'utf8');

const sources = new Set(rows.map((row) => row.source));
const topTargets = [...usedTargets.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20);
console.log(`sources with plan=${sources.size} rows=${rows.length} unique targets=${usedTargets.size}`);
console.log(`skipped: noCandidate=${skipped.noCandidate} alias=${skipped.alias || 0} noNode=${skipped.noNode || 0}`);
console.log('--- top targets ---');
for (const [target, count] of topTargets) console.log(`${count}\t${target}`);
console.log(`wrote ${path.relative(ROOT, OUT_CSV)} and ${path.relative(ROOT, OUT_JSON)}`);
