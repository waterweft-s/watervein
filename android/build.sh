#!/usr/bin/env bash
# 水脉 · Android APK 构建脚本（不依赖 Gradle / Android Studio）
#
# 用法：
#   bash android/build.sh            # 只构建 android/dist/水脉-vX.Y.Z.apk
#   bash android/build.sh --publish  # 额外把 APK 复制到 public/download/，随 GitHub Pages 发布供手机下载
#
# 原理：
#   1. 用 Vite 以 base=/ 构建前端，产物放进 android/app/src/main/assets/www
#   2. aapt2 编译资源、链接基础 APK（含 assets）
#   3. javac + d8 生成 classes.dex
#   4. 打包 dex、zipalign 对齐、apksigner 签名
#
# 需要：Node.js、JDK（17+，带 keytool）、Python 3、curl（首次会自动下载 Android build-tools 与 platform）
# 可用环境变量 WATERVEIN_ANDROID_SDK 指定 SDK 目录（默认 ../.android-build/sdk）。

set -euo pipefail

ANDROID_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$ANDROID_DIR/.." && pwd)"
BUILD_DIR="$ANDROID_DIR/build"
DIST_DIR="$ANDROID_DIR/dist"
SDK="${WATERVEIN_ANDROID_SDK:-$(cd "$ROOT/.." && pwd)/.android-build/sdk}"
BT_VERSION="35.0.0"
PLATFORM="android-35"
MANIFEST="$ANDROID_DIR/app/src/main/AndroidManifest.xml"
KS="$ANDROID_DIR/signing/watervein.keystore"
KS_ALIAS="watervein"
KS_PASS="watervein"

PUBLISH=0
[ "${1:-}" = "--publish" ] && PUBLISH=1

VERSION_NAME=$(grep -o 'android:versionName="[^"]*"' "$MANIFEST" | sed 's/.*="\(.*\)"/\1/')
APK_NAME="水脉-v${VERSION_NAME}.apk"

# 选择平台对应的可执行文件后缀
case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) BT_SUBDIR="windows"; BIN_EXT=".bat"; EXE_EXT=".exe"; ZIP_OS="windows" ;;
  Darwin) BT_SUBDIR="mac"; BIN_EXT=""; EXE_EXT=""; ZIP_OS="macosx" ;;
  *) BT_SUBDIR="linux"; BIN_EXT=""; EXE_EXT=""; ZIP_OS="linux" ;;
esac

PY=$(command -v python3 || command -v python || true)
if [ -z "$PY" ]; then echo "缺少 Python 3" >&2; exit 1; fi

# ---------- 0. 准备构建工具 ----------
ensure_sdk() {
  if [ -f "$SDK/build-tools/$BT_VERSION/aapt2$EXE_EXT" ] && [ -f "$SDK/platforms/$PLATFORM/android.jar" ]; then
    return 0
  fi
  echo "== 首次构建：下载 Android build-tools $BT_VERSION 与 platform $PLATFORM ..."
  mkdir -p "$SDK/.download" "$SDK/build-tools" "$SDK/platforms"
  local bt_url="https://dl.google.com/android/repository/build-tools_r35_${ZIP_OS}.zip"
  local plat_url="https://dl.google.com/android/repository/platform-35_r02.zip"
  if [ "$ZIP_OS" = "windows" ]; then
    bt_url="https://dl.google.com/android/repository/build-tools_r35_windows.zip"
  elif [ "$ZIP_OS" = "macosx" ]; then
    bt_url="https://dl.google.com/android/repository/build-tools_r35-macosx.zip"
  else
    bt_url="https://dl.google.com/android/repository/build-tools_r35_linux.zip"
  fi
  curl -fL --retry 3 -o "$SDK/.download/bt.zip" "$bt_url"
  curl -fL --retry 3 -o "$SDK/.download/plat.zip" "$plat_url"
  "$PY" - "$SDK" "$BT_VERSION" <<'EOF'
import os, shutil, sys, zipfile
sdk, bt_version = sys.argv[1], sys.argv[2]
tmp = os.path.join(sdk, '.download')
def extract(zip_path, dest):
    tmp_dir = os.path.join(tmp, 'x')
    shutil.rmtree(tmp_dir, ignore_errors=True)
    with zipfile.ZipFile(zip_path) as z:
        z.extractall(tmp_dir)
    entries = os.listdir(tmp_dir)
    top = os.path.join(tmp_dir, entries[0])
    if os.path.isdir(top) and len(entries) == 1:
        src = top
    else:
        src = tmp_dir
    shutil.rmtree(dest, ignore_errors=True)
    shutil.move(src, dest)
extract(os.path.join(tmp, 'bt.zip'), os.path.join(sdk, 'build-tools', bt_version))
extract(os.path.join(tmp, 'plat.zip'), os.path.join(sdk, 'platforms', 'android-35'))
shutil.rmtree(tmp, ignore_errors=True)
print('SDK 就绪:', sdk)
EOF
}

ensure_sdk

