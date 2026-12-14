# ربط ChatGPT عبر MCP

أضيفت نقطة POST /mcp باستخدام JSON-RPC وأدوات: bridge_list_devices وbridge_queue_list_dir وbridge_queue_read_file وbridge_get_command_result.

العمليات غير متزامنة: أداة القراءة تضع أمراً في D1 وتعيد command_id. يستلمه تطبيق Android عبر /poll، ثم يرسل النتيجة إلى /result. بعد ذلك يستعلم ChatGPT عن النتيجة.

## الأسرار
أضف سر Cloudflare جديداً باسم MCP_ACCESS_TOKEN عبر لوحة Cloudflare أو Wrangler في جلسة آمنة. لا تضع قيمته في Git أو المحادثة. يبقى PAIRING_CODE سراً مستقلاً. لا يتم نشر Worker تلقائياً بواسطة هذا التغيير.

## عنوان MCP بعد النشر المصرح به
https://cotg-secure-bridge.cotg-secure-bridge.workers.dev/mcp

يجب إعداد اتصال MCP مخصص في بيئة ChatGPT التي تدعم الخوادم المخصصة وتكوين Bearer authentication. وجود endpoint وحده لا ينشئ اتصال ChatGPT تلقائياً.

## حدود الإصدار الأول
قراءة فقط، واستعراض مجلد وقراءة ملف محدود الحجم. لا Shell ولا Git ولا Gradle ولا كتابة ولا حذف ولا تشغيل اختبارات حتى يكتمل عميل Android وتُختبر قيود التنفيذ.
