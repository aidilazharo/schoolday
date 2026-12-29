# Keep the dynamically named, manifest-declared World activity.
# Retain dependency consumer rules; do not disable shrinking globally.
-keep,allowoptimization class com.schoolday.app.OfflineWorldActivity { public <init>(); }
