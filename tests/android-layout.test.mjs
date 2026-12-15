import test from "node:test";
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";

const androidRoot = new URL("../android/", import.meta.url);
const readAndroid = (path) => readFile(new URL(path, androidRoot), "utf8");

test("standalone APK manifest owns the launcher and contains no plugin metadata", async () => {
  const manifest = await readAndroid("app/src/main/AndroidManifest.xml");
  assert.match(manifest, /android:name="\.MainActivity"/);
  assert.match(manifest, /android\.intent\.action\.MAIN/);
  assert.match(manifest, /android\.intent\.category\.LAUNCHER/);
  assert.doesNotMatch(manifest, /plugin\./);
});

test("CGP manifest owns plugin metadata and has no launcher activity", async () => {
  const manifest = await readAndroid("plugin/src/main/AndroidManifest.xml");
  assert.match(manifest, /plugin\.id/);
  assert.match(manifest, /plugin\.main_class/);
  assert.match(manifest, /plugin\.permissions/);
  assert.doesNotMatch(manifest, /android\.intent\.action\.MAIN|android\.intent\.category\.LAUNCHER/);
});

test("Gradle keeps the standalone and plugin application modules isolated", async () => {
  const settings = await readAndroid("settings.gradle.kts");
  const appBuild = await readAndroid("app/build.gradle.kts");
  const pluginBuild = await readAndroid("plugin/build.gradle.kts");

  assert.match(settings, /include\(":app",\s*":plugin"\)/);
  assert.doesNotMatch(appBuild, /pluginBuilder|com\.itsaky\.androidide:plugin-api/);
  assert.match(pluginBuild, /id\("com\.itsaky\.androidide\.plugins\.build"\)/);
  assert.match(pluginBuild, /com\.itsaky\.androidide:plugin-api/);
  assert.match(pluginBuild, /applicationId = "com\.cotg\.securebridge"/);
});

test("IDE-only implementation files exist only in the plugin module", async () => {
  const pluginFiles = [
    "BridgePlugin.kt",
    "BridgeSettingsFragment.kt",
    "PluginDeviceStore.kt",
    "PluginWorkerBridge.kt",
    "ProjectReadService.kt",
  ];

  for (const file of pluginFiles) {
    await access(new URL("plugin/src/main/java/com/cotg/securebridge/" + file, androidRoot));
    await assert.rejects(
      access(new URL("app/src/main/java/com/cotg/securebridge/" + file, androidRoot)),
      { code: "ENOENT" },
    );
  }
});

test("plugin module reuses the existing day and night icon assets", async () => {
  await access(new URL("app/src/main/assets/icon_day.png", androidRoot));
  await access(new URL("app/src/main/assets/icon_night.png", androidRoot));
  const build = await readAndroid("plugin/build.gradle.kts");
  assert.match(build, /assets\.srcDir\("\.\.\/app\/src\/main\/assets"\)/);
});

test("all Android readers reject colon and control characters in path segments", async () => {
  const app = await readAndroid("app/src/main/java/com/cotg/securebridge/MainActivity.kt");
  const pluginReader = await readAndroid("plugin/src/main/java/com/cotg/securebridge/ProjectReadService.kt");
  const pluginBridge = await readAndroid("plugin/src/main/java/com/cotg/securebridge/PluginWorkerBridge.kt");

  assert.ok(app.includes("name.contains(':') || name.any { it.code < 0x20 || it.code == 0x7f }"));
  assert.ok(pluginReader.includes("name.contains(':') || name.any { it.code < 0x20 || it.code == 0x7f }"));
  assert.ok(pluginReader.includes("fun validateDirectoryPath(relativePath: String)"));
  assert.ok(pluginBridge.includes("service.validateDirectoryPath(directory)"));
});

test("standalone client bounds Worker response reads", async () => {
  const app = await readAndroid("app/src/main/java/com/cotg/securebridge/MainActivity.kt");
  assert.ok(app.includes("total<=128*1024"));
});

