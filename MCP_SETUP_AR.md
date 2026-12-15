# إعداد ربط ChatGPT عبر MCP

## نقطة MCP
العنوان بعد نشر إصدار Worker الحالي واجتياز اختبار OAuth:
`https://cotg-secure-bridge.cotg-secure-bridge.workers.dev/mcp`

الـ Worker يستخدم حزمة Cloudflare الرسمية `@cloudflare/workers-oauth-provider@1.4.2` لتوفير:
- OAuth authorization code مع PKCE S256.
- protected resource metadata وauthorization server metadata.
- CIMD client registration.
- access/refresh tokens وتخزيناً محمياً في KV.
- التحقق من Bearer token وaudience قبل استدعاء أدوات MCP.
- يعلن `requiredScopes: ["bridge:read"]` الحد الأدنى المطلوب؛ ويتحقق Worker صراحةً من `ctx.auth.scope` في كل طلب MCP ويرفض النطاق المفقود بـ `403 insufficient_scope`.

## ترحيلات قاعدة البيانات

سبق تطبيق ترحيلات D1 `0002` إلى `0006` على قاعدة الإنتاج والتحقق من الجداول والأعمدة. **لا تعِد تشغيلها على الإنتاج.** استخدم قاعدة D1 اختبارية منفصلة لأي اختبار أو ترحيل مستقبلي.

## حالة Cloudflare الحية — 15 ديسمبر 2026

- Worker: `cotg-secure-bridge`.
- D1 binding: `DB`، يشير إلى قاعدة الإنتاج الحالية.
- KV binding: `OAUTH_KV`، namespace مخصص باسم `cotg-secure-bridge-oauth`.
- KV namespace ID: `23c57b7dddd3458c9c05870cd935462a`.
- Worker secrets: `PAIRING_CODE` و`MCP_OWNER_CODE` موجودان كسرّين منفصلين. لا تُقرأ القيم من Cloudflare API.
- تم تدوير `PAIRING_CODE` إلى قيمة عشوائية جديدة؛ استخدم القيمة الجديدة المرفقة في محادثة المالك عند اقتران جهاز إضافي. الأجهزة المقترنة مسبقاً لا تتأثر.
- compatibility flag `global_fetch_strictly_public` مضبوط في الإعداد الحي.
- Workers Observability مفعّل؛ logs وtraces غير محفوظة بشكل دائم، وعينة traces تبلغ 10%.
- **مصدر Worker المنشور ما زال قديماً ولا يحتوي OAuthProvider أو `/authorize` أو `/mcp`.** تحديث الإعدادات والأسرار أنشأ نسخ إعدادات جديدة، لكنه لم ينشر مصدر GitHub الحالي.

## ما تبقى قبل الاتصال

1. بناء Worker من مصدر `main` باستخدام Wrangler، مع تثبيت الاعتماديات.
2. تشغيل `npm test` والتحقق من `wrangler deploy --dry-run`.
3. نشر الحزمة المجمعة إلى Worker بعد نجاح الفحوصات.
4. اختبار `/health` وOAuth discovery وCIMD وPKCE وموافقة المالك وrefresh/revocation.
5. اختبار MCP: قائمة الأدوات، النطاق الدقيق `bridge:read`، ورفض الرمز ذي النطاق غير الكافي.
6. اختبار الاقتران وتدفق القراءة على جهاز اختبار قبل الاعتماد التشغيلي.

لا يوجد حالياً Cloudflare Builds configuration مرتبط بالمستودع، ولا Build Token متاح. لم أفعّل بناءً تلقائياً على كل commit؛ لأن ذلك سيغير سياسة النشر المستقبلية للمستودع.

## موافقة المالك

صفحة `/authorize` تعرض اسم العميل ونطاق القراءة وتطلب رمز المالك. تُخزّن حالة الموافقة nonce عشوائياً أحادي الاستخدام لمدة خمس دقائق. تُحد محاولات رمز المالك ورمز اقتران الجهاز إلى خمس محاولات لكل عنوان IP في نافذة 15 دقيقة عبر upsert ذري في D1، مع حفظ بصمة عنوان IP فقط. لا يتم قبول أي تفويض تلقائياً.

## اختيار الجهاز

- ابدأ دائماً بـ `bridge_list_devices` للحصول على `device_id` للأجهزة المقترنة النشطة.
- أرسل `device_id` صراحةً مع `bridge_queue_list_dir` و`bridge_queue_read_file`.
- استخدم `device_id` نفسه مع `bridge_get_command_result`.
- لا يختار Worker الجهاز الأحدث تلقائياً.

## أدوات MCP المتاحة

- `bridge_list_devices`
- `bridge_queue_list_dir`
- `bridge_queue_read_file`
- `bridge_get_command_result`

كل الأدوات معلّمة للقراءة فقط وتتطلب `bridge:read`. لا توجد أدوات كتابة أو حذف أو Shell.

## عميل إضافة CodeOnTheGo

عند اقتران الإضافة باسم `CodeOnTheGo IDE Plugin`، فإن طلبات القراءة تُنفذ من ملفات المحرر المفتوحة فقط. أداة عرض المجلدات تعرض الملفات المفتوحة ومساراتها الفرعية المستنتجة، ولا تقرأ محتويات المجلدات على القرص. عميل Android/SAF يظل مساراً منفصلاً ويقرأ ضمن شجرة المستندات التي اختارها المستخدم.
