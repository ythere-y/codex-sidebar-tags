import AppKit
import SwiftUI
import Darwin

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
    let catalog: [Tag]
    let sessions: [Chat]
    let activeTags: [Tag]
    let progressOptions: [Tag]
    let tagCounts: [String: Int]
    let tagColors: [String: String]
    let progressColors: [String: String]

    init(catalog: [Tag] = [], sessions: [Chat] = [], progressOptions: [Tag] = []) {
        self.catalog = catalog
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

enum TagMutation: Encodable {
    case rename(name: String, newName: String)
    case delete(names: [String])
    private enum CodingKeys: String, CodingKey { case action, name, newName, names }
    func encode(to encoder: Encoder) throws {
        var values = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case let .rename(name, newName):
            try values.encode("rename", forKey: .action)
            try values.encode(name, forKey: .name)
            try values.encode(newName, forKey: .newName)
        case let .delete(names):
            try values.encode("delete", forKey: .action)
            try values.encode(names, forKey: .names)
        }
    }
}

private func processOutput(_ process: Process, input: Data? = nil) async throws -> Data {
    try await Task.detached {
        let output = Pipe(), errors = Pipe(), stdin = Pipe()
        process.standardOutput = output
        process.standardError = errors
        if input != nil { process.standardInput = stdin }
        try process.run()
        let stdout = Task.detached { output.fileHandleForReading.readDataToEndOfFile() }
        if let input {
            try stdin.fileHandleForWriting.write(contentsOf: input)
            try stdin.fileHandleForWriting.close()
        }
        let diagnostic = errors.fileHandleForReading.readDataToEndOfFile()
        // Foundation's run-loop based waiter must stay on the launch thread;
        // awaiting stdout first can resume this task on a different worker.
        process.waitUntilExit()
        let data = await stdout.value
        guard process.terminationStatus == 0 else {
            let reason = String(decoding: diagnostic, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
            throw NSError(domain: "SidebarTags", code: 1, userInfo: [NSLocalizedDescriptionKey: reason.isEmpty ? "操作未完成，请重试。" : reason])
        }
        return data
    }.value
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
    @Published private(set) var stopping = false
    @Published private(set) var managingTags = false
    @Published var managementError: String?
    private var timer: Timer?
    private var helper: Process?
    private var restartTask: Task<Void, Never>?
    private var shuttingDown = false
    private var libraryRevision = 0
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
        updateHost()
        refresh()
        timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.updateHost() }
        }
    }

    @discardableResult private func updateHost() -> [NSRunningApplication] {
        let apps = NSRunningApplication.runningApplications(withBundleIdentifier: hostBundleID)
            .filter { !$0.isTerminated }
        let isOpen = !apps.isEmpty
        if hostOpen != isOpen { hostOpen = isOpen }
        return apps
    }

    func refresh() {
        guard !loading, !managingTags, !shuttingDown else { return }
        loading = true
        let revision = libraryRevision
        let reader = makeProcess("library.cjs")
        Task {
            do {
                let data = try await processOutput(reader)
                let updated = try JSONDecoder().decode(Library.self, from: data)
                if revision == libraryRevision { library = updated; readError = nil }
            } catch { if revision == libraryRevision { readError = error.localizedDescription } }
            loading = false
        }
    }

    func manageTags(_ mutation: TagMutation) async -> Bool {
        guard !managingTags, !shuttingDown else { return false }
        managingTags = true
        managementError = nil
        libraryRevision += 1
        defer { managingTags = false }
        var saved = false
        do {
            _ = try await processOutput(makeProcess("manage-tags.cjs"), input: JSONEncoder().encode(mutation))
            saved = true
            let data = try await processOutput(makeProcess("library.cjs"))
            library = try JSONDecoder().decode(Library.self, from: data)
            readError = nil
            return true
        } catch {
            managementError = (saved ? "更改已保存，但刷新失败：" : "") + error.localizedDescription
            return saved
        }
    }

    func stop() async {
        guard !stopping else { return }
        stopping = true
        shuttingDown = true
        cancelRestart()
        restartTask?.cancel()
        timer?.invalidate()
        timer = nil
        while managingTags { try? await Task.sleep(for: .milliseconds(30)) }
        if let helper, helper.isRunning {
            status = "正在移除标签增强，Codex 将保持运行…"
            helper.terminate()
            let deadline = ContinuousClock.now + .seconds(15)
            while helper.isRunning && ContinuousClock.now < deadline {
                try? await Task.sleep(for: .milliseconds(30))
            }
            if helper.isRunning { Darwin.kill(helper.processIdentifier, SIGKILL) }
            await Task.detached { helper.waitUntilExit() }.value
        }
        helper = nil
        running = false
        restarting = false
        stopping = false
    }

    func requestLaunch() {
        guard !running, !restarting, !showingRestart, !shuttingDown else { return }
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
        restartTask = Task {
            defer { restarting = false }
            for app in targets where !app.isTerminated {
                guard !Task.isCancelled, !shuttingDown else { return }
                if !app.terminate() && !app.isTerminated {
                    status = "Codex 未接受退出请求。可以稍后重试。"
                    return
                }
            }
            let deadline = ContinuousClock.now + quitTimeout
            while targets.contains(where: { !$0.isTerminated }) {
                guard !Task.isCancelled, !shuttingDown else { return }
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
        guard helper == nil, !shuttingDown else { return }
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
        true
    }
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard !launcher.stopping else { return .terminateLater }
        Task {
            await launcher.stop()
            sender.reply(toApplicationShouldTerminate: true)
        }
        return .terminateLater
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
    @State private var showingTags = false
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
                        Button("管理标签") { showingTags = true }
                        Button { app.refresh() } label: { Image(systemName: "arrow.clockwise") }
                            .disabled(app.loading).help("刷新标签").accessibilityLabel("刷新标签")
                    }
                    HStack {
                        TextField("搜索对话、标签或进度", text: $query).textFieldStyle(.roundedBorder)
                        Picker("进度", selection: $progressFilter) {
                            Text("全部进度").tag("")
                            Text("未标注").tag("未标注")
                            ForEach(app.library.progressOptions, id: \.name) { state in Text(state.name).tag(state.name) }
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
                    .buttonStyle(.borderedProminent).disabled(app.running || app.restarting || app.stopping)
                Button(app.stopping ? "正在退出…" : "退出 Tags") { NSApplication.shared.terminate(nil) }
                    .disabled(app.stopping)
            }.padding(.horizontal, 18).padding(.vertical, 13)
        }
        .frame(minWidth: 660, minHeight: 370)
        .task { app.open() }
        .sheet(isPresented: $showingTags) { TagManagementView(app: app) }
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

struct TagManagementView: View {
    @ObservedObject var app: Launcher
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @State private var selected = Set<String>()
    @State private var renaming: String?
    @State private var newName = ""
    @State private var deleteNames = [String]()
    @State private var confirmingDelete = false

    private var visibleTags: [Tag] {
        app.library.catalog.filter { query.isEmpty || $0.name.localizedCaseInsensitiveContains(query) }
    }
    private var affectedConversations: Int {
        app.library.sessions.filter { !Set($0.tags).isDisjoint(with: deleteNames) }.count
    }
    private func choose(_ name: String, _ included: Bool) {
        if included { selected.insert(name) } else { selected.remove(name) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack {
                VStack(alignment: .leading, spacing: 4) {
                    Text("管理标签").font(.title2.bold())
                    Text("共 \(app.library.catalog.count) 个标签 · 重命名会同步更新所有关联对话")
                        .font(.callout).foregroundStyle(.secondary)
                }
                Spacer()
                Button("完成") { dismiss() }.keyboardShortcut(.cancelAction).disabled(app.managingTags)
            }
            TextField("搜索标签", text: $query).textFieldStyle(.roundedBorder)
            HStack {
                Button("全选搜索结果") { selected.formUnion(visibleTags.map(\.name)) }
                    .disabled(visibleTags.isEmpty || app.managingTags)
                Button("取消选择") { selected.removeAll() }.disabled(selected.isEmpty || app.managingTags)
                Spacer()
                Text("已选 \(selected.count) 个").foregroundStyle(.secondary)
            }.font(.callout)
            if let error = app.managementError ?? app.readError {
                Text(error).foregroundStyle(.red).font(.callout).textSelection(.enabled)
            }
            ScrollView {
                LazyVStack(spacing: 0) {
                    if visibleTags.isEmpty {
                        Text(app.library.catalog.isEmpty ? "还没有标签。可在 Codex 侧栏创建标签后，在这里管理。" : "没有匹配的标签。")
                            .foregroundStyle(.secondary).frame(maxWidth: .infinity, minHeight: 150)
                    }
                    ForEach(visibleTags, id: \.name) { tag in
                        HStack(spacing: 12) {
                            Toggle(isOn: Binding(get: { selected.contains(tag.name) }, set: { choose(tag.name, $0) })) {
                                HStack(spacing: 9) {
                                    Circle().fill(labelColor(tag.name, tag.color)).frame(width: 10, height: 10)
                                    Text(tag.name).lineLimit(2).frame(maxWidth: .infinity, alignment: .leading)
                                }
                            }.toggleStyle(.checkbox).accessibilityLabel("选择标签，\(tag.name)")
                            Text("\(app.library.tagCounts[tag.name, default: 0]) 条对话")
                                .font(.callout).foregroundStyle(.secondary).monospacedDigit()
                            Button("重命名") {
                                renaming = tag.name
                                newName = tag.name
                                app.managementError = nil
                            }.accessibilityLabel("重命名标签，\(tag.name)")
                        }.padding(.vertical, 10).disabled(app.managingTags)
                        Divider()
                    }
                }
            }
            if let original = renaming {
                VStack(alignment: .leading, spacing: 8) {
                    Text("重命名「\(original)」").font(.headline)
                    HStack {
                        TextField("新标签名称", text: $newName).textFieldStyle(.roundedBorder)
                            .accessibilityLabel("新标签名称")
                        Button("取消") { renaming = nil }
                        Button("保存名称") {
                            Task {
                                let name = newName.trimmingCharacters(in: .whitespacesAndNewlines)
                                if await app.manageTags(.rename(name: original, newName: name)) {
                                    if selected.remove(original) != nil { selected.insert(name) }
                                    renaming = nil
                                }
                            }
                        }.buttonStyle(.borderedProminent).disabled(newName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }.disabled(app.managingTags)
            }
            HStack {
                if app.managingTags { ProgressView().controlSize(.small); Text("正在保存…").font(.callout) }
                Spacer()
                Button("刷新") { app.refresh() }.disabled(app.loading || app.managingTags)
                Button("删除所选标签…", role: .destructive) {
                    deleteNames = selected.sorted()
                    confirmingDelete = true
                }.disabled(selected.isEmpty || app.managingTags)
            }
        }
        .padding(24).frame(width: 620, height: 500)
        .interactiveDismissDisabled(app.managingTags)
        .alert("删除 \(deleteNames.count) 个标签？", isPresented: $confirmingDelete) {
            Button("取消", role: .cancel) {}
            Button("删除标签", role: .destructive) {
                let names = deleteNames
                Task {
                    if await app.manageTags(.delete(names: names)) {
                        selected.subtract(names)
                        if let renaming, names.contains(renaming) { self.renaming = nil }
                    }
                }
            }
        } message: {
            Text("将删除所选标签，并移除它们与 \(affectedConversations) 条对话的关联。对话本身、进度和会话配色会保留。此操作不可撤销。")
        }
        .onChange(of: app.library.catalog.map(\.name)) { _, names in
            selected.formIntersection(names)
            if let renaming, !names.contains(renaming) { self.renaming = nil }
        }
    }
}