test("plugin activation requires both project and editor services", async () => {
  const bridge = await readAndroid("plugin/src/main/java/com/cotg/securebridge/BridgePlugin.kt");
  assert.ok(bridge.includes("projects == null || editorService == null || projectReadService == null"));
});

test("pairing dialogs use an Activity context and standalone credentials are validated", async () => {
  const plugin = await readAndroid("plugin/src/main/java/com/cotg/securebridge/PluginWorkerBridge.kt");
  const app = await readAndroid("app/src/main/java/com/cotg/securebridge/MainActivity.kt");
  const secretStore = await readAndroid("app/src/main/java/com/cotg/securebridge/SecretStore.kt");
  assert.ok(plugin.includes("EditText(dialogContext)"));
  assert.ok(app.includes('Regex("^cotg_[a-f0-9]{16}$")'));
  assert.ok(app.includes('Regex("^[a-f0-9]{64}$")'));
  assert.ok(secretStore.includes(".commit()"));
});

test("IDE reader filters common token formats and encrypted private-key headers", async () => {
  const source = await readAndroid("plugin/src/main/java/com/cotg/securebridge/ProjectReadService.kt");
  assert.ok(source.includes("[A-Z0-9 ]+ )?PRIVATE KEY"));
  assert.ok(source.includes("gh[pousr]_[A-Za-z0-9_]{20,}"));
  assert.ok(source.includes("AIza[0-9A-Za-z_-]{35}"));
  assert.ok(source.includes("xox[baprs]-[A-Za-z0-9-]{10,}"));
});

test("clients cap command result payloads and stop plugin heartbeats on deactivation", async () => {
  const app = await readAndroid("app/src/main/java/com/cotg/securebridge/MainActivity.kt");
  const plugin = await readAndroid("plugin/src/main/java/com/cotg/securebridge/PluginWorkerBridge.kt");
  assert.ok(app.includes("size<=80*1024"));
  assert.ok(plugin.includes("size <= 80 * 1024"));
  assert.ok(plugin.includes("activeHeartbeat?.shutdownNow()"));
});

test("standalone app renders the RTL dark dashboard and keeps all four actions wired", async () => {
  const app = await readAndroid("app/src/main/java/com/cotg/securebridge/MainActivity.kt");
  assert.ok(app.includes('text = "مساحة الربط الآمن"'));
  assert.ok(app.includes("View.LAYOUT_DIRECTION_RTL"));
  assert.ok(app.includes("ScrollView(this)"));
  assert.ok(app.includes("LinearLayout.LayoutParams.MATCH_PARENT, dp(height)"));
  assert.ok(app.includes('actionCard(\n   "01", "اختيار مجلد المشروع"'));
  assert.ok(app.includes('actionCard(\n   "02", "ربط هذا الجهاز"'));
  assert.ok(app.includes('actionCard(\n   "03", "فحص اتصال الخدمة"'));
  assert.ok(app.includes('actionCard(\n   "04", "معالجة طلب واحد"'));
  assert.ok(app.includes("setOnClickListener { onClick() }"));
  assert.ok(app.includes("حدود الأمان مفعّلة"));
});

test("standalone app applies system-bar insets for Android 15 and 16 edge-to-edge", async () => {
  const app = await readAndroid("app/src/main/java/com/cotg/securebridge/MainActivity.kt");
  assert.ok(app.includes("setOnApplyWindowInsetsListener"));
  assert.ok(app.includes("insets.systemWindowInsetTop"));
  assert.ok(app.includes("insets.systemWindowInsetBottom"));
  assert.ok(app.includes("scroll.requestApplyInsets()"));
});

test("standalone app uses a dark native theme to match its dashboard and dialogs", async () => {
  const manifest = await readAndroid("app/src/main/AndroidManifest.xml");
  assert.ok(manifest.includes("@android:style/Theme.Material.NoActionBar"));
  assert.ok(!manifest.includes("Theme.Material.Light.NoActionBar"));
});


