import AppKit

@main
struct ControlsCheck {
    @MainActor static func main() async throws {
        let root = URL(fileURLWithPath: CommandLine.arguments[1])
        let home = URL(fileURLWithPath: CommandLine.arguments[2])
        var launches = 0
        let launcher = Launcher(hostBundleID: "local.sidebar-tags.controls.\(UUID().uuidString)") { script in
            let process = Process()
            process.currentDirectoryURL = root
            var env = ProcessInfo.processInfo.environment
            env["HOME"] = home.path
            env["CODEX_HOME"] = home.appendingPathComponent(".codex").path
            process.environment = env
            if script == "launch.cjs" {
                launches += 1
                process.executableURL = URL(fileURLWithPath: "/bin/sh")
                process.arguments = ["-c", "trap 'exit 0' TERM; while :; do sleep 0.1; done"]
            } else {
                process.executableURL = URL(fileURLWithPath: "/usr/bin/env")
                process.arguments = ["node", root.appendingPathComponent("desktop/" + script).path]
            }
            return process
        }
        func until(_ condition: () -> Bool) async throws {
            let deadline = ContinuousClock.now + .seconds(8)
            while !condition() {
                precondition(ContinuousClock.now < deadline, "native controls timed out")
                try await Task.sleep(for: .milliseconds(30))
            }
        }
        launcher.open()
        try await until { !launcher.loading }
        precondition(launches == 0 && !launcher.running, "opening the library must not launch or restart Codex")
        precondition(launcher.library.catalog.map(\.name).contains("未使用"), "unused tags must stay manageable")
        let renamed = await launcher.manageTags(.rename(name: "开发", newName: "研究"))
        precondition(renamed)
        precondition(launcher.library.tagCounts["研究"] == 1 && launcher.library.tagColors["研究"] == "#123456")
        let duplicate = await launcher.manageTags(.rename(name: "研究", newName: "保留"))
        precondition(!duplicate)
        precondition(launcher.managementError != nil && launcher.library.tagCounts["研究"] == 1)
        let deleted = await launcher.manageTags(.delete(names: ["研究", "未使用"]))
        precondition(deleted)
        precondition(launcher.library.catalog.map(\.name) == ["保留"])
        precondition(launcher.library.sessions.first?.progress == "等验证")
        launcher.requestLaunch()
        try await until { launcher.running }
        await launcher.stop()
        precondition(!launcher.running && !launcher.restarting && launches == 1)
        launcher.requestLaunch()
        precondition(launches == 1, "quit must not trigger another host launch")
        print("PASS: unused tags, native rename/delete/error refresh, standalone library and independent quit")
    }
}
