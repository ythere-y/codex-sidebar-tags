import AppKit
import SwiftUI

struct Tag: Decodable {
    let name: String
    let color: String?
}

struct Chat: Decodable {
    let host: String
    let id: String
    let title: String?
    let color: String?
    let tags: [String]
    let progress: String?

    var key: String { host + "\0" + id }
    var displayTitle: String {
        if let title { return title }
        let source = host == "@chatgpt" ? "ChatGPT" : "Codex"
        return "\(source) 对话 · \(id.split(separator: ":").last?.prefix(8) ?? id.prefix(8))"
    }
}

struct Library: Decodable {
    let sessions: [Chat]
    let activeTags: [Tag]
    let progressOptions: [Tag]
    let tagCounts: [String: Int]
    let tagColors: [String: String]
    let progressColors: [String: String]

    init(catalog: [Tag] = [], sessions: [Chat] = [], progressOptions: [Tag] = []) {
        self.sessions = sessions
        self.progressOptions = progressOptions
        var counts: [String: Int] = [:]
        for chat in sessions {
            for name in chat.tags { counts[name, default: 0] += 1 }
        }
        tagCounts = counts
        activeTags = catalog.filter { counts[$0.name] != nil }
        tagColors = Dictionary(uniqueKeysWithValues: catalog.compactMap { tag in tag.color.map { (tag.name, $0) } })
        progressColors = Dictionary(uniqueKeysWithValues: progressOptions.compactMap { tag in tag.color.map { (tag.name, $0) } })
    }

    enum CodingKeys: String, CodingKey { case catalog, sessions, progressOptions }
    init(from decoder: Decoder) throws {
        let fields = try decoder.container(keyedBy: CodingKeys.self)
        try self.init(catalog: fields.decode([Tag].self, forKey: .catalog),
                      sessions: fields.decode([Chat].self, forKey: .sessions),
                      progressOptions: fields.decodeIfPresent([Tag].self, forKey: .progressOptions) ?? [])
    }

    func matches(tag: String?, progress: String, query: String) -> [Chat] {
        sessions.filter { chat in
            (tag.map { chat.tags.contains($0) } ?? true) &&
            (progress.isEmpty || (chat.progress ?? "未标注") == progress) &&
            (query.isEmpty || ([chat.displayTitle, chat.host, chat.progress ?? "未标注"] + chat.tags).contains { $0.localizedCaseInsensitiveContains(query) })
        }
    }
}

private func nodeProcess(_ script: String) -> Process {
    let resources = Bundle.main.resourceURL!
    let process = Process()
    process.executableURL = URL(fileURLWithPath: "/bin/zsh")
    process.currentDirectoryURL = resources
    process.arguments = [
        resources.appendingPathComponent("skills/organize-sidebar-chats/scripts/run-node.zsh").path,
        resources.appendingPathComponent("desktop/" + script).path
    ]
    var env = ProcessInfo.processInfo.environment
    env["PATH"] = (env["PATH"] ?? "/usr/bin:/bin") + ":/opt/homebrew/bin:/usr/local/bin"
    env["NODE_NO_WARNINGS"] = "1"
    process.environment = env
    return process
}

@MainActor
final class Launcher: ObservableObject {
    @Published var library = Library()
    @Published var readError: String?
    @Published var loading = false
    @Published var hostOpen = false
    @Published var showingRestart = false
    @Published private(set) var restarting = false
    @Published var running = false
    @Published var status: String?
    private var timer: Timer?
    private var helper: Process?
    private var restartTargets: [NSRunningApplication]?
    private let hostBundleID: String
    private let quitTimeout: Duration
    private let makeProcess: (String) -> Process

    init(hostBundleID: String = "com.openai.codex", quitTimeout: Duration = .seconds(60),
         makeProcess: @escaping (String) -> Process = nodeProcess) {
        self.hostBundleID = hostBundleID
        self.quitTimeout = quitTimeout
        self.makeProcess = makeProcess
    }