test("standalone and IDE readers block PGP private keys and credential assignments", async () => {
  const sources = [
    await readAndroid("app/src/main/java/com/cotg/securebridge/MainActivity.kt"),
    await readAndroid("plugin/src/main/java/com/cotg/securebridge/ProjectReadService.kt"),
  ];
  for (const source of sources) {
    assert.ok(source.includes("PGP PRIVATE KEY BLOCK"));
    assert.ok(source.includes("client[_-]?secret"));
    assert.ok(source.includes("access[_-]?token"));
  }
});

test("both pairing dialogs explain the minimum pairing-secret length", async () => {
  const app = await readAndroid("app/src/main/java/com/cotg/securebridge/MainActivity.kt");
  const plugin = await readAndroid("plugin/src/main/java/com/cotg/securebridge/PluginWorkerBridge.kt");
  assert.ok(app.includes("32 محرفاً أو أكثر"));
  assert.ok(plugin.includes("32 محرفاً أو أكثر"));
});


test("Android debug builds fail closed and both clients use the build-configured Worker origin", async () => {
  const appBuild = await readAndroid("app/build.gradle.kts");
  const pluginBuild = await readAndroid("plugin/build.gradle.kts");
  const app = await readAndroid("app/src/main/java/com/cotg/securebridge/MainActivity.kt");
  const plugin = await readAndroid("plugin/src/main/java/com/cotg/securebridge/PluginWorkerBridge.kt");

  for (const build of [appBuild, pluginBuild]) {
    assert.match(build, /buildConfig = true/);
    assert.match(build, /COTG_DEBUG_WORKER_ORIGIN/);
    assert.match(build, /COTG_RELEASE_WORKER_ORIGIN/);
    assert.match(build, /https:\/\/cotg-secure-bridge-staging\.cotg-secure-bridge\.workers\.dev/);
    assert.match(build, /require\(debugWorkerOrigin != productionWorkerOrigin\)/);
  }
  assert.match(app, /BuildConfig\.WORKER_ORIGIN/);
  assert.match(plugin, /BuildConfig\.WORKER_ORIGIN/);
  assert.doesNotMatch(app, /cotg-secure-bridge\.cotg-secure-bridge\.workers\.dev/);
  assert.doesNotMatch(plugin, /cotg-secure-bridge\.cotg-secure-bridge\.workers\.dev/);
});

test("both Android clients enforce the documented minimum pairing-code length", async () => {
  const app = await readAndroid("app/src/main/java/com/cotg/securebridge/MainActivity.kt");
  const plugin = await readAndroid("plugin/src/main/java/com/cotg/securebridge/PluginWorkerBridge.kt");
  assert.match(app, /code\.length < 32/);
  assert.match(plugin, /pairingCode\.length < 32/);
});


test("staging Worker is device-only and uses isolated resources", async () => {
  const worker = await readFile(new URL("../worker.staging.js", import.meta.url), "utf8");
  const config = await readFile(new URL("../wrangler.staging.toml", import.meta.url), "utf8");
  assert.match(worker, /environment: "staging-device-api"/);
  assert.doesNotMatch(worker, /git_status|gradle_version|gradle_tasks|shell|execute_command/);
  assert.match(worker, /mcp: false/);
  assert.doesNotMatch(worker, /OAuthProvider|WorkerEntrypoint|cotg-secure-bridge\.cotg-secure-bridge\.workers\.dev/);
  assert.match(worker, /\["list_dir", "read_file"\]\.includes\(row\.kind\)/);
  assert.match(config, /name = "cotg-secure-bridge-staging"/);
  assert.match(config, /database_id = "4bf229ab-e868-4bce-8475-792ba394a8c3"/);
  assert.match(config, /id = "72fb14c2b14d4ea2a6fa4d1f433e9bd9"/);
  assert.doesNotMatch(config, /652ba5e7-1617-4292-ac9c-847ed7f549de|23c57b7dddd3458c9c05870cd935462a/);
});
