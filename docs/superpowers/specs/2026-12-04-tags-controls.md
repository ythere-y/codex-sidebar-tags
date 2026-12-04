# Tags controls

Fix the ineffective retry after an identity mismatch, allow Sidebar Tags to quit independently of Codex, and provide a native tag management page with rename and bulk delete.

Keep the existing SwiftUI app and local SQLite architecture. Retry must refresh identity evidence and preserve the original-row safety checks; never guess by title. Independent quit removes injected controls, stops the helper and leaves Codex and drafts running. The host's debugging endpoint may remain until Codex exits. Closing the window, the visible exit action and Cmd-Q all terminate Tags; Cmd-H hides the window.

The management page shows all catalog tags, including unused tags, with usage counts and search. Rename preserves membership and custom color and rejects existing destination names. Multi-select delete shows affected tag/link counts and requires confirmation. Tag operations are atomic and preserve conversation progress and colors. Errors stay visible; cancelled actions do not write.

Keep macOS 14+ and Node 22.13+ support, no new dependencies. Use temporary databases and disposable hosts in tests. Never mutate the user's real tags or restart their current Codex during verification.

The existing app is the only practical implementation target; a separate web management tool would duplicate storage and installation. UI and persistence remain separate so tests can exercise actual transactions and process boundaries.
