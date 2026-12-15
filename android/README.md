# Android build layout

This Android project produces two separate artifacts from isolated application modules.

## Standalone Android application

Module: `:app`

- Own manifest contains the launcher activity.
- Does not include CodeOnTheGo plugin metadata or plugin API classes.
- Uses the user-selected Storage Access Framework folder and remains read-only.

Build:

```sh
bash ./gradlew :app:assembleDebug
```

Output:

`app/build/outputs/apk/debug/app-debug.apk`

## CodeOnTheGo plugin

Module: `:plugin`

- Own manifest contains CodeOnTheGo plugin metadata.
- Does not declare a launcher activity.
- Contains the IDE extension, editor-only read service, and plugin-owned device credential store.
- Reuses the plugin icons from `:app` assets without copying binary files.

Build:

```sh
bash ./gradlew :plugin:assemblePluginDebug
```

Output:

`plugin/build/plugin/COTG-SECURE-BRIDGE-debug.cgp`

## Expected separation checks

Inspect the standalone APK:

```sh
aapt dump xmltree app/build/outputs/apk/debug/app-debug.apk AndroidManifest.xml
```

It should contain `.MainActivity` with MAIN/LAUNCHER and must not contain `plugin.main_class` or other `plugin.*` metadata.

Inspect the CGP archive's embedded APK manifest:

```sh
aapt dump xmltree plugin/build/plugin/COTG-SECURE-BRIDGE-debug.cgp AndroidManifest.xml
```

It should contain `plugin.main_class` and the other plugin metadata, and must not contain a MAIN/LAUNCHER activity.

Both modules retain the read-only boundary. No write, delete, shell execution, or live-trading functionality is introduced.
