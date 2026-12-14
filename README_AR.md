# COTG Secure Bridge

جسر قراءة آمن بين ChatGPT وبيئة CodeOnTheGo عبر Cloudflare Worker وD1 وتطبيق Android مستقل.

## الحالة الحالية
- Worker موجود ويحتوي مسارات health/pair/poll/result ونقطة MCP أولية.
- تطبيق Android أولي في مجلد android لاختيار مجلد SAF، وربط الجهاز، وطلب قراءة محدود.
- لا يوجد نشر جديد إلى Cloudflare ضمن هذه التغييرات.
- لا يوجد APK مبني أو اختبار بناء/تكامل ناجح موثق حتى الآن.
- مصادقة MCP الحالية برمز Bearer ثابت هي مرحلة تطوير فقط؛ الربط النهائي بخادم ChatGPT الخاص يتطلب إكمال OAuth 2.1 واختباره وفق توثيق OpenAI.

## الموارد الحالية
- Worker: cotg-secure-bridge
- Worker URL: https://cotg-secure-bridge.cotg-secure-bridge.workers.dev
- D1: cotg-command-queue
- D1 binding: DB

## الحدود الأمنية
الإصدار الأول للقراءة فقط. لا ينفذ Shell أو Git أو Gradle، ولا يكتب أو يحذف ملفات. صلاحية الملفات محصورة في مجلد SAF يختاره المستخدم. لا تضع أسراراً أو رموز أجهزة في Git.

راجع MCP_SETUP_AR.md وSECURITY_MODEL_AR.md قبل أي نشر.
