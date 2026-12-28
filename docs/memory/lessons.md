# Lessons from the workspace

## 2026-12-28

- **Check the branch and source first.** Older Flask documentation refers to a different implementation. Overviews such as `CLAUDE.md` can fall behind the code, as they did when project storage moved to SQLite. Inspect [the project tabs](../../client/src/pages/project/) before updating feature status.
- **Distinguish a preview from saved work.** A directory selector can show sample images and a graph can appear complete while its data lives only in React state. Verify persistence across navigation and reload.
- **Check hardware access before diagnosing a regression.** CPU and memory assertions failed under sandbox restrictions and passed with hardware access. Record the environment alongside test results.
- **Run a contract before trusting its names.** The preprocessing registry claimed to match the Python pipeline, but running every step showed four mismatches.
- **Keep machine reports out of session notes.** Record the failing assertion and outcome. Raw diagnostics can include local system details.
