#!/bin/sh
# Downloads the speech models directly. FluidAudio would fetch them itself, but many times slower.
# usage: models.sh <Hugging Face repo> <folder> <pattern of files to get>
set -eu
# Big files come in 8 MB pieces, eight at a time, because one connection can slow to a crawl.
PIECE=8388608
curl -sfL "https://huggingface.co/api/models/FluidInference/$1?blobs=true" | /usr/bin/python3 -I -c '
import json, re, sys
for file in json.load(sys.stdin)["siblings"]:
    name = file["rfilename"]
    if re.search(sys.argv[1], name) and ".." not in name and not re.search(r"[^\w./-]", name): print(name, file["size"])' "$3" |
while read -r file size; do
  to="$2/$file" url="https://huggingface.co/FluidInference/$1/resolve/main/$file"
  [ -f "$to" ] && [ "$(stat -f %z "$to")" = "$size" ] && continue
  mkdir -p "$to.pieces"
  count=$(((size + PIECE - 1) / PIECE))
  seq -f %06g 0 $((count > 0 ? count - 1 : 0)) | URL="$url" PIECES="$to.pieces" PIECE=$PIECE xargs -P 8 -I{} sh -c '
    piece="$PIECES/{}"; from=$(expr {} \* $PIECE); until [ -f "$piece" ]; do
      curl -sfL --speed-limit 100000 --speed-time 8 -r "$from-$((from + PIECE - 1))" -o "$piece.part" "$URL" && mv "$piece.part" "$piece" || sleep 1
    done'
  cat "$to.pieces"/* > "$to.whole"
  [ "$(stat -f %z "$to.whole")" = "$size" ] || { echo "$file arrived incomplete" >&2; exit 1; }
  mv "$to.whole" "$to"
  rm -r "$to.pieces"
done
