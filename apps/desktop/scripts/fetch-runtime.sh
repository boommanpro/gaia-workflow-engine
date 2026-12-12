#!/usr/bin/env bash
# fetch-runtime.sh —— 构建期获取内嵌 JDK 21（2026-12-12 桌面运行时提案 A1）。
#
# 产物：apps/desktop/runtime/<os>-<arch>/（JDK 目录）+ runtime-manifest.json
# 来源：Adoptium API（Temurin 21, JRE? 不——必须完整 JDK：代码节点编译走
#       ToolProvider.getSystemJavaCompiler()，纯 JRE 返回 null）。
# 校验：Adoptium 元数据自带 SHA256 清单（checksum API），下载后强校验，失败即中止打包。
#
# 环境变量：
#   GAIA_SKIP_RUNTIME=1   跳过获取（复用已有 runtime/，快速迭代）
#   GAIA_RUNTIME_DIR      覆盖输出目录（默认 apps/desktop/runtime）

set -euo pipefail

DESKTOP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
RUNTIME_DIR="${GAIA_RUNTIME_DIR:-$DESKTOP_DIR/runtime}"
JAVA_MAJOR=21
IMAGE_TYPE="jdk"   # 完整 JDK：jdk.compiler 模块必须存在（见 proposal A）

OS="$(uname -s)"
ARCH="$(uname -m)"
case "$OS" in
  Darwin) os_name="mac" ;;
  Linux) os_name="linux" ;;
  MINGW*|MSYS*|CYGWIN*) os_name="windows" ;;
  *) echo "[fetch-runtime] 不支持的平台: $OS" >&2; exit 1 ;;
esac
case "$ARCH" in
  arm64|aarch64) arch_name="aarch64" ;;
  x86_64) arch_name="x64" ;;
  *) echo "[fetch-runtime] 不支持的架构: $ARCH" >&2; exit 1 ;;
esac

TARGET_DIR="$RUNTIME_DIR/$os_name-$arch_name"
MANIFEST="$RUNTIME_DIR/runtime-manifest.json"

if [ "${GAIA_SKIP_RUNTIME:-0}" = "1" ]; then
  echo "[fetch-runtime] GAIA_SKIP_RUNTIME=1，跳过（复用 $TARGET_DIR）"
  [ -d "$TARGET_DIR" ] || { echo "[fetch-runtime] 复用目录不存在：$TARGET_DIR" >&2; exit 1; }
  exit 0
fi

mkdir -p "$TARGET_DIR"

# Adoptium API：自然语言定位 latest GA temurin ${JAVA_MAJOR} 完整 JDK
API_URL="https://api.adoptium.net/v3/assets/latest/${JAVA_MAJOR}/hotspot?architecture=${arch_name}&image_type=${IMAGE_TYPE}&os=${os_name}&vendor=eclipse"
echo "[fetch-runtime] 查询 Adoptium: $API_URL"

METADATA=$(curl -fsSL --retry 3 "$API_URL")
DOWNLOAD_URL=$(printf '%s' "$METADATA" | /usr/bin/env python3 -c "
import json,sys
data=json.load(sys.stdin)
for item in data:
    b=item.get('binary',{})
    pkg=b.get('package',{})
    link=pkg.get('link')
    if link:
        print(link); break
")
CHECKSUM=$(printf '%s' "$METADATA" | /usr/bin/env python3 -c "
import json,sys
data=json.load(sys.stdin)
for item in data:
    b=item.get('binary',{})
    cs=b.get('package',{}).get('checksum')
    if cs:
        print(cs); break
")
VERSION=$(printf '%s' "$METADATA" | /usr/bin/env python3 -c "
import json,sys
data=json.load(sys.stdin)
for item in data:
    print(item.get('release_name','unknown')); break
")

if [ -z "$DOWNLOAD_URL" ]; then
  echo "[fetch-runtime] 未取到下载链接" >&2
  exit 1
fi
if [ -z "$CHECKSUM" ]; then
  echo "[fetch-runtime] 未取到 SHA256（Adoptium 元数据缺 checksum）" >&2
  exit 1
fi

EXT="tar.gz"
case "$os_name" in windows) EXT="zip" ;; esac
ARCHIVE="$RUNTIME_DIR/temurin-${VERSION}-${os_name}-${arch_name}.${EXT}"

echo "[fetch-runtime] 下载 $DOWNLOAD_URL"
curl -fSL --retry 3 -o "$ARCHIVE" "$DOWNLOAD_URL"

# SHA256 强校验（P-06/P-04：失败即中止，不静默换源）
ACTUAL=$(shasum -a 256 "$ARCHIVE" | awk '{print $1}')
if [ "$ACTUAL" != "$CHECKSUM" ]; then
  echo "[fetch-runtime] SHA256 校验失败：期望 $CHECKSUM 实际 $ACTUAL" >&2
  rm -f "$ARCHIVE"
  exit 1
fi
echo "[fetch-runtime] SHA256 校验通过"

# 解压到临时目录再搬入（幂等：清掉旧内容）
STAGE="$RUNTIME_DIR/.stage-$os_name-$arch_name"
rm -rf "$STAGE" && mkdir -p "$STAGE"
tar -xzf "$ARCHIVE" -C "$STAGE"
rm -rf "$TARGET_DIR"
# mac 保留 Contents/Home 标准布局（运行时 bundledJavaPath 按 darwin 惯例找 Contents/Home/bin/java）；
# win/linux 直接搬 JDK 根
if [ "$os_name" = "mac" ]; then
  CONTENTS_DIR=$(find "$STAGE" -maxdepth 4 -type d -path "*Contents/Home" | head -1 | xargs dirname)
  mkdir -p "$TARGET_DIR"
  mv "$CONTENTS_DIR" "$TARGET_DIR/Contents"
else
  JDK_ROOT=$(find "$STAGE" -maxdepth 4 -type d -name bin | head -1 | xargs dirname)
  mv "$JDK_ROOT" "$TARGET_DIR"
fi
rm -rf "$STAGE" "$ARCHIVE"

# 编译器存在性验收（A2）：内嵌物必须含 jdk.compiler 模块
JAVA_BIN="$TARGET_DIR/bin/java"
if [ -x "$TARGET_DIR/Contents/Home/bin/java" ]; then
  JAVA_BIN="$TARGET_DIR/Contents/Home/bin/java"
fi
if ! "$JAVA_BIN" --list-modules 2>/dev/null | grep -q "jdk.compiler"; then
  echo "[fetch-runtime] 验收失败：内嵌运行时缺少 jdk.compiler 模块（代码节点编译不可用）" >&2
  exit 1
fi

cat > "$MANIFEST" <<EOF
{
  "javaMajor": $JAVA_MAJOR,
  "imageType": "$IMAGE_TYPE",
  "releaseName": "$VERSION",
  "source": "Adoptium (eclipse-temurin)",
  "downloadUrl": "$DOWNLOAD_URL",
  "sha256": "$CHECKSUM",
  "platforms": ["$os_name-$arch_name"],
  "fetchedAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
}
EOF
echo "[fetch-runtime] 完成：${TARGET_DIR}（${VERSION}，清单 ${MANIFEST}）"
