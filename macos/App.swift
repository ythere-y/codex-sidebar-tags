import SwiftUI

@main
struct SidebarTagsApp: App {
    @NSApplicationDelegateAdaptor(Delegate.self) var delegate
    var body: some Scene {
        Window("Sidebar Tags", id: "library") { LibraryView(app: delegate.launcher) }.defaultSize(width: 800, height: 465)
    }
}
