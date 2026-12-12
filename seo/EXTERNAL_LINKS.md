# الروابط الخارجية — السياسة والتنظيف

آخر تحديث: 2026-12-12

## الهدف

منع أي رابط خارجي يضعف الموقع أو يوجّه الزائر/الزاحف إلى موقع دردشة منافس، مع الإبقاء على ما يخدم الهوية أو المشاركة أو التوثيق.

## مضيفات أُزيلت بالكامل

| المضيف | أين كان | الإجراء |
| --- | --- | --- |
| `chat-iraq.co` | 11 صفحة غرف (`alnrjs`, `alsqwr`, `ayw`, …) | حذف رابط «شات ريم» المكرر؛ الصفحة الداخلية `/mrym/` موجودة أصلاً |
| `iraqi1.net` | `chat/index.htm` و`kaz/index.html` | حذف الرابط من حقوق النشر ومن قائمة الروابط |
| `imetze.com` | `kaz/index.html` | حذف «الوادي لخدمات السيو» |
| `iraq4net.com` | `kaz/index.html` | حذف «عراق فور نت» |
| `iraqena.net` | `kaz/index.html` | حذف «منتديات عراقنا» |
| `zagchat.net` | `baghdad/index.html` (رسالة دردشة قديمة) | استُبدل الذكر النصي بـ`chat-iraq.com` |

## إصلاحات مرافقة

- `news/index.html`: استُبدلت 33 صورة مستضافة من `bbc.co.uk` و`skynewsarabia.com` و`alsumaria.tv` بصور محلية من `news/img/` (منع الهوت-لينك والاعتماد على نطاقات خارجية).
- `zwar/index.html`: إصلاح `https://chat-iraq.comzwar/` ← `https://chat-iraq.com/zwar/`، وحذف شظية `href` يتيمة في `<head>`.
- `design-system/index.html`: حذف شظيتَي `content`/`href` يتيمتين في `<head>`.

## مضيفات أُبقيت عن قصد

- `facebook.com`, `x.com`, `twitter.com`, `t.me`, `wa.me`, `instagram.com`: هوية رسمية و`sameAs` وأزرار مشاركة (`rel="nofollow"`).
- `web.archive.org`, `rdap.org`: أدلة توثيق ملكية النطاق في `/brand/`.
- `cdn.ampproject.org`: runtime إلزامي لصفحات AMP.
- `fonts.googleapis.com`, `stackpath.bootstrapcdn.com`, `cdnjs.cloudflare.com`, `code.jquery.com`: موارد CSS/JS لصفحات `news/` القديمة، وليست روابط تنقّل.

## الفاحص

```bash
node scripts/verify-external-links.mjs
```

يفشل عند:

1. ظهور أي مضيف محظور من القائمة أعلاه.
2. رابط `<a href>` خارجي خارج القائمة المسموحة.
3. رابط ذاتي مشوّه مثل `chat-iraq.comxyz`.
4. صورة/وسيط `<img>`/`<source>` من نطاق خارجي.
5. رابط مشاركة بلا `rel="nofollow"`.
6. `<iframe>` خارجي غير مسموح.
7. ذكر نصي ظاهر لدومين خارجي غير مسموح (حتى لو لم يكن رابطاً)، مثل اسم موقع منافس داخل رسالة قديمة.

مضاف إلى `npm run check` بعد فحصي العراق ودُرر.
