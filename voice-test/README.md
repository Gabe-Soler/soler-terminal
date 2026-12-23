# Voice test

A small app for trying Command Mode's voice, and timing it, before it goes into Soler.

```bash
./build.sh --open
```

Wear headphones: it has no echo removal yet, so through speakers it would hear and interrupt itself.

| Step | What does it | Where |
| --- | --- | --- |
| Notice speech | Silero (MIT) | On this Mac |
| Speech to text, and whether a sentence is complete | Parakeet Unified 0.6B (CC BY 4.0) | On this Mac |
| Reply | Claude Code, using your plan | Gets the text only |
| Speak | Kyutai Pocket TTS, "Stuart Bell" voice (CC BY 4.0) | On this Mac |

It's a separate chat with no tools, so it can't start work or see your projects.

`.build/release/VoiceTest --measure` holds a silent conversation with a computer voice and prints the delays.
The wait is timed from the last word to the first sound handed to the speakers. Bluetooth headphones add their own delay.

The end-of-turn model FluidAudio offers (Parakeet EOU) missed some finished sentences and cut off unfinished ones, so it isn't used.
