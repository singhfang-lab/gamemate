import SwiftUI
import AVFoundation

@main
struct GameMateApp: App {
    init() {
        // 她的声音走扬声器，同时能收麦克风；和游戏声音混在一起不打断
        let s = AVAudioSession.sharedInstance()
        try? s.setCategory(.playAndRecord, mode: .videoChat, options: [.defaultToSpeaker, .allowBluetooth, .mixWithOthers])
        try? s.setActive(true)
    }
    var body: some Scene {
        WindowGroup { Root().preferredColorScheme(.dark) }
    }
}

struct Root: View {
    @StateObject private var page = Page()
    private let bg = Color(red: 15 / 255, green: 16 / 255, blue: 34 / 255)
    var body: some View {
        ZStack {
            bg.ignoresSafeArea()
            Web(page: page).ignoresSafeArea(.keyboard).opacity(page.state == .ready ? 1 : 0)
            if page.state == .loading { ProgressView().tint(.white) }
            if page.state == .failed {
                VStack(spacing: 16) {
                    Text("Can’t reach GameMate\n连不上 GameMate").multilineTextAlignment(.center).foregroundStyle(.white)
                    Text("Check your connection and try again.\n检查一下网络再试。").font(.footnote).multilineTextAlignment(.center).foregroundStyle(.white.opacity(0.7))
                    Button("Try again · 再试一次") { page.load() }.buttonStyle(.borderedProminent)
                }.padding(32)
            }
        }
        .onAppear { UIApplication.shared.isIdleTimerDisabled = true } // 手机立在旁边时不熄屏
    }
}
