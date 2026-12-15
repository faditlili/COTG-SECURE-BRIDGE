# جاهزية Cloudflare — COTG Secure Bridge

آخر مراجعة: 15 ديسمبر 2026

## الإعداد المطلوب في المصدر

- Worker: `cotg-secure-bridge`
- D1 binding: `DB` إلى `cotg-command-queue`
- KV binding: `OAUTH_KV` إلى namespace مخصص لمكتبة `@cloudflare/workers-oauth-provider@1.4.2`
- Worker secrets: `PAIRING_CODE` و`MCP_OWNER_CODE` منفصلان، وكل منهما 32 محرفاً على الأقل.
- Compatibility flag: `global_fetch_strictly_public` مطلوب عند تفعيل CIMD.
- OAuth scope: `requiredScopes: ["bridge:read"]` للإعلان عن الحد الأدنى، مع تحقق تطبيقي مستقل من `ctx.auth.scope` في كل طلب MCP.

## الحالة الحية التي تم التحقق منها

- Worker: `cotg-secure-bridge`.
- D1 binding `DB` ما زال مرتبطاً بقاعدة الإنتاج الحالية.
- تم إنشاء KV namespace باسم `cotg-secure-bridge-oauth` وربطها باسم `OAUTH_KV`.
- معرف KV: `23c57b7dddd3458c9c05870cd935462a`.
- الأسرار `PAIRING_CODE` و`MCP_OWNER_CODE` موجودة كـ Worker secrets منفصلة. لا تُقرأ قيم الأسرار من API.
- تم تدوير `PAIRING_CODE` إلى قيمة عشوائية جديدة؛ الأجهزة المقترنة سابقاً لا تتأثر لأن رموزها وبصماتها محفوظة في D1.
- تم ضبط `global_fetch_strictly_public` في الإعداد الحي.
- تم تفعيل Workers Observability مع invocation logs، دون persistence، وtraces بعينة 10% دون persistence.
- إعدادات الموارد الحية أصبحت متوافقة مع متطلبات الربط الأساسية لمصدر `main`.
- **الكود المنشور ما زال الإصدار القديم**: تنزيل Worker الحي بعد تحديث الإعدادات أظهر واجهة الاقتران القديمة، دون OAuthProvider أو مسارات `/authorize` و`/mcp`. التغييرات الأخيرة أنشأت إصدارات إعدادات/أسرار، ولم تنشر مصدر GitHub الحالي.
- قاعدة D1 الإنتاجية: migrations `0002` إلى `0006` سبق تطبيقها والتحقق من الجداول والأعمدة. لا تعِد تشغيلها.

## ما تبقى قبل اعتبار الخدمة محدثة

1. بناء مصدر `main` بواسطة Wrangler 4.115.0 أو أحدث إصدار متوافق تم اختباره، مع تثبيت الاعتماديات.
2. تشغيل `npm test` ثم `wrangler deploy --dry-run` والتحقق من الحزمة.
3. نشر الحزمة المجمعة إلى Worker الإنتاج بعد نجاح الاختبارات.
4. التحقق من `/health` وOAuth discovery وCIMD وPKCE وتدفق موافقة المالك وإصدار/تجديد الرموز وMCP `bridge:read`.
5. عدم إعادة تشغيل ترحيلات D1 الإنتاجية؛ المخطط المطلوب موجود بالفعل.

## حدود هذه الجولة

تم إنشاء KV وربطها، وضبط السرّين، ومزامنة إعدادات compatibility وobservability. لم تُغيّر بيانات D1 ولم تُشغّل أي ترحيلات. لم يُنشر كود OAuth/MCP الجديد، لأن رفع `worker.js` مباشرةً دون bundling لاعتماد npm `@cloudflare/workers-oauth-provider` قد ينتج Worker غير قابل للتشغيل. لا توجد في الحساب حالياً إعدادات Cloudflare Builds مرتبطة بهذا المستودع، ولا يوجد Build Token جاهز. يلزم تنفيذ بناء موثوق قبل نشر الكود.