BT="$SDK/build-tools/$BT_VERSION"
PLATFORM_JAR="$SDK/platforms/$PLATFORM/android.jar"
AAPT2="$BT/aapt2$EXE_EXT"
ZIPALIGN="$BT/zipalign$EXE_EXT"
D8="$BT/d8$BIN_EXT"
APKSIGNER="$BT/apksigner$BIN_EXT"

# ---------- 1. 构建前端资源 ----------
echo "== [1/6] 构建前端（base=/，输出到 assets/www）"
cd "$ROOT"
MSYS_NO_PATHCONV=1 npx vite build --base=/ --outDir android/app/src/main/assets/www --emptyOutDir

# ---------- 2. 编译资源并链接 ----------
echo "== [2/6] aapt2 编译资源 / 链接 APK"
rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR/gen" "$BUILD_DIR/classes" "$BUILD_DIR/dex" "$DIST_DIR"
"$AAPT2" compile --dir "$ANDROID_DIR/app/src/main/res" -o "$BUILD_DIR/res.zip"
"$AAPT2" link \
  -o "$BUILD_DIR/base.apk" \
  -I "$PLATFORM_JAR" \
  --manifest "$MANIFEST" \
  --java "$BUILD_DIR/gen" \
  -A "$ANDROID_DIR/app/src/main/assets" \
  -0 arsc \
  --auto-add-overlay \
  "$BUILD_DIR/res.zip"

# ---------- 3. 编译 Java ----------
echo "== [3/6] javac 编译 Java 源码"
JAVAC="javac"
if [ -n "${JAVA_HOME:-}" ] && [ -x "$JAVA_HOME/bin/javac" ]; then JAVAC="$JAVA_HOME/bin/javac"; fi
"$JAVAC" --release 8 -Xlint:-options -encoding UTF-8 -cp "$PLATFORM_JAR" -d "$BUILD_DIR/classes" \
  "$BUILD_DIR/gen/com/watervein/app/R.java" \
  "$ANDROID_DIR/app/src/main/java/com/watervein/app/MainActivity.java"

# ---------- 4. 生成 dex ----------
echo "== [4/6] d8 生成 classes.dex"
CLASS_FILES=$(find "$BUILD_DIR/classes" -name '*.class' | tr '\n' ' ')
"$D8" --release --min-api 24 --lib "$PLATFORM_JAR" --output "$BUILD_DIR/dex" $CLASS_FILES

# ---------- 5. 合并 dex ----------
echo "== [5/6] 打包 classes.dex"
"$PY" - "$BUILD_DIR/base.apk" "$BUILD_DIR/dex/classes.dex" "$BUILD_DIR/unsigned.apk" <<'EOF'
import sys, zipfile
base, dex_path, out = sys.argv[1:4]
zin = zipfile.ZipFile(base)
zout = zipfile.ZipFile(out, 'w')
for item in zin.infolist():
    data = zin.read(item.filename)
    zi = zipfile.ZipInfo(item.filename, date_time=item.date_time)
    zi.compress_type = item.compress_type
    zi.external_attr = item.external_attr
    zout.writestr(zi, data)
zi = zipfile.ZipInfo('classes.dex', date_time=(2026, 1, 1, 0, 0, 0))
zi.compress_type = zipfile.ZIP_DEFLATED
zout.writestr(zi, open(dex_path, 'rb').read())
zout.close()
zin.close()
EOF

# ---------- 6. 对齐并签名 ----------
echo "== [6/6] zipalign + apksigner"
if [ ! -f "$KS" ]; then
  echo "== 生成签名密钥（keystore 缺失时自动创建，请妥善保存，后续升级必须使用同一密钥）"
  mkdir -p "$(dirname "$KS")"
  KEYTOOL="keytool"
  if [ -n "${JAVA_HOME:-}" ] && [ -x "$JAVA_HOME/bin/keytool" ]; then KEYTOOL="$JAVA_HOME/bin/keytool"; fi
  "$KEYTOOL" -genkeypair -keystore "$KS" -alias "$KS_ALIAS" -keyalg RSA -keysize 2048 -validity 10950 \
    -storepass "$KS_PASS" -keypass "$KS_PASS" \
    -dname "CN=Watervein, OU=Watervein, O=Watervein, L=Beijing, ST=Beijing, C=CN" -storetype PKCS12
fi
"$ZIPALIGN" -p -f 4 "$BUILD_DIR/unsigned.apk" "$BUILD_DIR/aligned.apk"
"$APKSIGNER" sign \
  --ks "$KS" --ks-key-alias "$KS_ALIAS" \
  --ks-pass "pass:$KS_PASS" --key-pass "pass:$KS_PASS" \
  --v4-signing-enabled false \
  --out "$DIST_DIR/$APK_NAME" \
  "$BUILD_DIR/aligned.apk"

echo "== 完成：$DIST_DIR/$APK_NAME"

if [ "$PUBLISH" = "1" ]; then
  mkdir -p "$ROOT/public/download"
  cp "$DIST_DIR/$APK_NAME" "$ROOT/public/download/$APK_NAME"
  echo "== 已复制到 public/download/$APK_NAME（随 GitHub Pages 发布）"
fi
