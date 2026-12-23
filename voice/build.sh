#!/bin/sh
# Builds "Soler Voice Test.app" in build/. Usage: ./build.sh [--open]
set -eu
cd "$(dirname "$0")"
./fetch.sh
models="$HOME/Library/Application Support/FluidAudio/Models"
./models.sh silero-vad-coreml "$models/silero-vad-coreml" '^silero-vad-unified-256ms-v6\.2\.1\.mlmodelc/'
./models.sh parakeet-unified-en-0.6b-coreml "$models/parakeet-unified-en-0.6b" '^(parakeet_unified_(encoder_int8|decoder|joint_decision_single_step|preprocessor)\.mlmodelc/|vocab\.json|config\.json|metadata\.json)'
./models.sh localvqe-coreml "$models/localvqe-coreml" '^localvqe-v1\.3-4\.8M-16ms\.mlmodelc/'
./models.sh pocket-tts-coreml "$HOME/.cache/fluidaudio/Models/pocket-tts" '^v2\.1/english_2026-10/(manifest\.json$|constants_bin/|(cond_prefill|flow_decoder_fused|flowlm_step|mimi_decoder)\.mlmodelc/)'
# Everything it downloads is public, so it has no reason to look for passwords.
swift build --disable-keychain --disable-netrc -c release
app="build/Soler Voice Test.app"
rm -rf "$app"
mkdir -p "$app/Contents/MacOS"
cp .build/release/SolerVoice "$app/Contents/MacOS/"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleExecutable</key><string>SolerVoice</string>
  <key>CFBundleIdentifier</key><string>com.gabesoler.soler-voice-test</string>
  <key>CFBundleName</key><string>Soler Voice Test</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>NSMicrophoneUsageDescription</key><string>To hear what you say. The sound is turned into text on this Mac and never leaves it.</string>
</dict></plist>
PLIST
codesign --force --sign - "$app"
echo "Built $app"
if [ "${1:-}" = "--open" ]; then open "$app"; fi
