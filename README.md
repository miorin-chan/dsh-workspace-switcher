# @miorin/dsh-workspace-switcher

[简体中文](README.zh.md)

Search and switch sessions, browse the workspace tree, or choose a folder for a new session from a shared dialog.

- **Mod+K** (also **Mod+Alt+K** on macOS/Windows Web) searches recent sessions across title,
  workspace, path, ID, and message content (when enabled by the DSH deployment).
  With the Session Title History plugin, the two browsing shortcuts can also find former titles
  while message search is still running.
- **Mod+Shift+K** opens the workspace tree in a conversation (`Space` expands/collapses a focused workspace,
  `Enter` starts a new session there).
  On the New Session screen, the workspace chip's **All N** and **Mod+Shift+K** open a flat chooser
  with recent workspaces, session counts, and the total; pick one to choose where the new session starts.
  Session, workspace, and Activity hub dialogs share one slot: opening another dialog's shortcut switches to it,
  so only one dialog is visible at a time.
- **Ctrl+Tab** / **Ctrl+Shift+Tab** (fixed Desktop shortcuts listed in **Settings → Shortcuts**) cycle recent sessions
  in MRU order: every press switches the active session immediately with no lag,
  while the compact MRU picker itself waits 100 ms (or a second `Tab` / `Shift+Tab`) so quick taps never flash a popup.
  Releasing `Ctrl` closes the picker and commits the landed session to the top
  of recency (`Esc` reverts to where you started; click or `Enter` confirms).
  Visits in the current window come first, followed by remaining recently active unarchived regular sessions.
- In the flat list or workspace tree, use **View options** to change grouping, order, or archive filter.
  Choose **Archived only** or **All conversations (show archived)** to see archived sessions.
  With the optional archived session viewer enabled, click an archived session
  or press `Enter` on it to read its history without restoring it.
  If the viewer is unavailable, the row stays highlighted.
- Right-click a row or press `Shift+F10` in the workspace tree or chooser to open its action menu.
  In the tree, you can also click `…`.
  **Add workspace** uses the local Host picker.
- Optional right-header button: in the plugin detail settings,
  enable **Show header button when sidebar is collapsed** (off by default) to place a compact `Mod+K` button
  at the leading edge of the right conversation header while the left sidebar is collapsed.

Install `@miorin/dsh-workspace-switcher`, or select the built plugin directory in **Plugins → Add plugin**.
The shared session list and overlay helpers ship inside the switcher.

## Build from source

Use Node.js 22.18 or newer and pnpm. Keep the shared libraries at `../../packages/dsh-global-overlay`
and `../../packages/dsh-session-list` relative to this directory.
Run all three commands from the plugin directory to prepare the libraries and build the switcher.

```sh
pnpm --dir ../../packages/dsh-global-overlay install --frozen-lockfile
pnpm --dir ../../packages/dsh-session-list install --frozen-lockfile
pnpm install --frozen-lockfile
```

## Screenshots

The screenshots show the workspace chooser and the New Session chip in the Chinese interface.

**Workspace chooser**

<picture> <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/main-dark.png"> <img width="576"
alt="Workspace chooser showing four workspace search results" src="docs/assets/screenshots/main-light.png"> </picture>

**Workspace chip**

<picture> <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/entry-dark.png"> <img
width="104" alt="Workspace chip on the New Session screen" src="docs/assets/screenshots/entry-light.png"> </picture>

[Project documentation](docs/README.md)
