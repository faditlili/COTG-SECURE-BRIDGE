# COTG Secure Bridge

جسر قراءة آمن يربط ChatGPT ببيئة CodeOnTheGo عبر Cloudflare Worker وD1، مع تطبيق Android مستقل وإضافة IDE منفصلة.

## الحالة
- تطبيق Android أولي في `android/` يتيح اختيار مجلد عبر Storage Access Framework.
- عميل Android/SAF يقرن الجهاز ويعالج طلب قراءة يدوية واحدة من المجلد المختار.
- إضافة CodeOnTheGo لها هوية مستقلة واتصال HTTPS صادر، وتقرأ الملفات المفتوحة في محرر IDE فقط.
- Worker يقدم MCP عبر `/mcp` مع OAuth 2.1 باستخدام حزمة Cloudflare الرسمية `@cloudflare/workers-oauth-provider`.
- تسجيل عميل ChatGPT عبر CIMD مفعّل، مع PKCE وموارد OAuth discovery.
- موافقة مالك الجسر مطلوبة لكل تفويض، باستخدام سر مستقل `MCP_OWNER_CODE`.
- `requiredScopes: ["bridge:read"]` يعلن نطاق الوصول الأساسي للعميل؛ وبشكل مستقل، يتحقق معالج MCP من `ctx.auth.scope` الموثّق عند كل طلب، ويرفض أي رمز لا يحمل النطاق الدقيق بـ `403 insufficient_scope`.
- Nonce الموافقة قصير العمر؛ تحفظ D1 بصمته فقط ويُستهلك بتحديث شرطي ذري مرة واحدة.
- Nonce موافقة المالك المؤقت يُخزّن في D1، بينما مكتبة OAuth الرسمية تستخدم KV مستقلاً باسم `OAUTH_KV` لتخزين تسجيلات العملاء والتفويضات والرموز.
- تم إنشاء وربط KV الإنتاجية وضبط `PAIRING_CODE` و`MCP_OWNER_CODE` كسرّين منفصلين. لا توجد قيم أسرار في المستودع.
- تم ضبط compatibility flag وWorkers Observability في إعداد Worker الحي.
- **الكود المنشور على Cloudflare ما زال أقدم من مصدر GitHub الحالي**؛ لم يتم بعد نشر Worker الذي يحتوي OAuth/MCP. راجع `CLOUDFLARE_READINESS_AR.md`.
- لم يتوفر إثبات بناء APK/CGP أو اختبار تكامل كامل ChatGPT ↔ Worker ↔ Android.

## الاقتران المستقل لكل جهاز

- يصدر `POST /pairing-ticket` تذكرة عشوائية قصيرة الصلاحية (10 دقائق) بعد التحقق من `PAIRING_CODE`.
- يخزن Worker بصمة SHA-256 للتذكرة فقط؛ لا تُخزن قيمة التذكرة نفسها ولا رمز المالك في D1.
- يستهلك `POST /pair` التذكرة مرة واحدة بعملية تحديث ذرية، ثم ينشئ هوية ورمز جهاز مستقلين.
- يستخدم تطبيق Android والإضافة تذكرتين منفصلتين؛ لا يستهلك أحدهما تذكرة الآخر.
- يتطلب إصدار Worker الجديد تطبيق الترحيلات `migrations/0002_pairing_tickets.sql` إلى `migrations/0006_oauth_consents.sql` على قاعدة اختبار أولاً.
- سبق تطبيق الترحيلات `0002` إلى `0006` على D1 الإنتاجية والتحقق من الجداول والأعمدة؛ لا تعِد تطبيقها.
- Worker الإنتاج ما زال أقدم من مصدر `main`؛ اختبر إصدار المصدر على بيئة منفصلة قبل أي نشر إنتاجي.

## توجيه الطلبات إلى الأجهزة

- يجب اختيار `device_id` صراحةً من نتيجة `bridge_list_devices` قبل طلب قراءة أو عرض مجلد.
- تُربط الأوامر ونتائجها بمعرف الجهاز نفسه؛ لا يوجد اختيار تلقائي لأحدث جهاز نشط.

## الحدود الأمنية

