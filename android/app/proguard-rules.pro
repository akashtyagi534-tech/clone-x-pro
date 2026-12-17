# Keep Capacitor plugin classes and annotations for R8 release builds
-keep class com.clonex.pro.NativeAiHttpPlugin { *; }
-keep class com.clonex.pro.NativeSpeechPlugin { *; }
-keepclassmembers class * extends com.getcapacitor.Plugin {
    @com.getcapacitor.PluginMethod <methods>;
    @com.getcapacitor.annotation.ActivityCallback <methods>;
}
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