    func open() {
        guard timer == nil else { return }
        refresh()
        timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.updateHost() }
        }
        requestLaunch()
    }

    @discardableResult private func updateHost() -> [NSRunningApplication] {
        let apps = NSRunningApplication.runningApplications(withBundleIdentifier: hostBundleID)
            .filter { !$0.isTerminated }
        let isOpen = !apps.isEmpty
        if hostOpen != isOpen { hostOpen = isOpen }
        return apps
    }

    func refresh() {
        guard !loading else { return }
        loading = true
        let reader = makeProcess("library.cjs")
        Task {
            do {
                library = try await Task.detached {
                    let output = Pipe(), errors = Pipe()
                    reader.standardOutput = output
                    reader.standardError = errors
                    try reader.run()
                    let stdout = Task.detached { output.fileHandleForReading.readDataToEndOfFile() }
                    let diagnostic = errors.fileHandleForReading.readDataToEndOfFile()
                    let data = await stdout.value
                    reader.waitUntilExit()
                    guard reader.terminationStatus == 0 else {
                        let reason = String(decoding: diagnostic, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
                        throw NSError(domain: "SidebarTags", code: 1, userInfo: [NSLocalizedDescriptionKey: reason])
                    }
                    return try JSONDecoder().decode(Library.self, from: data)
                }.value
                readError = nil
            } catch { readError = error.localizedDescription }
            loading = false
        }
    }

    func requestLaunch() {
        guard !running, !restarting, !showingRestart else { return }
        let hosts = updateHost()
        if hosts.isEmpty { launch(); return }
        restartTargets = hosts
        showingRestart = true
    }

    func cancelRestart() {
        restartTargets = nil
        showingRestart = false
    }

    func confirmRestart() {
        guard let targets = restartTargets, !running, !restarting else { return }
        cancelRestart()
        restarting = true
        status = "正在请求 Codex 正常退出…"
        Task {
            defer { restarting = false }
            for app in targets where !app.isTerminated {
                if !app.terminate() && !app.isTerminated {
                    status = "Codex 未接受退出请求。可以稍后重试。"
                    return
                }
            }
            let deadline = ContinuousClock.now + quitTimeout
            while targets.contains(where: { !$0.isTerminated }) {
                guard ContinuousClock.now < deadline else {
                    status = "Codex 仍在运行，本次重启已取消。请检查 Codex 窗口中的保存或退出提示，然后重试。"
                    return
                }
                try? await Task.sleep(for: .milliseconds(200))
            }
            guard updateHost().isEmpty else {
                status = "检测到另一个 Codex 实例已打开，请重新确认重启。"
                return
            }
            launch()
        }
    }

    private func launch() {
        guard helper == nil else { return }
        let process = makeProcess("launch.cjs"), pipe = Pipe()
        process.standardOutput = pipe
        process.standardError = pipe
        do { try process.run() }
        catch { status = error.localizedDescription; return }
        helper = process
        running = true
        status = "正在打开 Codex…"
        Task {
            var last = ""
            var warning: String?
            do {
                for try await line in pipe.fileHandleForReading.bytes.lines {
                    guard !line.isEmpty else { continue }
                    last = line
                    if line.hasPrefix("未能安装") { warning = line }
                    if !line.hasPrefix("ChatGPT ") { status = [last, warning].compactMap { $0 }.joined(separator: "\n") }
                }
            } catch { last = error.localizedDescription }
            await Task.detached { process.waitUntilExit() }.value
            helper = nil
            running = false
            updateHost()
            if process.terminationStatus != 0 { status = last.isEmpty ? "启动失败，请重试。" : last }
            else { status = hostOpen ? "增强连接已断开，可点击重启以重新启用侧栏。" : "Codex 已退出。" }
            refresh()
        }
    }
}

@MainActor
final class Delegate: NSObject, NSApplicationDelegate {
    let launcher = Launcher()
    func applicationDidBecomeActive(_ notification: Notification) { launcher.refresh() }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        !launcher.running && !launcher.restarting
    }
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard launcher.running else { return .terminateNow }
        let alert = NSAlert()
        alert.messageText = "彩色侧栏正在运行"
        alert.informativeText = "请先在 Codex 中保存工作并按 ⌘Q 退出，再退出 Sidebar Tags。也可以隐藏这个窗口，继续使用彩色侧栏。"
        alert.addButton(withTitle: "隐藏窗口")
        alert.addButton(withTitle: "继续查看")
        if alert.runModal() == .alertFirstButtonReturn { sender.hide(nil) }
        return .terminateCancel
    }
}

private func labelColor(_ name: String, _ hex: String?) -> Color {
    if let hex, hex.count == 7, hex.first == "#", let value = UInt32(hex.dropFirst(), radix: 16) {
        return Color(red: Double(value >> 16) / 255, green: Double(value >> 8 & 255) / 255, blue: Double(value & 255) / 255)
    }
    let hash = name.unicodeScalars.reduce(UInt32(2166136261)) { ($0 ^ $1.value) &* 16777619 }
    return Color(hue: Double(hash % 360) / 360, saturation: 0.65, brightness: 0.82)
}

