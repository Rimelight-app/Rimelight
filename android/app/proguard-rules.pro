# kotlinx.serialization
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.**
-keepclassmembers @kotlinx.serialization.Serializable class com.tonihk00.clearplay.** {
    *** Companion;
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class com.tonihk00.clearplay.**$$serializer { *; }

# Ktor / OkHttp optional platforms
-dontwarn org.slf4j.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**
-dontwarn java.lang.management.**

# Glance (the 1.6.4 home-screen widget) brings WorkManager 2.7.1 and Room 2.2.5. Their own keep rules keep
# these classes but, in R8 full mode, not the no-argument constructors they call by reflection: without
# these lines the release build crashes at start ("Failed to create an instance of WorkDatabase").
-keep class * extends androidx.room.RoomDatabase { <init>(); }
-keep class * extends androidx.work.InputMerger { <init>(); }
# Glance creates a widget button's ActionCallback by its class name (actionRunCallback<T>).
-keep class * implements androidx.glance.appwidget.action.ActionCallback { <init>(); }
