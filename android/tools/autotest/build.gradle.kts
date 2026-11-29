plugins {
    alias(libs.plugins.android.application)
}

android {
    namespace = "com.tonihk00.clearplay.autotest"
    compileSdk = 37

    defaultConfig {
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "1"
    }

    // "allowed" has the package Rimelight's debug builds let in (AutoAccess.TEST_APP_PACKAGE);
    // "denied" is any other app (Media3's untrusted defaults).
    flavorDimensions += "access"
    productFlavors {
        create("allowed") { applicationId = "com.tonihk00.clearplay.autotest" }
        create("denied") { applicationId = "com.tonihk00.clearplay.autotest.denied" }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    // Android Auto talks to media apps through the legacy MediaBrowserCompat; test-only, never in Rimelight.
    implementation("androidx.media:media:1.7.0")
}
