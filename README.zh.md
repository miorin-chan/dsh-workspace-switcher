# @miorin/dsh-workspace-switcher

[English](README.md)

在同一套弹窗中检索、切换会话、浏览工作区树，或为新会话选择目录。

- **Mod+K**（macOS / Windows Web 版也可用 **Mod+Alt+K**）按标题、工作区、路径、
  会话 ID 及消息正文（随 DSH 部署设置）检索最近会话。
  启用会话标题历史插件后，两个浏览快捷键还能搜索旧标题，无需等待正文搜索完成。
- **Mod+Shift+K** 在正常对话里打开上次选择的工作区分组，默认显示工作区树。
  聚焦工作区后按空格展开或折叠，按回车新建会话。
  在新会话页，工作区标签的 **全部 N 个** 和 **Mod+Shift+K** 打开扁平选择器，
  显示最近使用、会话数和总数，选中后决定新会话从哪里开始。
  会话、工作区与中控台弹窗共用同一个位置：按另一个弹窗的快捷键会切换到它，同一时刻只显示一个弹窗。
- **Ctrl+Tab** / **Ctrl+Shift+Tab**（桌面端固定快捷键，
  可在 **设置 → 快捷键** 查看）按最近访问顺序在会话间快速切换：轻点即刻往返上一会话且不闪烁；
  按住 `Ctrl` 稍停（超过 80 毫秒）或连按多次 `Tab` / `Shift+Tab` 弹出无暗色遮罩的紧凑 MRU 列表多跳选择，
  松开 `Ctrl` 立即切换，按 `Esc` 取消，也支持鼠标点选或 `Enter` 确认。
  本窗口访问过的会话排在最前，后面顺接其余近期活跃的未归档常规会话。
- 在平铺会话或工作区树中，通过 **视图选项** 切换分组、排序与归档筛选。
  使用同一份 DSH 配置的客户端共享工作区分组、排序方式和归档筛选。
  平铺会话只在当前弹窗中生效。手动调整的会话顺序和标题栏按钮开关保存在当前浏览器或桌面端。
  选择 **仅显示已归档** 或 **全部对话（显示已归档）** 即可看到归档会话。
  启用「查看归档会话」后，点击归档行或选中后按回车即可只读查看历史，会话保持归档。
  查看器不可用时，该行仅高亮。
- 在工作区树或工作区选择器中，右键点击一行或按 `Shift+F10` 可打开行操作菜单。
  在工作区树中也可点击 `…`。**添加工作区** 调用本机 Host 目录选择器。
- 可选标题栏按钮：在插件详情页打开 **合起侧栏时在标题栏右侧显示按钮**（默认关闭）后，
  左侧栏合起时会在对话标题栏右侧按钮最左侧显示快捷按钮，点击直接切换 `Mod+K` 浮窗。

可直接安装 `@miorin/dsh-workspace-switcher`，或在 **插件 → 添加插件** 中选择构建好的插件目录安装。
切换器已包含所需的共享会话列表与全局浮层协调代码，无需另装共享库。

## 从源码构建

使用 Node.js 22.18 或更新版本和 pnpm。将提供 `./profile` 入口的 `@miorin/dsh-client-preferences`
源码放在相对本目录的 `../../packages/dsh-client-preferences`。
在插件目录依次运行以下命令，先准备共享库，再构建切换器。

```sh
pnpm --dir ../../packages/dsh-client-preferences install --frozen-lockfile
pnpm install --frozen-lockfile
```

## 界面截图

**工作区选择器**

<picture> <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/main-dark.png"> <img
width="576" alt="工作区选择器，显示四条工作区搜索结果" src="docs/assets/screenshots/main-light.png"> </picture>

**新会话入口**

<picture> <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/entry-dark.png">
<img width="104" alt="新会话工作区标签" src="docs/assets/screenshots/entry-light.png"> </picture>

[项目文档](docs/README.md)
