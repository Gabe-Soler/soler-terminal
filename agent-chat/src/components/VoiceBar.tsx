import { useEffect } from "react";
import { agentChatText, type AgentChatTextKey } from "../i18n";
import type { VoiceAction, VoiceStatus } from "../session";
import { Mic } from "./icons";

const LABEL: Record<Exclude<VoiceStatus["state"], "off">, AgentChatTextKey> = {
  loading: "voiceLoading", listening: "voiceListening", hearing: "voiceHearing", speaking: "voiceSpeaking",
};

/** Shows whether the microphone is on, with the controls for it. */
export function VoiceBar({ voice, running, onAction }: { voice: VoiceStatus; running: boolean; onAction: (action: VoiceAction) => void }) {
  const on = voice.state !== "off";
  useEffect(() => {
    if (!on) return;
    const seen = () => onAction({ visible: document.visibilityState === "visible" });
    const key = (e: KeyboardEvent) => {
      if (e.code !== "KeyM" || !e.altKey || e.metaKey || e.ctrlKey || e.repeat) return;
      e.preventDefault();
      onAction({ muted: !voice.muted });
    };
    seen();
    document.addEventListener("visibilitychange", seen);
    window.addEventListener("keydown", key);
    return () => { document.removeEventListener("visibilitychange", seen); window.removeEventListener("keydown", key); };
  }, [on, voice.muted, onAction]);
  if (voice.state === "off") return voice.problem ? <div className="voice-problem" role="alert">{voice.problem}</div> : null;
  const label = voice.state === "listening" && running ? "voiceThinking" : voice.state === "listening" && voice.muted ? "voiceMuted" : LABEL[voice.state];
  return (
    <div className={`voice-bar ${voice.muted ? "muted" : voice.state}`}>
      <Mic off={voice.muted} />
      <span className="voice-state" role="status">{agentChatText(label)}</span>
      <button type="button" aria-pressed={voice.muted} onClick={() => onAction({ muted: !voice.muted })}>
        {agentChatText(voice.muted ? "voiceUnmute" : "voiceMute")} <kbd>⌥M</kbd>
      </button>
      <button type="button" onClick={() => onAction({ on: false })}>{agentChatText("voiceEnd")}</button>
    </div>
  );
}
