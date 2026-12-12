/* verify-external-links.mjs — حماية الموقع من الروابط الخارجية الضعيفة وهوت-لينك الصور */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', '.github', 'seo', 'scripts', 'src', 'public']);
const OWN_HOST = 'chat-iraq.com';

// مضيفات مسموح بها كروابط خارجية: هوية رسمية، مشاركة، وأدلة توثيق الملكية فقط.
const ALLOWED_ANCHOR_HOSTS = new Set([
  'facebook.com', 'x.com', 'twitter.com', 't.me', 'wa.me', 'instagram.com',
  'web.archive.org', 'rdap.org',
]);

// مضيفات منافسة/ضعيفة يجب ألا تعود إطلاقاً.
const BANNED_HOSTS = ['chat-iraq.co', 'iraqi1.net', 'imetze.com', 'iraq4net.com', 'iraqena.net', 'zagchat.net'];

// مضيفات يجوز ذكرها كنص ظاهر (بريد تواصل أو هوية رسمية) دون أن تكون رابطاً.
const TEXT_ALLOWED_HOSTS = new Set([
  'chat-iraq.com', 'gmail.com',
  'facebook.com', 'x.com', 'twitter.com', 't.me', 'wa.me', 'instagram.com',
  'web.archive.org', 'rdap.org',
]);

// مضيفات المشاركة: يجب أن تحمل rel="nofollow".
const SHARE_HOSTS = new Set(['facebook.com', 'x.com', 'twitter.com', 't.me', 'wa.me']);

const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(full); }
    else if (/\.html?$/i.test(e.name)) files.push(full);
  }
})(ROOT);

function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; }
}
function relOf(file) { return path.relative(ROOT, file).replace(/\\/g, '/'); }
function isShareUrl(href) {
  let u;
  try { u = new URL(href); } catch { return false; }
  const h = u.hostname.toLowerCase().replace(/^www\./, '');
  if (h === 'facebook.com') return u.pathname.startsWith('/sharer');
  if (h === 'twitter.com' || h === 'x.com') return u.pathname.startsWith('/intent');
  if (h === 't.me') return u.pathname.startsWith('/share');
  if (h === 'wa.me') return true;
  return false;
}

const bannedHits = new Map(BANNED_HOSTS.map((h) => [h, []]));
const unknownAnchors = [];
const malformedSelf = [];
const hotlinkedMedia = [];
const shareWithoutNofollow = [];
const badIframes = [];
const textMentions = [];
let anchors = 0;
let externalAnchors = 0;

