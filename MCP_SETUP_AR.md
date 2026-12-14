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

## إعدادات مطلوبة قبل النشر
1. أنشئ KV namespace مخصصاً عبر `npx wrangler kv namespace create OAUTH_KV`، ثم ضع ID الحقيقي في `wrangler.toml` مكان قيمة الصفر المؤقتة. لا تستخدم namespace عشوائياً مشتركاً.
2. أنشئ سر `MCP_OWNER_CODE` مستقلاً عن `PAIRING_CODE` عبر `npx wrangler secret put MCP_OWNER_CODE`. أدخل قيمة عشوائية طويلة (32 محرفاً أو أكثر) في المطالبة التفاعلية واحفظها في مدير الأسرار فقط.
3. لا تضع السر في ملفات المشروع أو Git أو رسائل المحادثة.
4. شغّل `npm install` ثم `npm test`.
5. اختبر Worker في بيئة اختبار منفصلة، بما فيها discovery وCIMD وPKCE ورفض السر الخاطئ وتدوير refresh tokens، قبل النشر.

## موافقة المالك
صفحة `/authorize` تعرض اسم العميل ونطاق القراءة وتطلب رمز المالك. تُخزّن حالة الموافقة nonce عشوائياً أحادي الاستخدام لمدة خمس دقائق. تُحد محاولات رمز المالك إلى خمس محاولات لكل عنوان IP في نافذة 15 دقيقة باستخدام KV. لا يتم قبول أي تفويض تلقائياً.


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
