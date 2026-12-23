import SwiftUI

struct SolerVoiceApp: App {
    @State private var conversation = Conversation()
    var body: some Scene {
        Window("Soler Voice Test", id: "main") { ConversationView(conversation: conversation) }
            .defaultSize(width: 520, height: 640)
    }
}

struct ConversationView: View {
    @Bindable var conversation: Conversation

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                Image(systemName: icon).foregroundStyle(live ? .red : .secondary).frame(width: 22)
                Text(status).font(.headline)
                Spacer()
                if let typical = conversation.typical {
                    Text("Typical wait \(seconds(typical))").foregroundStyle(.secondary).monospacedDigit()
                }
            }
            .padding()
            Divider()
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 18) {
                    if let problem = conversation.problem { Text(problem).foregroundStyle(.red) }
                    if conversation.turns.isEmpty { Text("Put on headphones, press Start and say something. Talk over the voice to interrupt it.").foregroundStyle(.secondary) }
                    ForEach(conversation.turns) { TurnView(turn: $0) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding()
            }
            .defaultScrollAnchor(.bottom)
            Divider()
            HStack(spacing: 14) {
                Button(conversation.state == .off ? "Start" : "Stop") {
                    if conversation.state == .off { Task { await conversation.start() } } else { conversation.stop() }
                }
                .keyboardShortcut(.defaultAction)
                Toggle("Mute", isOn: $conversation.muted).toggleStyle(.button).keyboardShortcut("m", modifiers: []).disabled(conversation.state == .off)
                Spacer()
                Picker("Effort", selection: $conversation.effort) {
                    Text("Low").tag("low"); Text("Medium").tag("medium"); Text("High").tag("high")
                }.fixedSize()
                Picker("Reply after", selection: $conversation.pause) {
                    ForEach([0.3, 0.5, 0.8, 1.2], id: \.self) { Text("\($0.formatted()) s").tag($0) }
                }.fixedSize().help("How long you have to be quiet before it answers, once it sounds like you've finished")
            }
            .padding()
        }
        .frame(minWidth: 460, minHeight: 360)
    }

    private var live: Bool { !conversation.muted && conversation.state != .off && conversation.state != .loading }
    private var icon: String { live ? "mic.fill" : "mic.slash" }
    private var status: String {
        if conversation.muted, conversation.state != .off { return "Muted" }
        return switch conversation.state {
        case .off: "Off"
        case .loading: "Getting ready…"
        case .listening: "Listening"
        case .hearing: "Hearing you"
        case .thinking: "Thinking"
        case .speaking: "Speaking"
        }
    }
}

private struct TurnView: View {
    let turn: Conversation.Turn
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(turn.said).fontWeight(.medium)
            Text(turn.reply.isEmpty ? "…" : turn.reply).foregroundStyle(.secondary)
            HStack(spacing: 12) {
                if let sound = turn.sound { Text("Wait \(seconds(sound))").bold() }
                if let sent = turn.sent { Text("noticed you'd finished \(seconds(sent))") }
                if let sent = turn.sent, let sentence = turn.sentence { Text("Claude \(seconds(sentence - sent))") }
                if let sound = turn.sound, let sentence = turn.sentence { Text("voice \(seconds(sound - sentence))") }
                if turn.interrupted { Text("interrupted") }
            }
            .font(.caption).monospacedDigit().foregroundStyle(.tertiary)
        }
        .textSelection(.enabled)
    }
}

func seconds(_ time: Duration) -> String { time.formatted(.units(allowed: [.seconds], width: .narrow, fractionalPart: .show(length: 2))) }
