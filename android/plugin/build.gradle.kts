plugins {
    id("com.android.application")
    id("com.itsaky.androidide.plugins.build") version "1.0.0"
}

pluginBuilder {
    pluginName = "COTG-SECURE-BRIDGE"
    pluginVersion = "0.2.0"
}

android {
    namespace = "com.cotg.securebridge"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.cotg.securebridge.plugin"
        minSdk = 26
        targetSdk = 36
        versionCode = 2
        versionName = "0.2.0"
    }

    sourceSets {
        getByName("main").assets.srcDir("../app/src/main/assets")
    }
}

dependencies {
    compileOnly("com.itsaky.androidide:plugin-api:1.0.0")
    compileOnly("androidx.fragment:fragment-ktx:1.6.2")
}
