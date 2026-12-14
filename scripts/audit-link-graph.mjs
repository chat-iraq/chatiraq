/* audit-link-graph.mjs — بناء رسم الروابط الداخلية وحساب القوة والفرص (قراءة فقط)
 * لا يعدّل أي HTML. المخرجات: seo/LINK_GRAPH.json و seo/LINK_GRAPH_REPORT.md
 * الاستخدام: node scripts/audit-link-graph.mjs [--gsc seo/gsc-page-query.json]
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SITE = 'https://chat-iraq.com';
const OUT_JSON = path.join(ROOT, 'seo', 'LINK_GRAPH.json');
const OUT_MD = path.join(ROOT, 'seo', 'LINK_GRAPH_REPORT.md');

const SKIP_DIRS = new Set([
  'node_modules', 'dist', '.git', '.github', 'seo', 'scripts', 'src', 'public', 'admin',
]);
const PAGE_EXT = /\.(html?|xhtml)$/i;
const ASSET_EXT = /\.(css|js|mjs|json|xml|txt|md|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|eot|mp3|mp4|webm|pdf|zip|webmanifest|map)$/i;

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] ?? fallback : fallback;
};
const GSC_FILE = path.resolve(ROOT, flag('gsc', 'seo/gsc-page-query.json'));

const GENERIC_ANCHORS = new Set([
  'اضغط هنا', 'هنا', 'المزيد', 'اقرأ المزيد', 'اقرا المزيد', 'تفاصيل', 'عرض', 'ادخل',
  'click here', 'here', 'more', 'read more', 'details', 'view',
]);
const STOPWORDS = new Set([
  'في', 'من', 'على', 'عن', 'الى', 'إلى', 'او', 'أو', 'و', 'مع', 'هو', 'هي', 'هذا', 'هذه',
  'ذلك', 'التي', 'الذي', 'كل', 'بين', 'بعد', 'قبل', 'حتى', 'ان', 'أن', 'إن', 'ما', 'لا',
  'شات', 'دردشة', 'غرف', 'غرفة', 'موقع', 'افضل', 'أفضل', 'احلى', 'أحلى', 'جديد', 'مجاني',
  'مجانا', 'بدون', 'تحميل', 'تسجيل', 'دخول', 'رابط', 'صفحة', 'the', 'and', 'for', 'with',
  'عسل', 'تايم', 'دردشه', 'chat', 'time',
]);
const CLUSTER_STOP = new Set(['index', 'amp', 'html', 'htm']);

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(full, out);
      continue;
    }
    if (PAGE_EXT.test(entry.name)) out.push(full);
  }
  return out;
}

function fileToPath(file) {
  const rel = path.relative(ROOT, file).split(path.sep).join('/');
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
    else if (s.startsWith('//')) s = new URL(`https:${s}`).pathname;
  } catch { return null; }
  s = s.split('#')[0].split('?')[0];
  if (!s.startsWith('/')) s = `/${s}`;
  if (s.length > 1 && !s.endsWith('/') && !/\.[a-z0-9]+$/i.test(s)) s += '/';
  return s;
}

function attr(attrs, name) {
  const m = attrs.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return m ? (m[2] ?? m[3] ?? m[4] ?? '') : '';
}

function decodeEntities(value) {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function firstMatch(html, re) {
  const m = html.match(re);
  return m ? decodeEntities((m[1] ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()) : '';
}

function parsePage(html) {
  const canonical = (() => {
    for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
      if (/\brel\s*=\s*["']?canonical/i.test(m[0])) {
        const href = attr(m[0], 'href');
        if (href) return href;
      }
    }
    return '';
  })();

  const robots = (() => {
    for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
      if (/\bname\s*=\s*["']?robots/i.test(m[0])) return attr(m[0], 'content').toLowerCase();
    }
    return '';
  })();

  const title = firstMatch(html, /<title[^>]*>([\s\S]*?)<\/title>/i);
  const h1 = firstMatch(html, /<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const description = (() => {
    for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
      if (/\bname\s*=\s*["']?description/i.test(m[0])) return attr(m[0], 'content');
    }
    return '';
  })();

  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');

  const anchors = [];
  const tagRe = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g;
  let footer = 0; let nav = 0; let header = 0; let aside = 0;
  let m;
  while ((m = tagRe.exec(cleaned))) {
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();
    const delta = closing ? -1 : 1;
    if (tag === 'footer') footer = Math.max(0, footer + delta);
    else if (tag === 'nav') nav = Math.max(0, nav + delta);
    else if (tag === 'header') header = Math.max(0, header + delta);
    else if (tag === 'aside') aside = Math.max(0, aside + delta);
    if (closing || tag !== 'a') continue;
    const href = attr(m[3], 'href').trim();
    if (!href) continue;
    const start = tagRe.lastIndex;
    const end = cleaned.toLowerCase().indexOf('</a', start);
    const inner = end >= 0 ? cleaned.slice(start, end) : '';
    const text = decodeEntities(inner.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
    const rel = attr(m[3], 'rel').toLowerCase();
    const context = footer > 0 ? 'footer' : nav > 0 ? 'nav' : header > 0 ? 'header' : aside > 0 ? 'aside' : 'body';
    anchors.push({ href, text, rel, context });
  }

  const textLength = decodeEntities(cleaned.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim().length;
  const replacement = (html.match(/\uFFFD/g) || []).length;
  return { canonical, robots, title, h1, description, anchors, textLength, replacement };
}

const CONTEXT_WEIGHT = { body: 1, nav: 0.7, header: 0.7, aside: 0.4, footer: 0.25 };

function anchorWeight(text) {
  if (!text) return 0.5;
  const lower = text.toLowerCase();
  if (GENERIC_ANCHORS.has(lower)) return 0.5;
  if (/\uFFFD/.test(text)) return 0.7;
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words === 1) return 0.8;
  if (words <= 5) return 1;
  return 0.9;
}

function normalizeArabic(value) {
  return (value || '')
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase();
}

function tokens(...values) {
  const out = new Set();
  for (const value of values) {
    for (const raw of normalizeArabic(value).split(/[^\p{L}\p{N}]+/u)) {
      if (raw.length < 2 || STOPWORDS.has(raw) || CLUSTER_STOP.has(raw)) continue;
      out.add(raw);
    }
  }
  return out;
}

function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const token of a) if (b.has(token)) inter += 1;
  return inter / (a.size + b.size - inter);
}

function percentile(values) {
  const sorted = [...values].sort((x, y) => x - y);
  return (value) => {
    if (!sorted.length) return 0;
    let lo = 0; let hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid] <= value) lo = mid + 1; else hi = mid;
    }
    return lo / sorted.length;
  };
}

// ---------- scan ----------
const files = walk(ROOT);
const pages = [];
const pathToNode = new Map();
const aliasToNode = new Map();
let noindexCount = 0;
let encodingRisk = 0;

for (const file of files) {
  const rel = path.relative(ROOT, file).split(path.sep).join('/');
  const ownPath = fileToPath(file);
  let buffer;
  try { buffer = fs.readFileSync(file); } catch { continue; }
  let html;
  let badUtf8 = false;
  try {
    html = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    badUtf8 = true;
    html = buffer.toString('utf8');
  }
  const parsed = parsePage(html);
  if (badUtf8 || parsed.replacement > 3) encodingRisk += 1;
  const canonicalPath = parsed.canonical ? normalizePath(parsed.canonical) : null;
  const noindex = /noindex/.test(parsed.robots);
  if (noindex) noindexCount += 1;
  const nodePath = !noindex ? (canonicalPath || ownPath) : (canonicalPath || ownPath);
  const record = {
    file: rel,
    ownPath,
    path: nodePath,
    noindex,
    canonicalPath,
    title: parsed.title,
    h1: parsed.h1,
    description: parsed.description,
    textLength: parsed.textLength,
    anchors: parsed.anchors,
  };
  pages.push(record);
  aliasToNode.set(ownPath, nodePath);
  if (!noindex) pathToNode.set(nodePath, record);
}

// keep canonical aliases pointing at the canonical node
for (const page of pages) {
  if (page.canonicalPath) aliasToNode.set(page.ownPath, page.canonicalPath);
}

const nodes = [...pathToNode.entries()].map(([nodePath, page]) => ({
  path: nodePath,
  file: page.file,
  title: page.title,
  h1: page.h1,
  cluster: nodePath.split('/').filter(Boolean)[0] || 'root',
  textLength: page.textLength,
  out: new Map(),
  bodyOut: new Set(),
  outWeight: 0,
  inBody: 0,
  inTotal: 0,
  depth: Infinity,
  pr: 0,
}));
const byPath = new Map(nodes.map((node) => [node.path, node]));

let edgeCount = 0;
let brokenCount = 0;
const broken = new Map();
const externalHosts = new Set();

for (const page of pages) {
  if (page.noindex) continue;
  const source = byPath.get(page.path);
  if (!source) continue;
  if (source.anchorsDone) continue;
  source.anchorsDone = true;
  for (const anchor of page.anchors) {
    let raw = anchor.href.trim();
    if (!raw || raw.startsWith('#') || /^(mailto|tel|javascript|data):/i.test(raw)) continue;
    if (/^(https?:)?\/\//i.test(raw)) {
      let url;
      try { url = new URL(raw.startsWith('//') ? `https:${raw}` : raw); } catch { continue; }
      const host = url.hostname.replace(/^www\./, '');
      if (host !== 'chat-iraq.com') { externalHosts.add(host); continue; }
      raw = url.pathname;
    }
    if (ASSET_EXT.test(raw.split('#')[0].split('?')[0])) continue;
    if (anchor.rel.includes('nofollow')) continue;
    let target;
    try { target = normalizePath(new URL(raw, `${SITE}${page.path}`).pathname); } catch { continue; }
    if (!target) continue;
    const nodePath = aliasToNode.get(target) || target;
    const targetNode = byPath.get(nodePath);
    if (!targetNode) {
      brokenCount += 1;
      broken.set(target, (broken.get(target) || 0) + 1);
      continue;
    }
    const weight = CONTEXT_WEIGHT[anchor.context] * anchorWeight(anchor.text);
    const prev = source.out.get(nodePath) || 0;
    source.out.set(nodePath, Math.min(2, prev + weight));
    if (anchor.context === 'body') source.bodyOut.add(nodePath);
    if (prev === 0) edgeCount += 1;
  }
}

for (const node of nodes) {
  let total = 0;
  for (const weight of node.out.values()) total += weight;
  node.outWeight = total;
  for (const targetPath of node.out.keys()) {
    const target = byPath.get(targetPath);
    if (target) target.inTotal += 1;
  }
  for (const targetPath of node.bodyOut) {
    const target = byPath.get(targetPath);
    if (target) target.inBody += 1;
  }
}

// ---------- BFS depth ----------
const home = byPath.get('/');
if (home) {
  home.depth = 0;
  const queue = [home];
  while (queue.length) {
    const node = queue.shift();
    for (const targetPath of node.out.keys()) {
      const target = byPath.get(targetPath);
      if (target && target.depth === Infinity) {
        target.depth = node.depth + 1;
        queue.push(target);
      }
    }
  }
}

// ---------- weighted PageRank ----------
const d = 0.85;
const N = nodes.length || 1;
for (const node of nodes) node.pr = 1 / N;
for (let iter = 0; iter < 40; iter += 1) {
  const next = new Map(nodes.map((node) => [node.path, (1 - d) / N]));
  let dangling = 0;
  for (const node of nodes) {
    if (!node.outWeight) { dangling += node.pr; continue; }
    const share = (d * node.pr) / node.outWeight;
    for (const [targetPath, weight] of node.out) {
      next.set(targetPath, (next.get(targetPath) || 0) + share * weight);
    }
  }
  const spread = (d * dangling) / N;
  for (const node of nodes) next.set(node.path, next.get(node.path) + spread);
  for (const node of nodes) node.pr = next.get(node.path);
}

const prPct = percentile(nodes.map((node) => node.pr));

// ---------- GSC ----------
const gsc = new Map();
let gscRows = 0;
if (fs.existsSync(GSC_FILE)) {
  const report = JSON.parse(fs.readFileSync(GSC_FILE, 'utf8'));
  for (const row of report.rows || []) {
    const pageUrl = row.keys?.[0];
    const query = row.keys?.[1] || '';
    if (!pageUrl) continue;
    const pagePath = normalizePath(pageUrl);
    if (!pagePath) continue;
    const nodePath = aliasToNode.get(pagePath) || pagePath;
    if (!byPath.has(nodePath)) continue;
    if (!gsc.has(nodePath)) gsc.set(nodePath, { clicks: 0, impressions: 0, queries: 0, best: 99, top3: 0, s4to10: 0, s11to20: 0, pairMap: new Map() });
    const entry = gsc.get(nodePath);
    const pkey = query || '(none)';
    const pair = entry.pairMap.get(pkey) || { clicks: 0, impressions: 0, position: 0 };
    pair.clicks += row.clicks || 0;
    pair.impressions += row.impressions || 0;
    const pos = row.position || 0;
    if (pos && (!pair.position || pos < pair.position)) pair.position = pos;
    entry.pairMap.set(pkey, pair);
    gscRows += 1;
  }
}

for (const entry of gsc.values()) {
  entry.pairs = [...entry.pairMap.entries()].map(([query, pair]) => ({ query, ...pair }));
  entry.queries = entry.pairs.length;
  entry.clicks = entry.pairs.reduce((sum, pair) => sum + pair.clicks, 0);
  entry.impressions = entry.pairs.reduce((sum, pair) => sum + pair.impressions, 0);
  const positions = entry.pairs.map((pair) => pair.position).filter(Boolean);
  entry.best = positions.length ? Math.min(...positions) : 0;
  entry.top3 = entry.pairs.filter((pair) => pair.position > 0 && pair.position <= 3).length;
  entry.s4to10 = entry.pairs.filter((pair) => pair.position > 3 && pair.position <= 10).length;
  entry.s11to20 = entry.pairs.filter((pair) => pair.position > 10 && pair.position <= 20).length;
  delete entry.pairMap;
}

const oppWeight = (position) => {
  if (!position) return 0.5;
  if (position <= 3) return 0.35;
  if (position <= 10) return 1.5;
  if (position <= 20) return 1;
  return 0.3;
};
for (const node of nodes) {
  const entry = gsc.get(node.path);
  if (entry) {
    node.gsc = { clicks: entry.clicks, impressions: entry.impressions, queries: entry.queries, best: entry.best, top3: entry.top3, s4to10: entry.s4to10, s11to20: entry.s11to20 };
    node.opp = entry.pairs.reduce((sum, pair) => sum + pair.impressions * oppWeight(pair.position), 0);
  } else {
    node.gsc = { clicks: 0, impressions: 0, queries: 0, best: 0, top3: 0, s4to10: 0, s11to20: 0 };
    node.opp = 0;
  }
}
const oppPct = percentile(nodes.map((node) => node.opp));

// ---------- duplicates / cannibalization ----------
const titleGroups = new Map();
for (const node of nodes) {
  const key = normalizeArabic(node.title).replace(/\s+/g, ' ').trim();
  if (!key) continue;
  if (!titleGroups.has(key)) titleGroups.set(key, []);
  titleGroups.get(key).push(node);
}
const duplicateTitles = [...titleGroups.values()]
  .filter((group) => group.length > 1 && group.filter((node) => node.path === '/').length === 0)
  .sort((a, b) => b.length - a.length);

const queryPages = new Map();
for (const node of nodes) {
  const entry = gsc.get(node.path);
  if (!entry) continue;
  for (const pair of entry.pairs) {
    if (!pair.query || pair.impressions < 3) continue;
    if (!queryPages.has(pair.query)) queryPages.set(pair.query, []);
    queryPages.get(pair.query).push({ path: node.path, title: node.title, impressions: pair.impressions, clicks: pair.clicks, position: Number((pair.position || 0).toFixed(1)) });
  }
}
const cannibalization = [...queryPages.entries()]
  .filter(([, list]) => list.length > 1)
  .map(([query, list]) => ({ query, pages: list.sort((a, b) => b.impressions - a.impressions).slice(0, 5) }))
  .sort((a, b) => b.pages.reduce((s, p) => s + p.impressions, 0) - a.pages.reduce((s, p) => s + p.impressions, 0))
  .slice(0, 25);

for (const node of nodes) {
  if (node.opp > 0) {
    node.oppPct = oppPct(node.opp);
    node.prPct = prPct(node.pr);
    node.recipientScore = Number((node.oppPct - node.prPct).toFixed(3));
    node.donorScore = Number((node.prPct - node.oppPct).toFixed(3));
  } else {
    node.oppPct = 0;
    node.prPct = prPct(node.pr);
    node.recipientScore = 0;
    node.donorScore = 0;
  }
  node.orphan = node.inBody === 0;
}

// ---------- link suggestions ----------
const SLUG_GENERIC = new Set([
  'chat', 'drdsh', 'taym', 'drr', 'free', 'mobile', 'voice', 'voicechat', 'girls', 'text',
  'room', 'rooms', 'ardasha', 'dardasha', 'index', 'amp', 'html', 'htm', 'page', 'site',
  'www', 'com', 'net', 'org', 'top', 'new', 'best', 'online',
]);
function pathTokens(p) {
  return new Set(
    p.toLowerCase().split(/[/\-_.]+/)
      .filter((token) => token.length >= 3 && !SLUG_GENERIC.has(token) && !/^\d+$/.test(token)),
  );
}

const tokenCache = new Map();
const slugCache = new Map();
const tokensOf = (node) => {
  if (!tokenCache.has(node.path)) tokenCache.set(node.path, tokens(node.title, node.h1, node.path.replace(/[/-]/g, ' ')));
  return tokenCache.get(node.path);
};
const slugOf = (node) => {
  if (!slugCache.has(node.path)) slugCache.set(node.path, pathTokens(node.path));
  return slugCache.get(node.path);
};
const relevance = (donor, recipient) => {
  const dText = tokensOf(donor);
  const rText = tokensOf(recipient);
  const dSlug = slugOf(donor);
  const rSlug = slugOf(recipient);
  const sim = jaccard(dText, rText);
  const slugSim = jaccard(dSlug, rSlug);
  const sharedText = [...dText].filter((token) => token.length >= 3 && rText.has(token));
  const sharedSlug = [...dSlug].filter((token) => rSlug.has(token));
  const sameCluster = donor.cluster === recipient.cluster && recipient.cluster !== 'root';
  return { sim, slugSim, sharedText, sharedSlug, sameCluster };
};
const recipients = nodes
  .filter((node) => !node.noindex && node.oppPct >= 0.6 && node.recipientScore > 0)
  .sort((a, b) => b.recipientScore - a.recipientScore)
  .slice(0, 60);
const UTILITY_PATHS = new Set(['/', '/contact/', '/rules/', '/privacy/', '/terms/', '/search/', '/sub/', '/404/', '/sitemap/', '/news/', '/Forum/', '/brand/']);
const donors = nodes
  .filter((node) =>
    node.prPct >= 0.7 &&
    node.donorScore >= 0.2 &&
    node.textLength >= 800 &&
    node.inBody >= 1 &&
    node.out.size >= 2 &&
    node.out.size <= 80 &&
    !UTILITY_PATHS.has(node.path))
  .sort((a, b) => b.donorScore - a.donorScore);

const anchorFor = (node) => {
  const pairs = (gsc.get(node.path)?.pairs || []).filter((pair) => pair.query && pair.query !== '(none)');
  const striking = pairs.filter((pair) => pair.position >= 4 && pair.position <= 15).sort((a, b) => b.impressions - a.impressions);
  const best = striking[0] || pairs.sort((a, b) => b.impressions - a.impressions)[0];
  const text = best ? best.query : (node.h1 || node.title);
  return (text || '').split(/\s+/).filter(Boolean).slice(0, 6).join(' ');
};

const suggestions = [];
const usedDonors = new Map();
for (const recipient of recipients) {
  const rTokens = tokensOf(recipient);
  const candidates = [];
  for (const donor of donors) {
    if (donor.path === recipient.path) continue;
    if (donor.out.has(recipient.path)) continue;
    if ((usedDonors.get(donor.path) || 0) >= 3) continue;
    const dTokens = tokensOf(donor);
    const sim = jaccard(dTokens, rTokens);
    const sameCluster = donor.cluster === recipient.cluster && recipient.cluster !== 'root';
    const shared = [...dTokens].some((token) => token.length >= 3 && rTokens.has(token));
    if (!shared && !sameCluster) continue;
    if (sim < 0.2 && !sameCluster) continue;
    const score = (0.4 + sim * 0.45 + (sameCluster ? 0.15 : 0)) * donor.prPct;
    candidates.push({ donor, sim, score });
  }
  candidates.sort((a, b) => b.score - a.score);
  for (const candidate of candidates.slice(0, 2)) {
    usedDonors.set(candidate.donor.path, (usedDonors.get(candidate.donor.path) || 0) + 1);
    suggestions.push({
      from: candidate.donor.path,
      fromTitle: candidate.donor.title,
      to: recipient.path,
      toTitle: recipient.title,
      anchor: anchorFor(recipient),
      similarity: Number(candidate.sim.toFixed(2)),
      score: Number(candidate.score.toFixed(3)),
      recipientScore: recipient.recipientScore,
      fromPrPct: Number(candidate.donor.prPct.toFixed(2)),
    });
  }
}
suggestions.sort((a, b) => b.score - a.score);

// ---------- GSC-driven suggestions (actual rankings) ----------
const imprValues = nodes.map((node) => node.gsc.impressions).filter((value) => value > 0);
const imprPct = percentile(imprValues);

const gscDonors = nodes
  .filter((node) =>
    node.gsc.impressions >= 100 &&
    node.gsc.best > 0 && node.gsc.best <= 20 &&
    node.textLength >= 1000 &&
    node.out.size >= 2 && node.out.size <= 120 &&
    !UTILITY_PATHS.has(node.path))
  .sort((a, b) => b.gsc.impressions - a.gsc.impressions);

const gscRecipients = nodes
  .filter((node) =>
    node.gsc.impressions >= 5 &&
    node.gsc.best >= 4 && node.gsc.best <= 25 &&
    node.textLength >= 500 &&
    !UTILITY_PATHS.has(node.path))
  .sort((a, b) => b.gsc.impressions - a.gsc.impressions);

const gscSuggestions = [];
const gscUsedDonors = new Map();
for (const recipient of gscRecipients) {
  const rTokens = tokensOf(recipient);
  const rSlug = slugOf(recipient);
  const candidates = [];
  for (const donor of gscDonors) {
    if (donor.path === recipient.path) continue;
    if (donor.out.has(recipient.path)) continue;
    if ((gscUsedDonors.get(donor.path) || 0) >= 3) continue;
    const dText = tokensOf(donor);
    const dSlug = slugOf(donor);
    const sharedText = [...dText].filter((token) => token.length >= 3 && rTokens.has(token));
    const sharedSlug = [...dSlug].filter((token) => rSlug.has(token));
    const sameCluster = donor.cluster === recipient.cluster && recipient.cluster !== 'root';
    const sim = jaccard(dText, rTokens);
    const slugSim = jaccard(dSlug, rSlug);
    if (!sharedText.length && !sharedSlug.length && !sameCluster) continue;
    const relevanceScore = Math.min(1, sharedText.length * 0.15 + sharedSlug.length * 0.2 + sim * 0.5 + slugSim * 0.5 + (sameCluster ? 0.1 : 0));
    const donorWeight = 0.5 + imprPct(donor.gsc.impressions) * 0.5;
    const score = relevanceScore * donorWeight * Math.log10(1 + donor.gsc.impressions);
    candidates.push({ donor, relevanceScore, score, sharedText, sharedSlug, sameCluster });
  }
  candidates.sort((a, b) => b.score - a.score);
  for (const candidate of candidates.slice(0, 2)) {
    gscUsedDonors.set(candidate.donor.path, (gscUsedDonors.get(candidate.donor.path) || 0) + 1);
    gscSuggestions.push({
      from: candidate.donor.path,
      to: recipient.path,
      anchor: anchorFor(recipient),
      donorImpressions: candidate.donor.gsc.impressions,
      donorClicks: candidate.donor.gsc.clicks,
      donorBest: Number(candidate.donor.gsc.best.toFixed(1)),
      recipientImpressions: recipient.gsc.impressions,
      recipientClicks: recipient.gsc.clicks,
      recipientBest: Number(recipient.gsc.best.toFixed(1)),
      relevance: Number(candidate.relevanceScore.toFixed(2)),
      shared: [...new Set([...candidate.sharedText, ...candidate.sharedSlug])].slice(0, 4),
      score: Number(candidate.score.toFixed(2)),
    });
  }
}
gscSuggestions.sort((a, b) => b.score - a.score);

// ---------- outputs ----------
const cleanNodes = nodes.map((node) => ({
  path: node.path,
  file: node.file,
  title: node.title,
  h1: node.h1,
  cluster: node.cluster,
  textLength: node.textLength,
  depth: node.depth === Infinity ? null : node.depth,
  inTotal: node.inTotal,
  inBody: node.inBody,
  outTotal: node.out.size,
  pr: Number(node.pr.toExponential(4)),
  prPct: Number(node.prPct.toFixed(3)),
  opp: Number(node.opp.toFixed(1)),
  oppPct: Number(node.oppPct.toFixed(3)),
  recipientScore: node.recipientScore,
  donorScore: node.donorScore,
  orphan: node.orphan,
  gsc: { ...node.gsc, best: Number((node.gsc.best || 0).toFixed(1)) },
}));

const report = {
  generatedAt: new Date().toISOString(),
  site: SITE,
  gscFile: fs.existsSync(GSC_FILE) ? path.relative(ROOT, GSC_FILE).split(path.sep).join('/') : null,
  totals: {
    htmlFiles: files.length,
    indexableNodes: nodes.length,
    noindexFiles: noindexCount,
    edges: edgeCount,
    brokenInternalLinks: brokenCount,
    encodingRiskFiles: encodingRisk,
    gscRows,
    externalHosts: [...externalHosts].sort(),
  },
  topDonors: [...nodes].sort((a, b) => b.pr - a.pr).slice(0, 50).map((node) => cleanNodes.find((n) => n.path === node.path)),
  topRecipients: recipients.map((node) => cleanNodes.find((n) => n.path === node.path)),
  orphans: nodes.filter((node) => node.orphan && node.opp > 0).sort((a, b) => b.opp - a.opp).slice(0, 50).map((node) => cleanNodes.find((n) => n.path === node.path)),
  duplicateTitles: duplicateTitles.slice(0, 20).map((group) => ({ title: group[0].title, pages: group.map((node) => node.path).slice(0, 8) })),
  cannibalization,
  broken: [...broken.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([target, count]) => ({ target, count })),
  suggestions,
  gsc: {
    donors: gscDonors.slice(0, 50).map((node) => cleanNodes.find((n) => n.path === node.path)),
    recipients: gscRecipients.slice(0, 60).map((node) => cleanNodes.find((n) => n.path === node.path)),
    suggestions: gscSuggestions,
  },
  nodes: cleanNodes,
};

fs.mkdirSync(path.dirname(OUT_JSON), { recursive: true });
fs.writeFileSync(OUT_JSON, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

const fmt = (value) => Number(value).toLocaleString('en-US');
const rowsTable = (list, mapper) => list.map((item, i) => `| ${mapper(item, i).join(' | ')} |`).join('\n');
const md = `# تقرير رسم الروابط الداخلية

آخر تحديث: ${new Date().toISOString().slice(0, 10)}

## الإجمالي

| المقياس | القيمة |
| --- | --- |
| ملفات HTML | ${fmt(report.totals.htmlFiles)} |
| صفحات قابلة للفهرسة (عُقد) | ${fmt(report.totals.indexableNodes)} |
| ملفات noindex (نسخ قديمة) | ${fmt(report.totals.noindexFiles)} |
| روابط داخلية فريدة | ${fmt(report.totals.edges)} |
| روابط داخلية مكسورة | ${fmt(report.totals.brokenInternalLinks)} |
| ملفات بترميز مشكوك | ${fmt(report.totals.encodingRiskFiles)} |
| صفوف GSC | ${fmt(report.totals.gscRows)} |

## الصفحات الأقوى فعلياً (بالظهور في Google)

| # | الصفحة | ظهور | نقرات | أفضل مركز | استعلامات 1–3 | من المتن | روابط خارجة |
| --- | --- | --- | --- | --- | --- | --- | --- |
${rowsTable(report.gsc.donors.slice(0, 25), (node, i) => [i + 1, `\`${node.path}\``, fmt(node.gsc.impressions), fmt(node.gsc.clicks), node.gsc.best, node.gsc.top3, node.inBody, node.outTotal])}

## المستفيدات (مراكز 4–25 مع ظهور حقيقي)

| # | الصفحة | ظهور | نقرات | أفضل مركز | قوة PR% | من المتن |
| --- | --- | --- | --- | --- | --- | --- |
${rowsTable(report.gsc.recipients.slice(0, 25), (node, i) => [i + 1, `\`${node.path}\``, fmt(node.gsc.impressions), fmt(node.gsc.clicks), node.gsc.best, node.prPct, node.inBody])}

## مقترحات النقل المبنية على الزيارات (أول 40)

| # | من (مانحة) | إلى (مستفيدة) | ظهور المانحة | ظهور المستفيدة | مركزها | Anchor مقترح | الصلة |
| --- | --- | --- | --- | --- | --- | --- | --- |
${rowsTable(report.gsc.suggestions.slice(0, 40), (item, i) => [i + 1, `\`${item.from}\``, `\`${item.to}\``, fmt(item.donorImpressions), fmt(item.recipientImpressions), item.recipientBest, item.anchor, item.relevance])}

## أقوى 20 صفحة حسب PageRank الداخلي (مرجعي)

| # | الصفحة | PR% | روابط داخلة | من المتن | روابط خارجة | نقرات GSC |
| --- | --- | --- | --- | --- | --- | --- |
${rowsTable(report.topDonors.slice(0, 20), (node, i) => [i + 1, `\`${node.path}\``, node.prPct, node.inTotal, node.inBody, node.outTotal, node.gsc.clicks])}

## صفحات بلا روابط داخلية من المتن (أولوية اكتشاف)

| # | الصفحة | ظهور | نقرات |
| --- | --- | --- | --- |
${rowsTable(report.orphans.slice(0, 20), (node, i) => [i + 1, `\`${node.path}\``, node.gsc.impressions, node.gsc.clicks])}

## التكرار (عناوين متطابقة)

| العنوان | الصفحات |
| --- | --- |
${rowsTable(report.duplicateTitles.slice(0, 10), (group) => [group.title.slice(0, 60), group.pages.map((p) => `\`${p}\``).join('<br>')])}

## تنازع الاستعلامات (Cannibalization)

| الاستعلام | الصفحات المتنافسة |
| --- | --- |
${rowsTable(report.cannibalization.slice(0, 10), (row) => [row.query, row.pages.map((p) => `\`${p.path}\` (${p.impressions})`).join('<br>')])}

## مقترحات مبنية على PageRank الداخلي (مرجعي)

| من | إلى | تشابه | قوة المانحة |
| --- | --- | --- | --- |
${rowsTable(report.suggestions.slice(0, 20), (item) => [`\`${item.from}\``, `\`${item.to}\``, item.similarity, item.fromPrPct])}

## ملاحظات القياس

- الترتيب الأساسي مبني على بيانات Search Console الحقيقية لآخر 28 يوماً (${report.totals.gscRows} صفاً صفحة+استعلام).
- «المانحة» = صفحة تظهر فعلاً في Google (مركز ≤ 20) ولديها محتوى كافٍ، وليست صفحة تنقل/أدوات.
- «المستفيدة» = صفحة تظهر بمركز 4–25 أي قريبة من الصفحة الأولى لكن تحتاج إشارة إضافية.
- PageRank الداخلي محسوب بوزن السياق (متن/تنقل/تذييل) ويُعرض كمرجع فقط، لأن الموقع القديم يحتوي صفحات محاور ضخمة تُشوّه الأرقام.
- الصفحات ذات noindex (${fmt(report.totals.noindexFiles)}) لا تُحسب كعقد، لكن روابطها تُطوى إلى عنوانها الأساسي.
- لا تُستخدم أرقام CTR تخمينية؛ وزن الفرصة يعتمد على الظهور والمركز الفعلي.
- هذه المرحلة للقراءة فقط: لا تعديل على أي HTML.
`;
fs.writeFileSync(OUT_MD, md, 'utf8');

console.log(`nodes=${nodes.length} edges=${edgeCount} broken=${brokenCount} gscRows=${gscRows}`);
console.log(`top donor: ${[...nodes].sort((a, b) => b.pr - a.pr)[0]?.path} pr=${([...nodes].sort((a, b) => b.pr - a.pr)[0]?.pr || 0).toExponential(3)}`);
console.log(`recipients=${recipients.length} suggestions=${suggestions.length}`);
console.log(`gsc donors=${gscDonors.length} recipients=${gscRecipients.length} suggestions=${gscSuggestions.length}`);
console.log(`wrote ${path.relative(ROOT, OUT_JSON)} and ${path.relative(ROOT, OUT_MD)}`);
