# إعداد ربط ChatGPT عبر MCP

## نقطة MCP
العنوان بعد اكتمال إعداد OAuth والنشر:
`https://cotg-secure-bridge.cotg-secure-bridge.workers.dev/mcp`

الـ Worker يستخدم حزمة Cloudflare الرسمية `@cloudflare/workers-oauth-provider@1.4.2` لتوفير:
- OAuth authorization code مع PKCE S256.
- protected resource metadata وauthorization server metadata.
- CIMD client registration.
- access/refresh tokens وتخزيناً محمياً في KV.
- التحقق من Bearer token وaudience قبل استدعاء أدوات MCP.

## ترحيلات قاعدة البيانات

قبل تشغيل إصدار Worker الحالي في بيئة اختبار، طبّق ترحيلات D1 بالترتيب:
1. `migrations/0002_pairing_tickets.sql` لإصدار تذاكر اقتران مستقلة.
2. `migrations/0003_command_leases.sql` لإضافة lease tokens وتجديد الحجز.
3. `migrations/0004_oauth_attempts.sql` لتخزين عداد محاولات رمز المالك ذرياً.
4. `migrations/0005_pairing_attempts.sql` لتحديد محاولات رمز اقتران الأجهزة.

يجب اختبار هذه الترحيلات على D1 اختبارية أولاً. لا تطبقها على D1 الإنتاجية ولا تنشر Worker الإنتاج دون موافقة منفصلة. عند الانتقال من إصدار قديم، اترك المهام الجارية تنتهي قبل التبديل؛ الترحيل الثالث لا يعيد تسليم الحجوزات القديمة فوراً.

## إعدادات مطلوبة قبل النشر
1. أنشئ KV namespace مخصصاً عبر `npx wrangler kv namespace create OAUTH_KV`، ثم ضع ID الحقيقي في `wrangler.toml` مكان قيمة الصفر المؤقتة. لا تستخدم namespace عشوائياً مشتركاً.
2. أنشئ سر `PAIRING_CODE` عشوائياً بطول 32 محرفاً أو أكثر، وسر `MCP_OWNER_CODE` مستقلاً عنه بالطول نفسه أو أكثر. يرفض Worker قيم الاقتران الأقصر. اضبطهما كلّاً على حدة باستخدام `npx wrangler secret put PAIRING_CODE` و`npx wrangler secret put MCP_OWNER_CODE`، وأدخل القيم في المطالبات التفاعلية فقط.
3. لا تضع السر في ملفات المشروع أو Git أو رسائل المحادثة.
4. شغّل `npm install` ثم `npm test`.
5. اختبر Worker في بيئة اختبار منفصلة، بما فيها discovery وCIMD وPKCE ورفض السر الخاطئ وتدوير refresh tokens، قبل النشر.

## موافقة المالك
صفحة `/authorize` تعرض اسم العميل ونطاق القراءة وتطلب رمز المالك. تُخزّن حالة الموافقة nonce عشوائياً أحادي الاستخدام لمدة خمس دقائق. تُحد محاولات رمز المالك ورمز اقتران الجهاز إلى خمس محاولات لكل عنوان IP في نافذة 15 دقيقة عبر upsert ذري في D1، مع حفظ بصمة عنوان IP فقط. لا يتم قبول أي تفويض تلقائياً.


### اختيار الجهاز
- ابدأ دائماً بـ `bridge_list_devices` للحصول على `device_id` للأجهزة المقترنة النشطة.
- أرسل `device_id` صراحةً مع `bridge_queue_list_dir` و`bridge_queue_read_file`.
- استخدم `device_id` نفسه مع `bridge_get_command_result`؛ لا يُسمح بجلب نتيجة أمر تابع لجهاز آخر.
- لا يختار Worker الجهاز الأحدث تلقائياً؛ هذا يمنع توجيه الطلب إلى هاتف غير مقصود عند وجود أكثر من جهاز.

## أدوات MCP المتاحة
- `bridge_list_devices`
- `bridge_queue_list_dir`
- `bridge_queue_read_file`
- `bridge_get_command_result`

