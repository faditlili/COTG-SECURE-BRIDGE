plugins {
    id("com.android.application")
    id("com.itsaky.androidide.plugins.build") version "1.0.0"
}

fun requireHttpsOrigin(value: String): String {
    val uri = java.net.URI(value)
    require(
        uri.scheme.equals("https", ignoreCase = true) &&
            !uri.host.isNullOrBlank() &&
            uri.userInfo == null &&
            uri.query == null &&
            uri.fragment == null &&
            (uri.rawPath.isNullOrEmpty() || uri.rawPath == "/")
    ) { "Worker endpoint must be an HTTPS origin without path, query, or credentials." }
    return "https://${uri.host.lowercase()}" + if (uri.port >= 0 && uri.port != 443) ":${uri.port}" else ""
}

val productionWorkerOrigin = "https://cotg-secure-bridge.cotg-secure-bridge.workers.dev"
val debugWorkerOrigin = requireHttpsOrigin(
    providers.gradleProperty("COTG_DEBUG_WORKER_ORIGIN").orElse("https://cotg-secure-bridge-staging.cotg-secure-bridge.workers.dev").get()
)
val releaseWorkerOrigin = requireHttpsOrigin(
    providers.gradleProperty("COTG_RELEASE_WORKER_ORIGIN").orElse("https://cotg-secure-bridge-test.invalid").get()
)

require(debugWorkerOrigin != productionWorkerOrigin) {
    "Debug builds must never target the production Worker."
}

pluginBuilder {
    pluginName = "COTG-SECURE-BRIDGE"
    pluginVersion = "0.2.0"
}

android {
    namespace = "com.cotg.securebridge"
    compileSdk = 36

    buildFeatures {
        buildConfig = true
    }

    defaultConfig {
        applicationId = "com.cotg.securebridge"
        minSdk = 26
        targetSdk = 36
        versionCode = 2
        versionName = "0.2.0"
    }

    buildTypes {
        getByName("debug") {
            buildConfigField("String", "WORKER_ORIGIN", "\"$debugWorkerOrigin\"")
        }
        getByName("release") {
            buildConfigField("String", "WORKER_ORIGIN", "\"$releaseWorkerOrigin\"")
        }
    }

    sourceSets {
        getByName("main").assets.srcDir("../app/src/main/assets")
    }
}

dependencies {
    compileOnly("com.itsaky.androidide:plugin-api:1.0.0")
    compileOnly("androidx.fragment:fragment-ktx:1.6.2")
}
