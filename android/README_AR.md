# تطبيق Android مستقل

مشروع APK منفصل يستخدم Storage Access Framework لاختيار مجلد المشروع، ولا يطلب MANAGE_EXTERNAL_STORAGE.

## الموجود
- اختيار مجلد SAF وحفظ صلاحية القراءة.
- اقتران الجهاز عبر Worker.
- حفظ device_id وdevice_token مشفرين بمفتاح Android Keystore باستخدام AES-GCM.
- فحص Worker ومعالجة يدوية لطلب واحد.
- تنفيذ list_dir وread_file فقط، مع حظر المسارات المخفية وملفات الأسرار ومجلدات build و.git و.gradle.
- رفض الملفات الثنائية وحد قراءة 64 KiB.

## البناء
افتح android في Android Studio أو بيئة متوافقة مع Android Gradle Plugin 8.9.2 وKotlin 2.1.20. قد يلزم تنزيل الاعتماديات.

## الحدود
نسخة أولية وليست إنتاجية. لا يوجد polling دائم في الخلفية أو تشغيل Gradle والاختبارات أو كتابة أو حذف. يلزم بناء فعلي واختبارات تكامل على جهاز CodeOnTheGo.
