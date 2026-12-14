# نموذج الأمان

## حدود الثقة
ChatGPT يتصل بخادم MCP المحمي بـ OAuth. Worker يضع أوامر محدودة في D1. تطبيق Android المحلي وحده يملك صلاحية SAF للمجلد الذي اختاره المستخدم.

## المصادقة
- OAuth 2.1 عبر حزمة Cloudflare الرسمية.
- Authorization Code + PKCE S256.
- CIMD مفعّل مع `global_fetch_strictly_public` لحماية جلب وثائق تعريف العميل.
- صفحة موافقة مالك الجسر تتطلب `MCP_OWNER_CODE` منفصلاً.
- Nonce موافقة أحادي الاستخدام لمدة خمس دقائق.
- حد محاولات الرمز: خمس محاولات لكل IP في 15 دقيقة.
- OAuth KV مخصص لتخزين رموز وتفويضات OAuth.
- مصادقة جهاز Android تبقى منفصلة عبر device token المخزن مشفراً في Android Keystore.

## صلاحيات الملفات
- Storage Access Framework فقط؛ لا MANAGE_EXTERNAL_STORAGE.
- المجلد المختار صراحة هو الجذر الوحيد.
- رفض المسارات المطلقة و .. والمسارات المخفية وbuild و.git و.gradle وcredentials وsecrets.
- قائمة المجلدات محدودة بـ 200 مدخل.
- قراءة UTF-8 محدودة بـ 16 KiB.
- رفض الملفات الثنائية.

## أفعال ممنوعة في الإصدار الأول
لا أوامر Shell، ولا Git، ولا Gradle، ولا تشغيل اختبارات عن بعد، ولا كتابة، ولا حذف، ولا تعديل إعدادات الجهاز.

## قبل النشر
- لا تنشر حتى تستبدل KV ID المؤقت وتضبط MCP_OWNER_CODE.
- اختبر OAuth discovery وPKCE وCIMD وresource audience وrefresh/revocation.
- اختبر رفض محاولات المالك الخاطئة، وانتهاء nonce، وتكرار nonce.
- اختبر كل أداة على Worker وD1 منفصلين عن الإنتاج.
- CORS واسع على واجهات الجهاز ليس حاجز مصادقة؛ الاعتماد على device token وOAuth مع TLS.
- لا تطبق تغييرات على D1 الإنتاجية ولا تنشر Worker دون موافقة منفصلة.
