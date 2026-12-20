# @miorin/dsh-workspace-switcher

[English](README.md)

在同一套弹窗中检索、切换会话、浏览工作区树，或为新会话选择目录。

- **Mod+K**（macOS / Windows Web 版也可用 **Mod+Alt+K**）按标题、工作区、路径、
  会话 ID 及消息正文（随 DSH 部署设置）检索最近会话。
  启用会话标题历史插件后，两个浏览快捷键还能搜索旧标题，无需等待正文搜索完成。
- **Mod+Shift+K** 在正常对话里打开工作区树（聚焦工作区按空格展开/折叠、按回车新建会话）；
  在新会话页，工作区标签的 **全部 N 个** 和 **Mod+Shift+K** 打开扁平 chooser，显示最近使用、会话数和总数，
  选中后决定新会话从哪里开始。
- **Ctrl+Tab** 在当前窗口的最近会话间往返切换（默认绑定于 macOS / Windows 桌面端，可在 **设置 → 快捷键** 调整）。
- 在平铺会话或工作区树中，通过 **视图选项** 切换分组、排序与归档筛选。
  选择 **仅显示已归档** 或 **全部对话（显示已归档）** 即可看到归档会话。
  启用「查看归档会话」后，点击归档行或选中后按回车即可只读查看历史，会话保持归档。
  查看器不可用时，该行仅高亮。
- 在工作区树或工作区选择器中，右键点击一行或按 `Shift+F10` 可打开行操作菜单。
  在工作区树中也可点击 `…`。**添加工作区** 调用本机 Host 目录选择器。

需要 DeepSeek Harness `0.2.2-rc.3` 或更新版本。
本插件已包含于 **工作区模块化改良计划**（`@miorin/dsh-atlas-workspace`），两者请勿同时安装。
单独安装时，运行 `pnpm install --frozen-lockfile` 后在 **插件 → 添加插件** 选择本目录（或通过 `plugin_manager` 安装）。

## 界面截图

**工作区选择器**

<picture> <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/main-dark.png"> <img
width="627" alt="工作区 chooser，显示四条工作区搜索结果" src="docs/assets/screenshots/main-light.png"> </picture>

**新会话入口**

<picture> <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/entry-dark.png">
<img width="155" alt="新会话工作区标签" src="docs/assets/screenshots/entry-light.png"> </picture>

[项目文档](docs/README.md)
