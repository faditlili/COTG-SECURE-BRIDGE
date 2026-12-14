buildscript {
    repositories {
        maven { url = uri(System.getenv("HOME") + "/maven/localMvnRepository") }
        google()
        mavenCentral()
    }
    dependencies {
        classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:2.3.21")
    }
}

plugins {
    id("com.android.application") apply false version "9.3.1"
    id("com.android.library") apply false version "9.3.1"
}
