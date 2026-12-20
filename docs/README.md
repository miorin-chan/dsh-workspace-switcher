# 项目文档

- [产品设计](DESIGN.md) — 快捷键、弹窗分组、分隔线改良与成功标准。
- [设计决定：chooser 模式](decisions/2026-11-29-chooser-mode.md) — 移除 hero 展开、入口、紧凑层、Esc 与查询交接。
- [设计决定：原生复用边界与 chooser 行交互](decisions/2026-11-29-native-row-reuse.md) — 行菜单共用、
  右键/`Shift+F10` 与焦点。
- [实现说明](IMPLEMENTATION.md) — `shell.overlay` 接入、菜单与本地状态机制。
- [当前 DSH 接口核对](browser-extension-notes.md) — 内置侧栏和弹窗的扩展范围。
- [变更记录](../CHANGELOG.md)。

## 重拍宣发截图

截图场景位于 [`scripts/shots.mts`](../scripts/shots.mts)，
由公开工具 [`@miorin/dsh-plugin-shots`](https://github.com/miorin-chan/dsh-plugin-shots) 驱动。
在本仓库根目录运行 `npx @miorin/dsh-plugin-shots` 检查主图和入口的明暗两版，
确认无误后加 `--write` 原地更新 `docs/assets/screenshots/`。
README 与市场截图清单使用全部四张，DSH 详情页只使用浅色主图。

开发约定见 [AGENTS.md](../AGENTS.md) 与 [AGENTS.local.md](../AGENTS.local.md)。