كل الأدوات معلّمة للقراءة فقط وتتطلب `bridge:read`. لا توجد أدوات كتابة أو حذف أو Shell.

تُرفض المسارات المخفية ومجلدات البناء والاعتماديات وملفات المفاتيح والاعتمادات المعروفة. تطبيق Android يرفض أيضاً الملفات ذات UTF-8 غير الصالح وبعض أنماط المفاتيح الخاصة والرموز المعروفة. هذه مرشحات دفاعية وليست بديلاً عن عدم وضع أسرار حقيقية داخل مجلد المشروع.

## اتصال ChatGPT
بعد تجهيز KV والسر ونشر Worker بإذن صريح:
- أضف خادم MCP مخصصاً في واجهة ChatGPT على الويب.
- استخدم عنوان `/mcp`.
- اختر OAuth/CIMD عندما يعرضه معالج الإعداد.
- أكمل الموافقة من صفحة Worker عبر HTTPS.
- ثبّت التطبيق واختبر أداة عرض الأجهزة ثم طلب قراءة ملف غير حساس.

لا يكفي وجود endpoint أو نجاح discovery لإثبات أن الاتصال يعمل؛ يجب اختبار التدفق الكامل.


## عميل إضافة CodeOnTheGo

عند اقتران الإضافة باسم `CodeOnTheGo IDE Plugin`، فإن طلبات القراءة تُنفذ من ملفات المحرر المفتوحة فقط. أداة عرض المجلدات تعرض الملفات المفتوحة ومساراتها الفرعية المستنتجة، ولا تقرأ محتويات المجلدات على القرص. عميل Android/SAF القديم يظل مساراً منفصلاً ويقرأ ضمن شجرة المستندات التي اختارها المستخدم.


# جاهزية Cloudflare — COTG Secure Bridge

## المعمارية المطلوبة حالياً
- Worker: `cotg-secure-bridge`
- D1 binding: `DB`
- Worker secrets: `PAIRING_CODE` و`MCP_OWNER_CODE`
- KV: غير مطلوب؛ رموز موافقة OAuth المؤقتة تحفظ في D1 وتُستهلك بتحديث ذري.

## الحالة المرصودة في حساب Cloudflare وقت المراجعة
- Worker المنشور يملك D1 binding وPAIRING_CODE فقط.
- MCP_OWNER_CODE غير ظاهر ضمن أسماء الأسرار.
- قاعدة D1 الحالية تحتوي الجداول القديمة: devices وcommands وpairing_state، ولا تحتوي الترحيلات 0002–0006.
- لذلك OAuth غير جاهز، والكود الحالي لا يجوز نشره على قاعدة الإنتاج قبل ترحيلها.

## خطوات الإعداد الآمن
1. أنشئ قاعدة D1 اختبارية منفصلة عن `cotg-command-queue`.
2. اربط Worker اختبارياً بـ D1 الاختبارية عبر binding اسمه `DB`.
3. نفّذ الترحيلات بالترتيب: 0002, 0003, 0004, 0005, 0006.
4. تحقق من وجود pairing_tickets وoauth_attempts وpairing_attempts وoauth_consents، ومن وجود lease_token_hash وlease_expires_at في commands.
5. أضف `MCP_OWNER_CODE` كـ secret منفصل عن `PAIRING_CODE`، بطول لا يقل عن 32 محرفاً. أدخل القيمة مباشرة في واجهة Cloudflare الآمنة أو مطالبة CLI التفاعلية فقط.
6. اختبر health/discovery وpairing وOAuth وMCP على بيئة الاختبار.
7. لا تنتقل إلى الإنتاج إلا بعد مراجعة مستقلة للنسخ الاحتياطي وخطة الترحيل والتراجع.

## حدود هذه الجولة
لم تُنشأ قاعدة D1، ولم تُطبق أي ترحيلات، ولم تُنشأ أو تُغيّر أسرار، ولم يُنشر Worker. هذه الوثيقة تميز متطلبات المصدر عن تغييرات الحساب الحية.
