import AppKit

@main
struct ProgressCheck {
    @MainActor static func main() async throws {
        let json = #"""
        {"catalog":[{"name":"开发","color":"#123456"}],"progressOptions":[{"name":"等验证","color":"#c026d3"}],
         "sessions":[{"host":"local","id":"a","title":"修复卡顿","tags":["开发"],"progress":"等验证"},
                     {"host":"local","id":"b","title":"旧对话","tags":["开发"]},
                     {"host":"local","id":"c","tags":[],"progress":"等验证"}]}
        """#
        let library = try JSONDecoder().decode(Library.self, from: Data(json.utf8))
        precondition(library.tagCounts == ["开发": 2] && library.progressColors["等验证"] == "#c026d3")
        precondition(library.matches(tag: "开发", progress: "等验证", query: "修复").map(\.id) == ["a"])
        precondition(library.matches(tag: nil, progress: "", query: "等验证").map(\.id) == ["a", "c"])
        precondition(library.matches(tag: nil, progress: "未标注", query: "").map(\.id) == ["b"])

        let launcher = Launcher(hostBundleID: "local.sidebar-tags.check.\(UUID().uuidString)") { script in
            let p = Process()
            p.executableURL = URL(fileURLWithPath: "/bin/sh")
            // Closing both descriptors before exit tests a helper which goes silent.
            if script == "launch.cjs" { p.arguments = ["-c", "exec 1>&- 2>&-; sleep 1.5"] }
            else {
                p.arguments = ["-c", "dd if=/dev/zero bs=65536 count=8 >&2 2>/dev/null; printf '%s' \"$1\"", "fixture", json]
            }
            return p
        }
        launcher.requestLaunch()
        let start = ContinuousClock.now
        try await Task.sleep(for: .milliseconds(180))
        precondition(launcher.running && ContinuousClock.now - start < .seconds(1), "main thread blocked by helper exit")
        launcher.refresh()
        let deadline = ContinuousClock.now + .seconds(8)
        while launcher.running || launcher.loading {
            precondition(ContinuousClock.now < deadline, "helper or library refresh stalled")
            try await Task.sleep(for: .milliseconds(30))
        }
        precondition(launcher.readError == nil && launcher.library.sessions.count == 3)
        print("PASS: combined native filters, legacy progress, responsive launcher, simultaneous stdout and stderr")
    }
}
