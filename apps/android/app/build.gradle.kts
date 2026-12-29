plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}
val registrationCatalogue = tasks.register<Copy>("bundleRegistrationCatalogue") {
    from(rootProject.file("../api/src")) { include("malaysia-institutions.json", "malaysia-mrsm.json") }
    into(layout.buildDirectory.dir("generated/registrationCatalogue"))
}
val worldLabStage = providers.environmentVariable("SCHOOLDAY_INTERNAL_WORLD_STAGE").orNull
val worldLabAssets = worldLabStage?.let { stage ->
    file(stage).resolve("android/assets").also { assets ->
        require(listOf("index.html", "assets/entry.css", "assets/entry.js").all {
            assets.resolve("schoolday-world").resolve(it).isFile
        }) { "SCHOOLDAY_INTERNAL_WORLD_STAGE must point to a complete staged World lab package" }
    }
}
val worldCutover = providers.environmentVariable("SCHOOLDAY_WORLD_CUTOVER").orNull == "true"
require(!worldCutover || worldLabAssets != null) { "World cutover requires a complete offline package" }
android {
    sourceSets.getByName("androidTest").assets.srcDir("../../world-test")
    if (worldCutover) worldLabAssets?.let { sourceSets.getByName("main").assets.srcDir(it) }
    else worldLabAssets?.let { sourceSets.getByName("debug").assets.srcDir(it) }
    sourceSets.getByName("main").assets.srcDir(layout.buildDirectory.dir("generated/registrationCatalogue"))
    namespace = "com.schoolday.app"
    compileSdk = 36
    defaultConfig {
        val quizPin = providers.environmentVariable("SCHOOLDAY_QUIZ_SPKI").orElse("").get()
        require(quizPin.isEmpty() || quizPin.matches(Regex("MCowBQYDK2VwAyEA[A-Za-z0-9+/]{43}=")))
        buildConfigField("String", "QUIZ_SPKI", "\"$quizPin\"")
        buildConfigField("boolean", "OFFLINE_WORLD_STAGED", (worldLabAssets != null).toString())
        buildConfigField("boolean", "SCHOOLDAY_WORLD_CUTOVER", worldCutover.toString())
        manifestPlaceholders["schooldayWorldCutover"] = worldCutover.toString()
        if (worldLabAssets != null) testInstrumentationRunner = "com.schoolday.app.WorldLabInstrumentation"
        buildConfigField("boolean", "SCHOOLDAY_BILLING_SANDBOX", (providers.environmentVariable("SCHOOLDAY_BILLING_SANDBOX").orNull == "true").toString())
        applicationId = "com.schoolday.aidilazhar"
        val apiUrl = providers.environmentVariable("SCHOOLDAY_API_URL").orElse("").get()
        require(apiUrl.isEmpty() || (apiUrl.startsWith("https://") && apiUrl.none { it == '"' || it == '\\' || it.isWhitespace() })) { "Invalid Schoolday API URL" }
        buildConfigField("String", "SCHOOLDAY_API_URL", "\"$apiUrl\"")
        // Public Firebase application identifiers only; server credentials never enter the APK.
        val firebaseValues = mapOf("google_app_id" to "SCHOOLDAY_FIREBASE_APP_ID", "google_api_key" to "SCHOOLDAY_FIREBASE_API_KEY", "gcm_defaultSenderId" to "SCHOOLDAY_FIREBASE_SENDER_ID", "project_id" to "SCHOOLDAY_FIREBASE_PROJECT_ID")
        val configured = firebaseValues.mapValues { providers.environmentVariable(it.value).orElse("").get() }
        if (configured.values.any { it.isNotEmpty() }) {
            require(configured.values.all { it.isNotEmpty() && it.matches(Regex("[A-Za-z0-9:_-]+")) }) { "Incomplete Firebase Android configuration" }
            configured.forEach { (name,value) -> resValue("string", name, value) }
        }
        minSdk = 26
        targetSdk = 36
        versionCode = providers.environmentVariable("SCHOOLDAY_BUILD_NUMBER").orElse("1").get().toInt()
        versionName = providers.environmentVariable("SCHOOLDAY_VERSION").orElse("0.0.1").get()
        val releaseNotes = runCatching {
            providers.exec {
                commandLine("bash", rootProject.file("../../scripts/release-notes.sh").absolutePath, "android")
                isIgnoreExitValue = true
            }.standardOutput.asText.get().trim()
        }.getOrDefault("")
        val escapedNotes = releaseNotes.replace("\\", "\\\\").replace("\"", "\\\"").replace("\r", "").replace("\n", "\\n")
        buildConfigField("String", "SCHOOLDAY_RELEASE_NOTES", "\"$escapedNotes\"")
    }
    buildTypes.getByName("release") {
        isMinifyEnabled = true
        isShrinkResources = true
        proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        // AGP includes available exact-build native symbol tables in the AAB.
        // Already stripped third-party libraries cannot be reconstructed.
        ndk { debugSymbolLevel = "SYMBOL_TABLE" }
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
tasks.named("preBuild").configure { dependsOn(registrationCatalogue) }
kotlin { jvmToolchain(17) }
dependencies {
    implementation("com.google.crypto.tink:tink-android:1.16.0")
    implementation(platform("androidx.compose:compose-bom:2025.04.01"))
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.foundation:foundation")
    implementation("com.google.zxing:core:3.5.3")
    implementation("com.google.android.play:app-update:2.1.0")
    implementation("com.android.billingclient:billing:8.1.0")
    implementation("com.google.firebase:firebase-messaging:24.1.2")
    implementation("androidx.print:print:1.0.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
