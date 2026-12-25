#!/usr/bin/env bash
# Rebuilds data/rs736 and data/rs2013 from two RuneScape caches in the OpenRS2 Archive.
# Needs: curl, git, python3 (with Pillow), a JDK (17+), about 10 GB of free disk.
# Usage: tools/build-rs.sh
# Set ZIPS to a folder holding 313.zip and 285.zip to skip the download.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SITE="$(dirname "$HERE")"
WORK="${WORK:-$(mktemp -d)}"
echo "working in $WORK"

# 1. caches: OpenRS2 id 313 is build 736, id 285 is 22 June 2013
for id in 313 285; do
  zip="${ZIPS:-$WORK}/$id.zip"
  [ -f "$zip" ] || curl -sSf -o "$zip" "https://archive.openrs2.org/caches/runescape/$id/disk.zip"
  python3 -I -c 'import zipfile,sys;zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])' "$zip" "$WORK/disk$id"
  python3 -I "$HERE/disk2raw.py" "$WORK/disk$id/cache" "$WORK/raw$id"
done

# 2. RuneLite model class and helpers shared with the OSRS build
git clone --depth 1 --filter=blob:none --sparse https://github.com/runelite/runelite "$WORK/rl"
git -C "$WORK/rl" sparse-checkout set cache/src/main/java/net/runelite/cache
SRC="$WORK/jsrc"; R=net/runelite/cache
( cd "$WORK/rl/cache/src/main/java"
  for f in $R/definitions/loaders/{ModelLoader,FrameLoader,FramemapLoader,SequenceLoader,ObjectLoader,TextureLoader,NpcLoader,EntityOpsLoader,SpotAnimLoader}.java \
           $R/definitions/{ModelDefinition,FrameDefinition,FramemapDefinition,SequenceDefinition,ObjectDefinition,TextureDefinition,NpcDefinition,SpotAnimDefinition}.java \
           $R/io/InputStream.java $R/models/{CircularAngle,FaceNormal,VertexNormal,JagexColor,Vector3f}.java $R/EntityOpsDefinition.java; do
    mkdir -p "$SRC/$(dirname "$f")"; cp "$f" "$SRC/$f"; done )
python3 "$HERE/patch_runelite.py" "$SRC"
mkdir -p "$WORK/classes"
javac -nowarn -d "$WORK/classes" $(find "$SRC" -name '*.java')
javac -nowarn -cp "$WORK/classes" -d "$WORK/classes" "$HERE"/{Extractor,Renderer,RsDecode,RsExtractor,FxExtractor}.java

# 3. extract. Both use the material colours of build 736.
extract() { # <cache id> <site folder> [--header]
  java -Xmx8g -cp "$WORK/classes" RsExtractor "$WORK/raw$1" "$WORK/$2" "$WORK/raw313" ${3:-}
  python3 -I "$HERE/towebp.py" "$WORK/$2/thumbs" "$WORK/$2/webp"
  rm -rf "$WORK/$2/thumbs"; mv "$WORK/$2/webp" "$WORK/$2/thumbs"
  rm -rf "${SITE:?}/data/$2"; cp -r "$WORK/$2" "$SITE/data/$2"
  local mode=rs; [ -n "${3:-}" ] && mode=rs-header
  java -Xmx8g -cp "$WORK/classes" FxExtractor $mode "$WORK/raw$1" "$SITE/data/$2"
  python3 -I "$HERE/towebp.py" "$SITE/data/$2/fx/thumbs" "$WORK/$2/fxthumbs"
  rm -rf "${SITE:?}/data/$2/fx/thumbs"; mv "$WORK/$2/fxthumbs" "$SITE/data/$2/fx/thumbs"
}
extract 313 rs736
extract 285 rs2013 --header

# combat animations and effect types for all three caches (names come from RuneLite)
mkdir -p "$WORK/names"
for f in AnimationID SpotanimID; do
  curl -sSf -o "$WORK/names/$f.java" "https://raw.githubusercontent.com/runelite/runelite/master/runelite-api/src/main/java/net/runelite/api/gameval/$f.java"
done
python3 -I "$HERE/classify.py" "$WORK/names" "$SITE"
echo "done"
