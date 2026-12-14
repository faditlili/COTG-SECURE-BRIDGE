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
  maven { url = uri(System.getenv("HOME") + "/maven/localMvnRepository") }
  google()
  mavenCentral()
 }
}
rootProject.name = "COTG-Secure-Bridge"
include(":app")
