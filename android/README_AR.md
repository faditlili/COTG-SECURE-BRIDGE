# تطبيق Android وإضافة CodeOnTheGo

يحتوي `android/` على وحدتين Gradle منفصلتين، ولكل منهما مصدر قراءة وهوية جهاز مستقلان.

## تطبيق Android المستقل — `:app`

- اختيار مجلد المشروع يدوياً عبر Storage Access Framework.
- حفظ `device_id` و`device_token` مشفرين باستخدام Android Keystore وAES-GCM.
- اقتران عبر تذكرة قصيرة الصلاحية مستقلة لكل جهاز.
- واجهة عربية RTL بتصميم داكن، وبطاقات حالة وإجراءات واضحة.
- فحص Worker ومعالجة يدوية لطلب واحد.
- تنفيذ `list_dir` و`read_file` فقط ضمن شجرة SAF المختارة.
- رفض المسارات المخفية ومجلدات البناء والاعتمادات وأسماء الملفات الحساسة ومحارف التحكم والنقطتين.
- رفض الملفات الثنائية وUTF-8 غير الصالح وبعض أنماط المفاتيح والرموز المعروفة.
- حد قراءة الملف **16 KiB**، وحد نتيجة المهمة **80 KiB**، وحد استجابة Worker **128 KiB**.
- لا توجد كتابة أو حذف أو Shell أو Git أو Gradle أو تشغيل اختبارات عن بعد.

البناء من مجلد `android`:

```sh
bash ./gradlew :app:assembleDebug
```

## إضافة CodeOnTheGo — `:plugin`

- `BridgePlugin` يراقب فتح وإغلاق المشروع عبر IDE lifecycle API.
- `ProjectReadService` يقرأ الملفات المفتوحة في محرر IDE فقط؛ لا يمسح شجرة الملفات.
- `PluginWorkerBridge` يستخدم اتصال HTTPS صادراً إلى Worker ويقرن الإضافة بهوية جهاز مستقلة.
- الاستطلاع كل خمس ثوانٍ تقريباً أثناء تفعيل الإضافة، ويتوقف عند تعطيلها. ويُرسل Heartbeat كل 30 ثانية أثناء معالجة المهمة لتجديد الحجز.
- `list_dir` يعرض أسماء مستنتجة من الملفات المفتوحة فقط، ولا يسرد القرص.
- حد قراءة الملف **16 KiB** وحد نتيجة المهمة **80 KiB** وحد استجابة Worker **128 KiB**.
- لا توجد كتابة أو حذف أو Shell أو Git أو Gradle.

البناء:

```sh
bash ./gradlew :plugin:assemblePluginDebug
```

اسم ومسار ملف CGP النهائي يعتمدان على إضافة البناء المثبتة؛ افحص مخرجات Gradle بدلاً من افتراض اسم ثابت.

## توافق CodeOnTheGo

إعدادات المشروع الحالية تستخدم:

- Android Gradle Plugin: `9.3.1`
- Kotlin Gradle Plugin: `2.3.21`
- Plugin API: `com.itsaky.androidide:plugin-api:1.0.0`
- الحد الأدنى المعلن في Manifest: `26.48`

الجهاز المستهدف في هذه المرحلة يعمل على CodeOnTheGo 26.50. لا تغيّر إحداثيات الحزم إلى `org.appdevforall...` قبل تحديث CodeOnTheGo فعلياً والتحقق من API jar الذي يقدمه الإصدار المثبت.

## فحوصات الفصل

- APK المستقل يجب أن يحتوي Activity الإطلاق ولا يحتوي plugin metadata.
- CGP يجب أن يحتوي `plugin.main_class` ولا يحتوي Activity إطلاق.
- الوحدتان تعلنان حالياً `applicationId` نفسه؛ لا تفترض إمكانية تثبيتهما كحزمتين Android مستقلتين في الوقت نفسه. يجب التحقق من طريقة استضافة CGP وتثبيته في CodeOnTheGo.

## حالة التحقق

المصدر والاختبارات الثابتة لا يثبتان نجاح Gradle أو التثبيت. يجب تشغيل الاختبارات والبناء فعلياً من طرفية CodeOnTheGo:

```sh
cd /storage/emulated/0/CodeOnTheGoProjects/COTG-SECURE-BRIDGE/android
bash ./gradlew :app:assembleDebug
bash ./gradlew :plugin:assemblePluginDebug
```

يجب اختبار التطبيق والإضافة كل على حدة باستخدام Worker وD1 اختباريين. لا تطبق ترحيلات D1 ولا تنشر Worker الإنتاج خلال هذا التحقق.
