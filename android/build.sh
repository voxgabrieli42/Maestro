#!/usr/bin/env bash
# Compila el APK sin Android Studio: aapt, javac, dx, zipalign y apksigner (paquetes de Ubuntu).
# ANDROID_JAR: android.jar del SDK, o android-all de Robolectric (Maven Central). KEYSTORE/KSPASS: clave de firma.
set -euo pipefail; cd "$(dirname "$0")"; O=../build/android; rm -rf "$O"; mkdir -p "$O"/{cls,assets}
: "${ANDROID_JAR:?}" "${KEYSTORE:?}" "${KSPASS:?}"
cp -r ../dist/web "$O/assets/web"
javac -nowarn -source 8 -target 8 -encoding UTF-8 -bootclasspath "$ANDROID_JAR:${RT_JAR:-/usr/lib/jvm/java-8-openjdk-amd64/jre/lib/rt.jar}" -d "$O/cls" src/app/partituraviva/*.java
dalvik-exchange --dex --min-sdk-version=26 --output="$O/classes.dex" "$O/cls"
aapt package -f -M AndroidManifest.xml -S res -A "$O/assets" -I "$ANDROID_JAR" -F "$O/raw.apk"
(cd "$O" && aapt add raw.apk classes.dex >/dev/null)
zipalign -f 4 "$O/raw.apk" "$O/aligned.apk"
apksigner sign --ks "$KEYSTORE" --ks-pass env:KSPASS --min-sdk-version 26 --out "$O/PartituraViva-0.1.0-android.apk" "$O/aligned.apk"
apksigner verify --verbose "$O/PartituraViva-0.1.0-android.apk"
