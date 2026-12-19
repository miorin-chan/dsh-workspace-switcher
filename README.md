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
- **Ctrl+Tab** jumps between recent sessions in the current window (default on macOS and Windows Desktop;
  configurable in **Settings → Shortcuts**).
- Use **View options** in the workspace tree to change grouping, order, or archive filter.
  In the tree, press `Shift+F10`, click `…`, or right-click a row for DSH actions;
  in the chooser, press `Shift+F10` or right-click a row.
  **Add workspace** uses the local Host picker.

Requires DeepSeek Harness `0.2.2-rc.3` or newer.
This bundle is part of **Workspace Modular Improvement Plan** (`@miorin/dsh-atlas-workspace`);
install either one, never both.
For standalone use, run `pnpm install --frozen-lockfile` and select this directory in **Plugins → Add plugin**
(or via `plugin_manager`).

## Screenshots

The screenshots show the workspace chooser and the New Session chip in the Chinese interface.

**Workspace chooser**

<picture> <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/main-dark.png"> <img width="576"
alt="Workspace chooser showing four workspace search results" src="docs/assets/screenshots/main-light.png"> </picture>

**Workspace chip**

<picture> <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/entry-dark.png"> <img
width="104" alt="Workspace chip on the New Session screen" src="docs/assets/screenshots/entry-light.png"> </picture>

[Project documentation](docs/README.md)