struct LibraryView: View {
    @ObservedObject var app: Launcher
    @State private var selected: String?
    @State private var query = ""
    @State private var progressFilter = ""
    private func tint(_ name: String) -> Color {
        labelColor(name, app.library.tagColors[name])
    }
    private var status: String {
        if let status = app.status { return status }
        return app.hostOpen ? "Codex 已打开。重启可启用彩色侧栏。" : "通过 Sidebar Tags 启动 Codex，即可在原侧栏编辑颜色和标签。"
    }
    private func filterButton(_ name: String?, title: String, count: Int) -> some View {
        Button {
            selected = name
        } label: {
            HStack(spacing: 9) {
                if let name { Circle().fill(tint(name)).frame(width: 10, height: 10) }
                else { Image(systemName: "tray.full").frame(width: 13) }
                Text(title).lineLimit(1)
                Spacer()
                Text("\(count)").foregroundStyle(.secondary).monospacedDigit()
            }
            .padding(.horizontal, 10).padding(.vertical, 7).contentShape(Rectangle())
            .background(RoundedRectangle(cornerRadius: 7).fill(selected == name ? Color.accentColor.opacity(0.15) : .clear))
        }.buttonStyle(.plain)
    }
    private func chatRow(_ chat: Chat) -> some View {
        HStack(spacing: 12) {
            RoundedRectangle(cornerRadius: 2)
                .fill(chat.color.map { labelColor("", $0) } ?? Color.secondary.opacity(0.25)).frame(width: 4)
            VStack(alignment: .leading, spacing: 7) {
                HStack {
                    Text(chat.displayTitle).font(.headline).textSelection(.enabled)
                    if let progress = chat.progress {
                        let color = labelColor(progress, app.library.progressColors[progress])
                        Button(progress) { progressFilter = progress }
                            .buttonStyle(.plain).font(.caption).padding(.horizontal, 7).padding(.vertical, 3)
                            .background(Capsule().fill(color.opacity(0.15)))
                            .accessibilityLabel("按进度筛选，\(progress)")
                    }
                }
                if !chat.tags.isEmpty {
                    ViewThatFits(in: .horizontal) {
                        chips(chat.tags)
                        ScrollView(.horizontal) { chips(chat.tags) }.fixedSize(horizontal: false, vertical: true)
                    }
                }
                if chat.title == nil { Text(chat.host).font(.caption).foregroundStyle(.secondary) }
            }
            Spacer(minLength: 0)
        }.padding(.vertical, 9)
    }
    private func chips(_ names: [String]) -> some View {
        HStack(spacing: 6) {
            ForEach(names, id: \.self) { name in
                Button { selected = name } label: {
                    HStack(spacing: 5) {
                        Circle().fill(tint(name)).frame(width: 7, height: 7)
                        Text(name).font(.caption).lineLimit(1)
                    }.padding(.horizontal, 8).padding(.vertical, 3)
                        .background(Capsule().fill(tint(name).opacity(0.13)))
                }.buttonStyle(.plain)
            }
        }.fixedSize()
    }

    var body: some View {
        let chats = app.library.matches(tag: selected, progress: progressFilter, query: query)
        VStack(spacing: 0) {
            HStack(spacing: 0) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("标签").font(.headline).padding(.leading, 10).padding(.bottom, 8)
                    filterButton(nil, title: "全部记录", count: app.library.sessions.count)
                    ScrollView {
                        VStack(spacing: 2) {
                            ForEach(app.library.activeTags, id: \.name) { tag in
                                filterButton(tag.name, title: tag.name, count: app.library.tagCounts[tag.name, default: 0])
                            }
                        }
                    }
                }.padding(14).frame(width: 178).background(Color(nsColor: .controlBackgroundColor))
                Divider()
                VStack(alignment: .leading, spacing: 14) {
                    HStack {
                        Text(selected ?? "已标记对话").font(.title2.bold())
                        Spacer()
                        Button { app.refresh() } label: { Image(systemName: "arrow.clockwise") }
                            .disabled(app.loading).help("刷新标签").accessibilityLabel("刷新标签")
                    }
                    HStack {
                        TextField("搜索对话、标签或进度", text: $query).textFieldStyle(.roundedBorder)
                        Picker("进度", selection: $progressFilter) {
                            Text("全部进度").tag("")
                            ForEach(app.library.progressOptions, id: \.name) { state in Text(state.name).tag(state.name) }
                            Text("未标注").tag("未标注")
                        }.fixedSize()
                    }
                    if let error = app.readError {
                        Text("读取失败：\(error)").foregroundStyle(.secondary).textSelection(.enabled)
                    } else if chats.isEmpty {
                        Text(app.loading ? "正在读取…" : app.library.sessions.isEmpty ? "还没有已标记的对话。可在 Codex 用整理 skill 为对话加标签。" : "没有匹配的对话。")
                            .foregroundStyle(.secondary)
                    }
                    ScrollView {
                        LazyVStack(alignment: .leading, spacing: 2) {
                            ForEach(chats, id: \.key) { chat in chatRow(chat); Divider() }
                        }
                    }
                }.padding(22)
            }
            Divider()
            HStack(spacing: 16) {
                Text(status).font(.callout).foregroundStyle(.secondary).frame(maxWidth: .infinity, alignment: .leading)
                Button(app.restarting ? "正在重启…" : app.running ? "增强已启动" : app.hostOpen ? "重启并启用侧栏" : "启动彩色侧栏") { app.requestLaunch() }
                    .buttonStyle(.borderedProminent).disabled(app.running || app.restarting)
            }.padding(.horizontal, 18).padding(.vertical, 13)
        }
        .frame(minWidth: 660, minHeight: 370)
        .task { app.open() }
        .alert("重启 Codex 并启用彩色侧栏？", isPresented: $app.showingRestart) {
            Button("退出并重启 Codex") { app.confirmRestart() }
            Button("取消", role: .cancel) { app.cancelRestart() }
        } message: {
            Text("确认后，Sidebar Tags 会正常退出 Codex，并自动重新打开。请先保存手头的工作。")
        }
        .onChange(of: app.library.activeTags.map(\.name)) { _, names in
            if let selected, !names.contains(selected) { self.selected = nil }
        }
    }
}