- قراءة فقط: list_dir وread_file.
- جميع طلبات MCP، بما فيها `initialize` و`tools/list` و`tools/call`، تمر أولاً بفحص نطاق `bridge:read` من سياق OAuth الموثّق.
- لا Shell ولا Git ولا Gradle ولا تنفيذ اختبارات عن بعد.
- لا كتابة أو حذف أو تغيير ملفات.
- عميل SAF يقتصر على المجلد الذي يختاره المستخدم؛ إضافة IDE تقتصر على الملفات المفتوحة داخل المحرر.
- المسارات المخفية وملفات الأسرار ومجلدات البناء والمستودع الداخلي محظورة.
- القراءة النصية القصوى 16 KiB لكل ملف.
- رمز OAuth وبيانات الجهاز منفصلة؛ لا تضع الأسرار في Git أو ملفات المشروع.

## عزل عناوين Worker بين Debug وRelease

- لم يعد عنوان Worker مثبتاً داخل كود Android أو الإضافة؛ كلاهما يقرأ `BuildConfig.WORKER_ORIGIN`.
- عنوان Debug الافتراضي هو `https://cotg-secure-bridge-test.invalid`، وهو نطاق محجوز لا يحل إلى خدمة فعلية. هذا يمنع اتصال نسخة الاختبار بالإنتاج عند نسيان الإعداد.
- يمكن تمرير عنوان Worker اختباري بعد إنشاء بيئة اختبار مستقلة باستخدام `COTG_DEBUG_WORKER_ORIGIN` كخاصية Gradle.
- عنوان Release الافتراضي أيضاً `.invalid`. يجب تمرير `COTG_RELEASE_WORKER_ORIGIN` صراحةً عند إعداد إصدار معتمد.
- يرفض Gradle عنوان الإنتاج المعروف في Debug، ويتحقق من أن العنوان HTTPS origin دون مسار أو بيانات اعتماد أو query أو fragment.
- لا تضبط عنوان اختبار قبل إنشاء Worker اختباري مربوط بقاعدة D1 وKV اختباريتين منفصلتين.

**قيد متبقٍ:** مصدر `worker.js` ما زال يعرّف OAuth issuer/resource origin ثابتاً للإنتاج. لذلك لا تعتبر OAuth/MCP قابلاً للاختبار على Worker منفصل حتى يصبح هذا الإعداد خاصاً بالبيئة. كما أن `wrangler.toml` الحالي يشير إلى موارد الإنتاج؛ لا تستخدمه للنشر أو لاختبارات التكامل.

## إعداد Cloudflare

راجع `MCP_SETUP_AR.md` و`SECURITY_MODEL_AR.md` و`CLOUDFLARE_READINESS_AR.md`. إعداد الإنتاج الحالي يحتوي D1 وKV والسرّين وإعدادات compatibility وobservability، لكن مصدر OAuth/MCP الجديد لم يُنشر بعد. لا تعِد تطبيق migrations `0002`–`0006` على D1 الإنتاجية.


## بيئة الاختبار المعزولة على Cloudflare

تم إنشاء موارد اختبار مستقلة عن الإنتاج:
- Worker: `cotg-secure-bridge-staging`
- D1: `cotg-secure-bridge-staging`
- KV: `cotg-secure-bridge-staging-oauth`

ملفا الإعداد والمصدر هما `wrangler.staging.toml` و`worker.staging.js`. هذا Worker مخصص لاختبار واجهات الجهاز فقط، ولا يحتوي OAuth أو MCP؛ لذلك يعلن مسار الصحة `mcp: false`. لا تعتبر هذه البيئة اختباراً كاملاً لاتصال ChatGPT عبر OAuth/MCP.

إعداد Debug في Android يتجه افتراضياً إلى Worker الاختبار، بينما يبقى Release على عنوان غير قابل للحل حتى تمرير عنوان معتمد صراحةً. قبل اختبار الاقتران يجب إضافة سر جديد مستقل باسم `PAIRING_CODE` إلى Worker الاختبار من لوحة Cloudflare. لا تنسخ سر الإنتاج ولا ترسل قيمة السر في GitHub أو المحادثة.
