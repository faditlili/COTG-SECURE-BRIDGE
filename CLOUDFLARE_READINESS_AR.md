# جاهزية Cloudflare — COTG Secure Bridge

آخر مراجعة: 15 ديسمبر 2026

## الإعداد المطلوب في المصدر

- Worker: `cotg-secure-bridge`
- D1 binding: `DB` إلى `cotg-command-queue`
- KV binding: `OAUTH_KV` إلزامي لمكتبة `@cloudflare/workers-oauth-provider@1.4.2`
- Worker secrets: `PAIRING_CODE` و`MCP_OWNER_CODE`، منفصلان، وكل منهما 32 محرفاً على الأقل.
- Compatibility flag: `global_fetch_strictly_public` مطلوب عند تفعيل CIMD.
- OAuth scope: `requiredScopes: ["bridge:read"]` للإعلان عن الحد الأدنى، مع تحقق تطبيقي مستقل من `ctx.auth.scope` في كل طلب MCP؛ لا تعتبر metadata وحدها حاجز صلاحيات.

## الحالة الحية التي تم رصدها

- Worker المنشور: `cotg-secure-bridge`، وآخر نسخة مرصودة أقدم من مصدر GitHub `main` ولا تتضمن مسارات OAuth/MCP الحالية.
- Bindings المرصودة: D1 باسم `DB` فقط؛ لا يوجد KV namespace في الحساب وقت الفحص.
- الأسرار المرصودة: `PAIRING_CODE` موجود؛ `MCP_OWNER_CODE` غير موجود. لم تُقرأ قيم الأسرار.
- إعداد Worker الحي لا يعرض `global_fetch_strictly_public` رغم وجوده في `wrangler.toml`.
- قاعدة D1 الإنتاجية: migrations `0002` إلى `0006` سبق تطبيقها والتحقق من الجداول والأعمدة. لا تعِد تشغيلها على الإنتاج.
- لا يوجد إثبات في هذه المراجعة أن endpoint `/health` أو تدفق OAuth الحي يعمل؛ لم يتم الادعاء بذلك.

## ما يمنع النشر حالياً

1. لا يوجد KV namespace مربوط باسم `OAUTH_KV`.
2. `MCP_OWNER_CODE` غير مضبوط.
3. Worker المنشور أقدم من مصدر `main`.
4. إعداد التوافق الحي لا يطابق ملف المصدر.

## خطة الاستكمال الآمنة

1. إنشاء KV namespace مخصص لـ OAuth بعد موافقة مستقلة، ثم ربطه باسم `OAUTH_KV` بمعرفه الحقيقي في إعداد المصدر.
2. إعداد `MCP_OWNER_CODE` كسر Cloudflare منفصل عن `PAIRING_CODE`، دون مشاركة القيم في Git أو المحادثة.
3. اختبار Worker على بيئة اختبار مستقلة مع D1 اختبارية وKV اختبارية، بما يشمل discovery وCIMD وPKCE وإصدار/تجديد/إبطال الرموز.
4. التحقق من إعدادات compatibility الحية.
5. مراجعة النسخ الاحتياطي وخطة التراجع قبل أي نشر إنتاجي.

## حدود هذه الجولة

لم يتم إنشاء KV، ولم تتغير أسرار Cloudflare أو إعدادات Worker الحية، ولم يتم نشر Worker. لا تُعدّل D1 الإنتاجية مرة أخرى دون مراجعة مستقلة؛ migrations `0002`–`0006` مطبقة بالفعل.
