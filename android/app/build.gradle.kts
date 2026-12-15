plugins {
    id("com.android.application")
}

android {
    namespace = "com.cotg.securebridge"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.cotg.securebridge"
        minSdk = 26
        targetSdk = 36
        versionCode = 2
        versionName = "0.2.0"
    }
}

dependencies {
    implementation("androidx.documentfile:documentfile:1.0.1")
}
