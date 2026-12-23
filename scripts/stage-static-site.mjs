import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.join(root, 'dist');
const dryRun = process.argv.includes('--dry-run');
const excludedDirectories = new Set([
  '.git', '.github', 'node_modules', 'src', 'public', 'scripts', 'seo', 'admin', 'data', 'dist',
]);
const excludedFiles = new Set([
  'dnd.txt', 'package.json', 'package-lock.json', 'vite.config.js', 'tailwind.config.js',
  'postcss.config.js', '.gitignore', 'README.md',
]);
// ملفات HTML/HTM قديمة في الجذر (نسخ legacy) تُبقى في المستودع لكن لا تُنشر.
// الصفحات الحية منشورة كمجلدات /slug/index.html. نستثني فقط index.html و404.html.
// Legacy root HTML/HTM files used to be indexable. Do NOT publish them as duplicate content,
// but do NOT turn them into 404 either (that drops accumulated Google signals).
// Instead we emit a lightweight redirect stub that points to the clean /slug/ URL.
const isLegacyRootHtml = (source, entry) =>
  entry.isFile() &&
  path.dirname(source) === root &&
  /^.+\.html?$/i.test(entry.name) &&
  !['index.html', '404.html'].includes(entry.name.toLowerCase());

const isHtmFile = (entry) => entry.isFile() && /\.htm$/i.test(entry.name);

let copied = 0;
let bytes = 0;
let skipped = 0;
let redirected = 0;

function cleanTargetForLegacy(entryName) {
  const base = entryName.replace(/\.html?$/i, '').replace(/\.htm$/i, '');
  return { base, urlPath: `/${base}/` };
}

function makeRedirectStub(targetUrl) {
  const safe = targetUrl.replace(/"/g, '&quot;');
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, follow">
  <link rel="canonical" href="https://chat-iraq.com${safe}">
  <meta http-equiv="refresh" content="0; url=${safe}">
  <title>تحويل الصفحة</title>
  <script>(function(){var u=${JSON.stringify(targetUrl)} + location.search + location.hash; location.replace(u);})();</script>
</head>
<body>
  <p>تم نقل هذه الصفحة إلى <a href="${safe}">${safe}</a>.</p>
</body>
</html>
`;
}

const SLASH_NORMALIZER = "<script>(function(){var p=location.pathname;if(!p)return;var q=location.search+location.hash;if(/\\/index\\.html?$/i.test(p)){location.replace(p.replace(/\\/index\\.html?$/i,'/')+q);return;}if(p!=='/'&&!p.endsWith('/')&&!/\\.[a-z0-9]+$/i.test(p)){location.replace(p+'/'+q);}})();</script>";

function normalizeHtmlForPublish(source, content) {
  let out = content;
  // Normalize legacy /index.html canonical/link targets to clean trailing-slash URLs.
  out = out.replace(/(https:\/\/chat-iraq\.com(?:\/[a-zA-Z0-9._~!$&'()*+,;=:@%-]+)*)\/index\.html(?=["'#?])/g, '$1/');
  // Inject normalizer once: /dir/index.html -> /dir/ and /dir -> /dir/
  if (out.includes('</head>') && !out.includes('/index\\.html?$/i.test(p)')) {
    out = out.replace('</head>', SLASH_NORMALIZER + '\n</head>');
  }
  return out;
}

function walk(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const source = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      if (excludedDirectories.has(entry.name)) {
        skipped += 1;
        continue;
      }
      const destination = path.join(target, path.relative(root, source));
      if (!dryRun) {
        fs.mkdirSync(destination, { recursive: true });
      }
      walk(source);
      continue;
    }

    if (!entry.isFile() || excludedFiles.has(entry.name) || /^session-ses_.*\.md$/i.test(entry.name)) {
      skipped += 1;
      continue;
    }

    // Emit a redirect stub for legacy root .html/.htm URLs so Google can pass signals to the clean /slug/.
    if (isLegacyRootHtml(source, entry) || (isHtmFile(entry) && path.dirname(source) === root)) {
      const { urlPath } = cleanTargetForLegacy(entry.name);
      const destination = path.join(target, path.relative(root, source));
      const content = makeRedirectStub(urlPath);
      if (!dryRun) {
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        fs.writeFileSync(destination, content, 'utf8');
      }
      redirected += 1;
      bytes += Buffer.byteLength(content, 'utf8');
      continue;
    }

    // Skip non-root .htm files (none expected in publish set, but keep safe).
    if (isHtmFile(entry)) {
      skipped += 1;
      continue;
    }

    const destination = path.join(target, path.relative(root, source));
    if (!dryRun) {
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      if (/.html?$/i.test(entry.name)) {
        const raw = fs.readFileSync(source, 'utf8');
        const normalized = normalizeHtmlForPublish(source, raw);
        fs.writeFileSync(destination, normalized, 'utf8');
        bytes += Buffer.byteLength(normalized, 'utf8');
      } else {
        fs.copyFileSync(source, destination);
        bytes += fs.statSync(source).size;
      }
    } else {
      bytes += fs.statSync(source).size;
    }
    copied += 1;
  }
}

if (!dryRun) {
  fs.mkdirSync(target, { recursive: true });
}
walk(root);

console.log(`Staged ${copied} files + ${redirected} legacy redirects (${(bytes / 1048576).toFixed(1)} MB)${dryRun ? ' [dry-run]' : ''}; skipped ${skipped} dev entries.`);
