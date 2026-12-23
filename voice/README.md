# Command Mode's voice

Two things from one package:

- **A helper for the orchestrator chat.** Build it once with `./build.sh`, then press **Talk** in the chat (⌃⌘J). The chat server runs it while voice is on. It gets no access to Soler, and it quits, closing the microphone, when voice is turned off, the chat is closed or the server stops. The microphone is also closed while the chat is muted (⌥M) or hidden.
- **A standalone app** for trying the voice and timing it.

```bash
./build.sh --open
```

Wear headphones with either one: it has no echo removal yet, so through speakers it would hear and interrupt itself.

| Step | What does it | Where |
| --- | --- | --- |
| Notice speech | Silero (MIT) | On this Mac |
| Speech to text, and whether a sentence is complete | Parakeet Unified 0.6B (CC BY 4.0) | On this Mac |
| Reply | Claude Code, using your plan | Gets the text only |
| Speak | Kyutai Pocket TTS, "Stuart Bell" voice (CC BY 4.0) | On this Mac |

The standalone app is a separate chat with no tools, so it can't start work or see your projects.

`.build/release/SolerVoice --measure` holds a silent conversation with a computer voice and prints the delays.
The wait is timed from the last word to the first sound handed to the speakers. Bluetooth headphones add their own delay.

The end-of-turn model FluidAudio offers (Parakeet EOU) missed some finished sentences and cut off unfinished ones, so it isn't used.
