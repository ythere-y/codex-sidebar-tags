# Tags Controls Implementation Plan

> **For agentic workers:** Follow systematic debugging and test-driven development for the assigned component; root integrates and reviews the complete branch.

**Goal:** Make retry, independent quit, and native tag management work reliably.

**Architecture:** Keep the existing DOM adapter, Node/SQLite helper and SwiftUI window. Add a structured JSON tag-management helper and graceful detach lifecycle.

**Tech Stack:** SwiftUI/AppKit, Node.js, SQLite, node:test/jsdom.

**Spec:** ../specs/2026-12-04-tags-controls.md

## Global Constraints

- macOS 14+, Node.js 22.13+, no added dependencies.
- No real user database writes or host shutdown during verification.
- Changes to a tag must preserve unrelated tags, colors and progress.

## Review Focus

- A conflict that later clears must be recoverable without trusting stale row identity.
- Retrying after a row is replaced must not edit another conversation.
- Quitting during a pending host launch must not terminate Codex or leave Tags running.
- Rename/delete must be atomic across two database connections and cannot silently merge duplicates.
- Zero-use tags, errors and cancelled confirmations must remain manageable in the native UI.

## Task 1: Retry identity detection

Files: desktop/resolve-entry.js, desktop/renderer.js, relevant JS tests.

- [ ] Reproduce stale evidence/retry state with a failing real-adapter test.
- [ ] Refresh evidence on retry without weakening navigation and identity checks.
- [ ] Run resolve-entry and affected renderer tests, including contradictory evidence and recycled rows.

## Task 2: Tag-management persistence

Files: skills/organize-sidebar-chats/scripts/storage.cjs, desktop/manage-tags.cjs, test/tag-management.test.cjs.

Interface: `openTags(file).manageTags({action:'rename', name, newName})` or `{action:'delete', names}` returns `{renamed?, deleted?, affectedLinks}`. The JSON CLI reads one command from stdin, writes the result to stdout and reports errors to stderr with nonzero exit. A successful call is followed by normal `library.cjs` refresh in the native client.

- [ ] Add failing tests for memberships/colors, duplicate names, bulk rollback, unused tags and multiple connections.
- [ ] Implement validated transactional rename/delete and a bounded stdin CLI using the standard data path.
- [ ] Test the real CLI with a temporary HOME; keep user data untouched.

## Task 3: Native management and independent quit

Files: macos/SidebarTags.swift, macos/App.swift, desktop/launch.cjs, native/JS lifecycle tests.

- [ ] Reproduce quit cancellation and assert helper shutdown leaves a disposable host alive.
- [ ] Implement graceful DOM cleanup and helper detachment for explicit quit and closing the window.
- [ ] Add catalog state, management actions and a searchable native page with multi-selection, usage counts, rename form and delete confirmation.
- [ ] Verify cancelled and failed operations preserve the UI and database, and successful mutations refresh both management and sidebar views.

## Task 4: Integrate and deliver

- [ ] Run full JS suite, native progress/restart/new management checks and app build.
- [ ] Inspect the native page using disposable seeded data; review the complete diff.
- [ ] Build a versioned installer and preserve the installed app before replacing it without restarting Codex.
- [ ] Publish only sanitized source changes and report the actual integration/release state.
