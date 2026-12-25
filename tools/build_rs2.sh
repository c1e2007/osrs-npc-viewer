#!/usr/bin/env bash
# Builds data/<name>/ from an RS2-era cache folder (main_file_cache.dat2 + idx files).
# Run tools/build.sh first once; it leaves compiled classes in $WORK/classes.
# Usage: WORK=<dir from build.sh> tools/build_rs2.sh <cache-folder> <name>
set -euo pipefail
CACHE="$1"; NAME="$2"
HERE="$(cd "$(dirname "$0")" && pwd)"
SITE="$(dirname "$HERE")"
python3 -I "$HERE/disk2raw.py" "$CACHE" "$WORK/raw-$NAME" 0,1,2,7,16,18,20
python3 -I "$HERE/defs_rs2.py" "$WORK/raw-$NAME" "$WORK/out-$NAME"
java -Xmx6g -cp "$WORK/classes" ModelsAndThumbs "$WORK/raw-$NAME" "$WORK/out-$NAME" "$WORK/out-$NAME/items.txt"
rm -rf "$SITE/data/$NAME"; mkdir -p "$SITE/data/$NAME"
cp -r "$WORK/out-$NAME/"{m,fr,fm,anims,npcs.json,locs.json,textures.json} "$SITE/data/$NAME/"
python3 -I "$HERE/towebp.py" "$WORK/out-$NAME/thumbs" "$SITE/data/$NAME/thumbs"
echo "done; add $NAME to data/caches.json"
