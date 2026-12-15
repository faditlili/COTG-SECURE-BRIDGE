pluginManagement {
 repositories {
  maven { url = uri(System.getenv("HOME") + "/maven/localMvnRepository") }
  google()
  mavenCentral()
  gradlePluginPortal()
 }
}
dependencyResolutionManagement {
 repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
 repositories {
  google()
  mavenCentral()
  maven {
   url = uri(System.getenv("HOME") + "/maven/localMvnRepository")
  }
 }
}
rootProject.name = "COTG-Secure-Bridge"
include(":app", ":plugin")
