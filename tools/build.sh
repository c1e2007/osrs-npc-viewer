#!/usr/bin/env bash
# Rebuilds everything in data/ from an OSRS cache.
# Needs: git, python3 (with Pillow), a JDK (17+).
# Usage: tools/build.sh <cache-tag>   e.g. tools/build.sh 2026-12-16-rev243
set -euo pipefail
TAG="${1:-2026-12-16-rev243}"
HERE="$(cd "$(dirname "$0")" && pwd)"
SITE="$(dirname "$HERE")"
WORK="${WORK:-$(mktemp -d)}"
echo "working in $WORK"

# 1. cache (flat files from github.com/abextm/osrs-cache)
git clone --depth 1 --branch "$TAG" https://github.com/abextm/osrs-cache "$WORK/cache"
python3 -I "$HERE/flat2raw.py" "$WORK/cache" "$WORK/raw" 0,1,2,7,9

# 2. RuneLite cache decoders (BSD-2), compiled without lombok
git clone --depth 1 --filter=blob:none --sparse https://github.com/runelite/runelite "$WORK/rl"
git -C "$WORK/rl" sparse-checkout set cache/src/main/java/net/runelite/cache
SRC="$WORK/jsrc"; R=net/runelite/cache
mkdir -p "$SRC"
( cd "$WORK/rl/cache/src/main/java"
  for f in $R/definitions/loaders/{ModelLoader,FrameLoader,FramemapLoader,SequenceLoader,ObjectLoader,TextureLoader,NpcLoader,EntityOpsLoader,SpotAnimLoader}.java \
           $R/definitions/{ModelDefinition,FrameDefinition,FramemapDefinition,SequenceDefinition,ObjectDefinition,TextureDefinition,NpcDefinition,SpotAnimDefinition}.java \
           $R/io/InputStream.java $R/models/{CircularAngle,FaceNormal,VertexNormal,JagexColor,Vector3f}.java $R/EntityOpsDefinition.java; do
    mkdir -p "$SRC/$(dirname "$f")"; cp "$f" "$SRC/$f"; done )
python3 "$HERE/patch_runelite.py" "$SRC"
mkdir -p "$WORK/classes"
javac -nowarn -d "$WORK/classes" $(find "$SRC" -name '*.java')
javac -nowarn -cp "$WORK/classes" -d "$WORK/classes" "$HERE"/{Extractor,Renderer,RsDecode,RsExtractor,FxExtractor}.java

# 3. extract
java -Xmx6g -cp "$WORK/classes" Extractor "$WORK/raw" "$WORK/data"
# only the OSRS files: data/rs736 and data/rs2013 come from build-rs.sh
rm -rf "$SITE"/data/{m,fr,fm,anims,thumbs,fx} "$SITE"/data/*.json; mkdir -p "$SITE/data"
cp -r "$WORK/data/m" "$WORK/data/fr" "$WORK/data/fm" "$WORK/data/anims" "$WORK/data/"*.json "$SITE/data/"
python3 -I "$HERE/towebp.py" "$WORK/data/thumbs" "$SITE/data/thumbs"

# 4. effects
java -Xmx6g -cp "$WORK/classes" FxExtractor osrs "$WORK/raw" "$SITE/data"
python3 -I "$HERE/towebp.py" "$SITE/data/fx/thumbs" "$WORK/fxthumbs"
rm -rf "${SITE:?}/data/fx/thumbs"; mv "$WORK/fxthumbs" "$SITE/data/fx/thumbs"

# combat animations and effect types for all three caches (names come from RuneLite)
mkdir -p "$WORK/names"
for f in AnimationID SpotanimID; do
  curl -sSf -o "$WORK/names/$f.java" "https://raw.githubusercontent.com/runelite/runelite/master/runelite-api/src/main/java/net/runelite/api/gameval/$f.java"
done
python3 -I "$HERE/classify.py" "$WORK/names" "$SITE"
echo "done"
