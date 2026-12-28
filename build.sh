#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SDK="${ANDROID_HOME:-/opt/android-sdk}"
BUILD_TOOLS="$SDK/build-tools/35.0.0"
PLATFORM_JAR="$SDK/platforms/android-35/android.jar"

BUILD_DIR="$PROJECT_DIR/build"
rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR/compiled_res" "$BUILD_DIR/gen" "$BUILD_DIR/classes" "$BUILD_DIR/dex" "$BUILD_DIR/out"

echo "1) Compiling Android resources with aapt2..."
"$BUILD_TOOLS/aapt2" compile --dir "$PROJECT_DIR/res" -o "$BUILD_DIR/compiled_res.zip"

echo "2) Linking resources, manifest, and assets..."
"$BUILD_TOOLS/aapt2" link \
  -o "$BUILD_DIR/unsigned.apk" \
  -I "$PLATFORM_JAR" \
  --manifest "$PROJECT_DIR/AndroidManifest.xml" \
  --java "$BUILD_DIR/gen" \
  -A "$PROJECT_DIR/assets" \
  "$BUILD_DIR/compiled_res.zip"

echo "3) Compiling Java sources..."
javac -source 8 -target 8 -Xlint:-options \
  -bootclasspath "$PLATFORM_JAR:$BUILD_TOOLS/core-lambda-stubs.jar" \
  -classpath "$PLATFORM_JAR" \
  -d "$BUILD_DIR/classes" \
  "$BUILD_DIR/gen/com/trueodds/casino/R.java" \
  "$PROJECT_DIR/src/com/trueodds/casino/MainActivity.java"

echo "4) Converting bytecode to classes.dex with d8..."
"$BUILD_TOOLS/d8" \
  --lib "$PLATFORM_JAR" \
  --min-api 26 \
  --output "$BUILD_DIR/dex" \
  $(find "$BUILD_DIR/classes" -name '*.class')

echo "5) Adding classes.dex into APK..."
(
  cd "$BUILD_DIR/dex"
  zip -qj "$BUILD_DIR/unsigned.apk" classes.dex
)

echo "6) Zipaligning APK..."
"$BUILD_TOOLS/zipalign" -f -p 4 "$BUILD_DIR/unsigned.apk" "$BUILD_DIR/aligned.apk"

KEYSTORE="$PROJECT_DIR/debug.keystore"
if [ ! -f "$KEYSTORE" ]; then
  echo "7) Generating local signing keystore..."
  keytool -genkeypair -v \
    -keystore "$KEYSTORE" \
    -storepass android \
    -keypass android \
    -alias trueodds \
    -keyalg RSA \
    -keysize 2048 \
    -validity 10000 \
    -dname "CN=TrueOdds Casino,O=FreePlay,C=US"
fi

OUT_APK="$BUILD_DIR/out/TrueOddsCasino.apk"
echo "8) Signing APK with apksigner..."
"$BUILD_TOOLS/apksigner" sign \
  --ks "$KEYSTORE" \
  --ks-pass pass:android \
  --key-pass pass:android \
  --ks-key-alias trueodds \
  --out "$OUT_APK" \
  "$BUILD_DIR/aligned.apk"

echo "9) Verifying APK signature..."
"$BUILD_TOOLS/apksigner" verify --verbose "$OUT_APK"
ls -lh "$OUT_APK"
echo "SUCCESS: $OUT_APK"
