#!/bin/sh
# Gets just the pinned release of FluidAudio. Its full history is very large, and Swift would download all of it.
set -eu
cd "$(dirname "$0")"
VERSION=v0.18.8
[ "$(cat .deps/version 2>/dev/null)" = "$VERSION" ] && exit 0
rm -rf .deps && mkdir .deps
git -c advice.detachedHead=false clone -q --depth 1 --branch "$VERSION" https://github.com/FluidInference/FluidAudio.git .deps/FluidAudio
# Drop its number-formatting library, a 94 MB download this app doesn't use. Swift fetches it even when it's switched off.
perl -0pi -e 's/\.target\(\s*name: "NemoTextProcessing",.*?\)\s*\),//s; s/\.binaryTarget\(\s*name: "NemoTextProcessing",.*?\n        \),//s' .deps/FluidAudio/Package@swift-6.2.swift
if grep -q 'binaryTarget' .deps/FluidAudio/Package@swift-6.2.swift; then echo "FluidAudio's package file has changed; update fetch.sh" >&2; exit 1; fi
echo "$VERSION" > .deps/version
