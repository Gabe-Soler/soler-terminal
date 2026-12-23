# Command Mode's voice

Two things from one package:

- **A helper for the orchestrator chat.** Build it once with `./build.sh`, then press **Talk** in the chat (⌃⌘J). The chat server runs it while voice is on. It gets no access to Soler, and it quits, closing the microphone, when voice is turned off, the chat is closed or the server stops. The microphone is also closed while the chat is muted (⌥M) or hidden. If a reply is playing it's ignored at once, and closed when the reply ends.
- **A standalone app** for trying the voice and timing it.

```bash
./build.sh --open
```

It works through speakers or headphones. While a reply plays, it's removed from what the microphone hears. With the volume high, speak up to interrupt.

| Step | What does it | Where |
| --- | --- | --- |
| Notice speech | Silero (MIT) | On this Mac |
| Speech to text, and whether a sentence is complete | Parakeet Unified 0.6B (CC BY 4.0) | On this Mac |
| Remove its own voice while it speaks | LocalVQE (Apache 2.0) | On this Mac |
| Reply | Claude Code, using your plan | Gets the text only |
| Speak | Kyutai Pocket TTS, "Stuart Bell" voice (CC BY 4.0) | On this Mac |

The standalone app is a separate chat with no tools, so it can't start work or see your projects.

`.build/release/SolerVoice --measure` holds a silent conversation with a computer voice and prints the delays.
The wait is timed from the last word to the first sound handed to the speakers. Bluetooth headphones add their own delay.

Cleaning the sound makes short answers easier to mishear, so outside a reply the microphone is used as it is.

`swift test --disable-keychain --disable-netrc` checks quiet voices, noisy rooms and talking over a reply, using computer voices in pretend rooms.

The end-of-turn model FluidAudio offers (Parakeet EOU) missed some finished sentences and cut off unfinished ones, so it isn't used.