const bannedRe = new RegExp('(?:' + BANNED_HOSTS.map((h) => h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')(?![a-z0-9])', 'gi');
const malformedRe = /chat-iraq\.com(?=[a-z0-9])/i;
const textDomainRe = /\b(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:com|net|org|chat|co|me|info|io|ly|tv|online|site|xyz|club|top|link|app|dev|iq|eg|sa|ae|kw|jo|lb|sy|ma|tn|dz|om|qa|bh|ye|ps|sd)\b/gi;
const tagRe = /<(a|img|iframe|source)\b[^>]*>/gi;
const hrefRe = /\bhref\s*=\s*["']([^"']+)["']/i;
const srcRe = /\bsrc\s*=\s*["']([^"']+)["']/i;
const srcsetRe = /\bsrcset\s*=\s*["']([^"']+)["']/i;
const relRe = /\brel\s*=\s*["']([^"']*)["']/i;

for (const file of files) {
  const html = fs.readFileSync(file, 'utf8');
  const rel = relOf(file);

  for (const m of html.matchAll(bannedRe)) {
    const key = m[0].toLowerCase();
    const list = bannedHits.get(key);
    if (list && !list.includes(rel)) list.push(rel);
  }

  if (malformedRe.test(html) && !malformedSelf.includes(rel)) malformedSelf.push(rel);

  // ذكر نصي لدومين خارجي (حتى لو لم يكن رابطاً) — يمنع تسريب أسماء مواقع منافسة.
  const visible = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z]+;|&#\d+;/gi, ' ');
  const seenText = new Set();
  for (const m of visible.matchAll(textDomainRe)) {
    const host = m[0].toLowerCase().replace(/^www\./, '');
    if (seenText.has(host) || TEXT_ALLOWED_HOSTS.has(host)) continue;
    seenText.add(host);
    textMentions.push(`${rel} -> ${host}`);
  }

  for (const t of html.matchAll(tagRe)) {
    const tagName = t[1].toLowerCase();
    const tag = t[0];

    if (tagName === 'a') {
      const h = tag.match(hrefRe);
      if (!h) continue;
      const href = h[1].trim();
      if (!/^https?:\/\//i.test(href)) continue;
      anchors += 1;
      const host = hostOf(href);
      if (!host || host === OWN_HOST) continue;
      externalAnchors += 1;
      if (!ALLOWED_ANCHOR_HOSTS.has(host)) {
        unknownAnchors.push(`${rel} -> ${host} :: ${href.slice(0, 120)}`);
      }
      if (isShareUrl(href)) {
        const relAttr = (tag.match(relRe) || [])[1] || '';
        if (!/\bnofollow\b/i.test(relAttr)) {
          shareWithoutNofollow.push(`${rel} :: ${href.slice(0, 120)}`);
        }
      }
      continue;
    }

    if (tagName === 'img' || tagName === 'source') {
      const candidates = [];
      const s = tag.match(srcRe);
      if (s) candidates.push(s[1]);
      const ss = tag.match(srcsetRe);
      if (ss) for (const part of ss[1].split(',')) candidates.push(part.trim().split(/\s+/)[0]);
      for (const url of candidates) {
        if (!/^https?:\/\//i.test(url)) continue;
        const host = hostOf(url);
        if (host && host !== OWN_HOST) hotlinkedMedia.push(`${rel} -> ${host}`);
      }
      continue;
    }

    if (tagName === 'iframe') {
      const s = tag.match(srcRe);
      if (!s || !/^https?:\/\//i.test(s[1])) continue;
      const host = hostOf(s[1]);
      if (host && host !== OWN_HOST && host !== 'facebook.com') {
        badIframes.push(`${rel} -> ${host}`);
      }
    }
  }
}

let pass = 0;
let fail = 0;
function check(ok, label) {
  if (ok) { pass += 1; console.log('PASS ', label); }
  else { fail += 1; console.log('FAIL ', label); }
}

for (const host of BANNED_HOSTS) {
  const hits = bannedHits.get(host);
  check(hits.length === 0, `لا مضيف محظور: ${host}${hits.length ? ` (${hits.length} ملف: ${hits.slice(0, 5).join(', ')}${hits.length > 5 ? '…' : ''})` : ''}`);
}
check(unknownAnchors.length === 0, `كل الروابط الخارجية ضمن القائمة المسموحة (${unknownAnchors.length ? unknownAnchors.slice(0, 3).join(' | ') : '0 مخالف'})`);
check(malformedSelf.length === 0, `لا روابط ذاتية مشوّهة مثل chat-iraq.comxyz (${malformedSelf.slice(0, 5).join(', ') || '0'})`);
check(hotlinkedMedia.length === 0, `لا صور/وسائط مستضافة من نطاق خارجي (${hotlinkedMedia.slice(0, 3).join(' | ') || '0'})`);
check(shareWithoutNofollow.length === 0, `روابط المشاركة كلها nofollow (${shareWithoutNofollow.slice(0, 3).join(' | ') || '0'})`);
check(badIframes.length === 0, `لا إطارات خارجية غير مسموحة (${badIframes.slice(0, 3).join(' | ') || '0'})`);
check(textMentions.length === 0, `لا ذكر نصي لدومين خارجي غير مسموح (${textMentions.slice(0, 5).join(' | ') || '0'})`);

console.log(`\nScanned ${files.length} HTML files, ${anchors} absolute anchors (${externalAnchors} external).`);
console.log(`EXTERNAL LINK CHECKS: ${pass} PASS, ${fail} FAIL`);
if (fail) {
  if (unknownAnchors.length) {
    console.log('\nUnknown external anchor hosts:');
    for (const line of unknownAnchors.slice(0, 50)) console.log('  ' + line);
  }
  process.exitCode = 1;
}
