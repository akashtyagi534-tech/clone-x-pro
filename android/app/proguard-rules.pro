# Keep Capacitor plugin classes and annotations for R8 release builds
-keep class com.clonex.pro.NativeAiHttpPlugin { *; }
-keepclassmembers class * extends com.getcapacitor.Plugin {
    @com.getcapacitor.PluginMethod <methods>;
}
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
