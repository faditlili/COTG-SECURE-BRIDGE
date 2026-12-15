# Android build layout

The Android project contains two Gradle application modules with separate manifests and responsibilities.

## Standalone Android application — `:app`

- Launcher Activity and SAF-selected project tree.
- Manual, single-command read-only processing.
- Arabic RTL dark dashboard with device-state summary and four wired actions.
- Device credentials encrypted with Android Keystore and AES-GCM.
- Supports `list_dir` and `read_file`; file read limit is 16 KiB.
- Result payloads are capped at 80 KiB before upload.
- No shell, Git, Gradle execution, writes, or deletes.

## CodeOnTheGo plugin — `:plugin`

- CodeOnTheGo `UIExtension` entry point and lifecycle listener.
- Reads only files already open in the IDE editor through `IdeEditorService`.
- Own device identity and encrypted credential store.
- Outbound HTTPS polling while the plugin is active; polling stops on deactivation.
- Directory listing is synthesized from open editor files, not a filesystem traversal.
- No shell, Git, Gradle execution, writes, or deletes.

## Build tasks

The repository tree currently does not contain `gradlew`, `gradlew.bat`, or `gradle/wrapper/gradle-wrapper.jar`. Therefore, commands such as `bash ./gradlew` are not available from this checkout.

Run these tasks through the Gradle task runner/build interface provided by CodeOnTheGo:

- `:app:assembleDebug`
- `:plugin:assemblePluginDebug`

Do not assume an output path or CGP filename until the IDE build output confirms it.

## Compatibility

Current build files specify Android Gradle Plugin `9.3.1`, Kotlin Gradle Plugin `2.3.21`, and CodeOnTheGo plugin API `com.itsaky.androidide:plugin-api:1.0.0`. The plugin manifest declares minimum IDE version `26.48`. Keep the current package coordinates for CodeOnTheGo 26.50; do not migrate to the next package namespace without validating the installed IDE API.

Both modules currently declare the same `applicationId`. Verify how the IDE packages and installs CGP artifacts before attempting to install both outputs as ordinary Android applications at the same time.

## Verification

A source review or a successful task listing does not prove a build. Run both tasks on the target CodeOnTheGo 26.50 installation, inspect the resulting APK/CGP manifests, install each artifact using its intended mechanism, and test pairing/read operations against a separate test Worker and D1 database.

Do not apply the D1 migration or deploy the production Worker during these checks.
