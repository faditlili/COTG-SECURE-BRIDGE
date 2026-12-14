# ربط ChatGPT عبر MCP

## نقطة التطوير الحالية
أضيفت نقطة POST /mcp باستخدام JSON-RPC وواجهات الأدوات:
- bridge_list_devices
- bridge_queue_list_dir
- bridge_queue_read_file
- bridge_get_command_result

العمليات غير متزامنة: أداة القراءة تضع أمراً في D1 وتعيد command_id. يستلمه تطبيق Android عبر /poll، ثم يرسل النتيجة إلى /result. بعد ذلك يستعلم ChatGPT عن النتيجة.

## تنبيه المصادقة
النسخة الحالية تستخدم MCP_ACCESS_TOKEN ثابتاً كحاجز تطويري مؤقت. لا تعتبر هذه المصادقة متوافقة نهائياً مع إضافة خادم خاص في ChatGPT. توثيق OpenAI لخوادم MCP الخاصة يتطلب OAuth 2.1؛ لذلك يجب بناء authorization server، وواجهات discovery/authorize/token، وإدارة client/authorization codes/access tokens، ثم اختبار تدفق OAuth قبل ربط ChatGPT. لا تعطل المصادقة ولا تجعل أدوات قراءة الملفات عامة كحل مؤقت.

## تغييرات قاعدة البيانات
تنفيذ OAuth يحتاج مخطط تخزين إضافياً لحالات authorization والعملاء والرموز أو مخزن آمن بديل. لم يتم تعديل D1 أو تطبيق أي migration. يجب مراجعة migration واختبارها على قاعدة منفصلة قبل لمس قاعدة الإنتاج.

## عنوان MCP بعد استكمال OAuth والنشر المصرح به
https://cotg-secure-bridge.cotg-secure-bridge.workers.dev/mcp

وجود endpoint وحده لا ينشئ اتصال ChatGPT تلقائياً. بعد إكمال OAuth، يضاف الخادم من واجهة ChatGPT المخصصة لخوادم MCP، ثم يُثبّت ويُختبر.

## حدود الإصدار الأول
قراءة فقط، واستعراض مجلد وقراءة ملف محدود الحجم. لا Shell ولا Git ولا Gradle ولا كتابة ولا حذف ولا تشغيل اختبارات حتى يكتمل عميل Android وتُختبر قيود التنفيذ.
