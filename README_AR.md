# COTG Secure Bridge

جسر اتصال بين تطبيق CodeOnTheGo وCloudflare Worker مع طابور أوامر محفوظ في D1.

## الموارد الحالية

- Worker: `cotg-secure-bridge`
- عنوان Worker: https://cotg-secure-bridge.cotg-secure-bridge.workers.dev
- قاعدة D1: `cotg-command-queue`
- Binding: `DB`
- ملف المصدر: `worker.js`
- مخطط قاعدة البيانات: `schema.sql`

## نقاط API

- `GET /health`: فحص حالة الخدمة.
- `POST /pair`: ربط جهاز باستخدام رمز اقتران لمرة واحدة.
- `POST /poll`: استلام أمر من الطابور بعد التحقق من هوية الجهاز.
- `POST /result`: إرسال نتيجة الأمر.

## أنواع الأوامر المقبولة من Worker

`list_dir`, `read_file`, `git_status`, `gradle_version`, `gradle_tasks`.

**تنبيه أمني:** Worker هنا طبقة نقل/طابور فقط، ولا ينفذ أوامر shell. يجب أن يفرض عميل CodeOnTheGo قيوداً مستقلة على جذر المشروع، وقراءة الملفات المسموح بها، ومنع المسارات الحساسة. لا توسّع قائمة الأوامر إلى تنفيذ shell عام.

## الأسرار

- قيمة `PAIRING_CODE` محفوظة كـ Cloudflare Worker Secret.
- لا تضع قيمة الرمز أو device tokens أو مفاتيح API في Git.
- لإعداد السر باستخدام Wrangler: `npx wrangler secret put PAIRING_CODE`.
- لا تشغّل الأمر إلا عند الحاجة إلى تدوير السر، وأدخل القيمة في الطرفية الآمنة.

## إعداد Wrangler

يعكس `wrangler.toml` اسم Worker وD1 binding ومعرّف قاعدة البيانات الحالية. لا يحتوي على أسرار.

## قاعدة البيانات

`schema.sql` يوثق الجداول والفهرس كما تمت قراءتها من قاعدة D1 الحالية. لا تطبق أوامر الإنشاء على قاعدة الإنتاج القائمة؛ الملف مخصص للتوثيق وإعادة الإنشاء في قاعدة جديدة فقط.

## حدود هذه المستودع

هذا المستودع يحتوي ملفات المصدر والإعدادات غير السرية. لا يحتوي على تطبيق Android أو بيانات اعتماد الجهاز. لا يتم نشر Worker أو تعديل D1 بمجرد رفع الملفات إلى GitHub.
