plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}
android {
    namespace = "com.schoolday.app"
    compileSdk = 36
    defaultConfig {
        applicationId = "com.schoolday.aidilazhar"
        val apiUrl = providers.environmentVariable("SCHOOLDAY_API_URL").orElse("").get()
        require(apiUrl.isEmpty() || (apiUrl.startsWith("https://") && apiUrl.none { it == '"' || it == '\\' || it.isWhitespace() })) { "Invalid Schoolday API URL" }
        buildConfigField("String", "SCHOOLDAY_API_URL", "\"$apiUrl\"")
        minSdk = 26
        targetSdk = 36
        versionCode = providers.environmentVariable("SCHOOLDAY_BUILD_NUMBER").orElse("1").get().toInt()
        versionName = providers.environmentVariable("SCHOOLDAY_VERSION").orElse("0.0.1").get()
    }
    val signingValues = listOf("ANDROID_KEYSTORE_PATH", "ANDROID_KEYSTORE_PASSWORD", "ANDROID_KEY_ALIAS", "ANDROID_KEY_PASSWORD").associateWith { System.getenv(it) }
    val hasSigning = signingValues.values.all { !it.isNullOrBlank() }
    if (signingValues.values.any { !it.isNullOrBlank() }) {
        require(hasSigning) { "Incomplete Android release signing configuration" }
    }
    if (hasSigning) {
        signingConfigs.create("upload") {
            storeFile = file(signingValues.getValue("ANDROID_KEYSTORE_PATH")!!)
            storePassword = signingValues.getValue("ANDROID_KEYSTORE_PASSWORD")
            keyAlias = signingValues.getValue("ANDROID_KEY_ALIAS")
            keyPassword = signingValues.getValue("ANDROID_KEY_PASSWORD")
        }
        buildTypes.getByName("release").signingConfig = signingConfigs.getByName("upload")
    }
    buildFeatures { compose = true; buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
kotlin { jvmToolchain(17) }
dependencies {
    implementation(platform("androidx.compose:compose-bom:2025.04.01"))
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.foundation:foundation")
    implementation("com.google.zxing:core:3.5.3")
    implementation("com.google.android.play:app-update:2.1.0")
    implementation("androidx.print:print:1.0.0")
    testImplementation("junit:junit:4.13.2")
}
