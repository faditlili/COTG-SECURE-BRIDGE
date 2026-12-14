# COTG Secure Bridge

جسر قراءة آمن يربط ChatGPT ببيئة CodeOnTheGo عبر Cloudflare Worker وD1 وتطبيق Android مستقل.

## الحالة
- تطبيق Android أولي في `android/` يتيح اختيار مجلد عبر Storage Access Framework.
- عميل Android يقرن الجهاز ويستقبل طلبات قراءة محدودة فقط.
- Worker يقدم MCP عبر `/mcp` مع OAuth 2.1 باستخدام حزمة Cloudflare الرسمية `@cloudflare/workers-oauth-provider`.
- تسجيل عميل ChatGPT عبر CIMD مفعّل، مع PKCE وموارد OAuth discovery.
- موافقة مالك الجسر مطلوبة لكل تفويض، باستخدام سر مستقل `MCP_OWNER_CODE`.
- لا يوجد نشر Cloudflare جديد أو إنشاء KV namespace في هذه المرحلة.
- لم يُبن APK ولم يكتمل اختبار تكامل ChatGPT ↔ Worker ↔ Android.

## توجيه الطلبات إلى الأجهزة
- يجب اختيار `device_id` صراحةً من نتيجة `bridge_list_devices` قبل طلب قراءة أو عرض مجلد.
- تُربط الأوامر ونتائجها بمعرف الجهاز نفسه؛ لا يوجد اختيار تلقائي لأحدث جهاز نشط.

## الحدود الأمنية
- قراءة فقط: list_dir وread_file.
- لا Shell ولا Git ولا Gradle ولا تنفيذ اختبارات عن بعد.
- لا كتابة أو حذف أو تغيير ملفات.
- المجلد الوحيد المسموح هو الذي يختاره المستخدم داخل تطبيق Android.
- المسارات المخفية وملفات الأسرار ومجلدات البناء والمستودع الداخلي محظورة.
- القراءة النصية القصوى 16 KiB لكل ملف.
- رمز OAuth وبيانات الجهاز منفصلة؛ لا تضع الأسرار في Git أو المحادثة.

## إعداد OAuth قبل أي نشر
1. أنشئ KV namespace مخصصاً لـ OAuth باستخدام `npx wrangler kv namespace create OAUTH_KV`.
2. ضع المعرف الحقيقي في `wrangler.toml` بدلاً من قيمة الصفر المؤقتة.
3. اضبط `MCP_OWNER_CODE` كسر Cloudflare منفصل عن `PAIRING_CODE` باستخدام `npx wrangler secret put MCP_OWNER_CODE`؛ أدخل قيمة عشوائية طويلة لا تقل عن 32 محرفاً في المطالبة التفاعلية فقط.
4. ثبّت الاعتماديات وشغّل الاختبارات.
5. نفّذ اختباراً على Worker منفصل/بيئة اختبار قبل أي نشر إلى Worker الإنتاج.

راجع `MCP_SETUP_AR.md` و`SECURITY_MODEL_AR.md` قبل النشر.
