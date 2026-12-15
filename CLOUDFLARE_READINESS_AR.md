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
