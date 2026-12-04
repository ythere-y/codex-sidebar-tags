import AppKit

// This executable also serves as a disposable macOS app. The host ID is unique
// per test run and can never address the user's Codex process.
@MainActor
private final class Host: NSObject, NSApplicationDelegate {
    var refuse = false
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        refuse ? .terminateCancel : .terminateNow
    }
}

@main
struct RestartCheck {
    @MainActor static func main() async throws {
        if Bundle.main.bundleIdentifier?.hasPrefix("local.sidebar-tags.fixture.") == true {
            let app = NSApplication.shared, host = Host()
            host.refuse = CommandLine.arguments.contains("--refuse")
            app.setActivationPolicy(.accessory)
            app.delegate = host
            withExtendedLifetime(host) { app.run() }
            return
        }
        let bundle = URL(fileURLWithPath: CommandLine.arguments[1])
        let id = Bundle(url: bundle)!.bundleIdentifier!
        func hosts() -> [NSRunningApplication] {
            NSRunningApplication.runningApplications(withBundleIdentifier: id)
        }
        @MainActor func until(_ condition: () -> Bool) async throws {
            let deadline = ContinuousClock.now + .seconds(10)
            while !condition() {
                precondition(ContinuousClock.now < deadline, "timed out waiting for test host")
                try await Task.sleep(for: .milliseconds(40))
            }
        }
        var launches = 0
        let launcher = Launcher(hostBundleID: id, quitTimeout: .seconds(2)) { script in
            let process = Process()
            if script == "library.cjs" {
                process.executableURL = URL(fileURLWithPath: "/usr/bin/printf")
                process.arguments = [#"{"catalog":[],"sessions":[]}"#]
                return process
            }
            launches += 1
            precondition(hosts().isEmpty, "replacement launched before old host exited")
            process.executableURL = Bundle(url: bundle)!.executableURL!
            return process
        }
        let config = NSWorkspace.OpenConfiguration()
        config.activates = false
        let original = try await NSWorkspace.shared.openApplication(at: bundle, configuration: config)
        launcher.open()
        precondition(!launcher.showingRestart && launches == 0, "opening the library should not restart the host")
        launcher.requestLaunch()
        precondition(launcher.showingRestart && !original.isTerminated && launches == 0)
        launcher.cancelRestart()
        precondition(!launcher.showingRestart && !original.isTerminated && launches == 0)
        launcher.requestLaunch()
        launcher.confirmRestart()
        launcher.confirmRestart()
        try await until { launches == 1 && hosts().first?.isFinishedLaunching == true }
        precondition(original.isTerminated && hosts()[0].processIdentifier != original.processIdentifier)
        precondition(hosts()[0].terminate())
        try await until { !launcher.running && hosts().isEmpty }

        launcher.requestLaunch()
        precondition(!launcher.showingRestart && launches == 2)
        try await until { !hosts().isEmpty && hosts()[0].isFinishedLaunching }
        precondition(hosts()[0].terminate())
        try await until { !launcher.running && hosts().isEmpty }

        config.arguments = ["--refuse"]
        let refusing = try await NSWorkspace.shared.openApplication(at: bundle, configuration: config)
        defer { _ = refusing.forceTerminate() } // Test fixture only.
        launcher.requestLaunch()
        launcher.confirmRestart()
        try await until { !launcher.restarting }
        precondition(!refusing.isTerminated && launches == 2 && launcher.status != nil)
        print("PASS: cancel, confirmed graceful quit and relaunch, duplicate confirm, cold launch, refused quit")
    }
}
