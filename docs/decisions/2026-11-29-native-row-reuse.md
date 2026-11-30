# 原生复用边界与 chooser 行交互

- 状态：已实施（Web 实机验证通过，待桌面复验）
- 日期：2026-11-29
- 修订：同日用户要求 chooser 不显示行尾省略号与路径；右键与 `Shift+F10` 保留。
- 相关：[产品设计](../DESIGN.md)、[实现说明](../IMPLEMENTATION.md)、[chooser 收口](2026-11-29-chooser-mode.md)、
  [文档索引](../README.md)
- 背景：chooser 上线后，用户指出新会话页右键没有选项，并质疑“尽可能使用原生组件”的说法。
  审计确认：紧凑层和 chooser 使用插件自己的 `WorkspaceRowButton`；工作区树使用 `ResultRow` 并接了原生右键。
  现有记录里的“复用”只指插件内部组件，不是 DSH 原生行；右键只是最明显的缺口。

## 审计：原生复用了什么

| 层 | 原生提供 | 本插件的使用 | 不能直接复用的原因 |
| --- | --- | --- | --- |
| 数据与服务 | workspaces/sessions 快照、`contextMenus`、`uiWorkspace`、locale、slots | 是 | — |
| 菜单交互 | `useContextMenu`、`contextMenu.button` factory、workspace/session 贡献 | 工作区树用了；chooser 之前没用 | 平台限制不在服务，chooser 漏接 target |
| 行组件 | `ProjectRowItem` / `SessionNodeItem` | 没有；`WorkspaceRowButton` / `ResultRow` 是插件实现 | 行组件不是公开复用出口；静态打包会复制整个 workspace 插件 |
| 菜单容器 | `Menu` + `MenuEntry`（hero 紧凑层） | 视图选项用了；紧凑层与 chooser 自绘 | `Menu` 不能装搜索框，紧凑层的搜索必须自绘 |
| 图标与状态 | 原生图标、`StateDot`、`Tooltip`、`relativeTime` | 图标和 `StateDot` 用了 | — |

结论：“尽可能一样”只成立在数据、菜单服务、图标和部分原语上；行和壳是自绘的。
原生 hero 紧凑层本身是 `Menu`，菜单项没有右键；紧凑层保留菜单语义，不补右键。
chooser 看起来像侧栏列表（路径、时间、会话数），却少了侧栏行的菜单与省略号，这是割裂的来源。
这是当时的审计；后续修订去掉了 chooser 的路径与行尾省略号，只保留右键和 `Shift+F10` 菜单。

## 决定

1. **紧凑层保持菜单语义。** 不接右键；`WorkspaceRowButton` 仍是菜单行。
   搜索原生 `Menu` 装不下，相对时间和会话数的行布局也要自定义；壳和行内容自绘的边界保留。
2. **chooser 只保留菜单触发，不复制行尾动作区。** 右键、`Shift+F10`、ContextMenu 键打开同一个 workspace 菜单；
   行尾不显示省略号，行内只保留标题、紧随标题的选中勾、相对时间和会话数，不再显示路径。
   菜单项由原生已注册的贡献决定；本机实测包含重命名、显示在 Finder 和删除工作区。
3. **共用菜单目标。** `row-interaction.ts` 只保留 `workspaceMenuTarget`，树的菜单打开状态在树行里计算；
   树保留自己的行内动作 wrapper、行尾省略号和 factory 按钮，chooser 只绑定 `getTriggerProps`。
   这样没有第二份菜单逻辑，也没有只服务 chooser 的动作区。
4. **chooser 的焦点仍属于搜索框。** 它是 combobox：右键或 `Shift+F10` 打开菜单时，行的 focus 不留在行上，
   而是把该行设为 active 并把焦点送回搜索框；菜单关闭后焦点回到搜索框。
   行尾没有省略号；删除工作区后重新计算 active，焦点仍回搜索框，不落到 body。
5. **菜单打开不触发选择。** 右键和 `Shift+F10` 只打开菜单，不选中行、不关闭 chooser；
   `Enter` 仍选中 active 行，`Esc` 仍关闭 chooser。
6. **不为 chooser 增加侧栏的其余行行为。** 不加 HoverCard、拖拽排序、会话 watermark、行尾动作区或行内快捷操作；
   这些属于浏览模式，不是这次要补的行交互。
7. **原生复用边界写进文档。** 现有 chooser 记录的“复用 SwitcherDialog、SearchField、
   WorkspaceRowButton”改成“复用插件自身组件”，并链接本记录；不把插件内部复用说成原生复用。

## 行为表

| 操作 | 紧凑层 | chooser | 工作区树 |
| --- | --- | --- | --- |
| 右键 workspace | 无菜单 | 原生 workspace 菜单（重命名/删除，受权限限制） | 原生 workspace 菜单 |
| `Shift+F10` | 无 | 打开 active 行的菜单；未移动前用当前工作区 | 打开 active 行的菜单 |
| 行尾省略号 | 无 | 无 | hover 显示，打开同一菜单 |
| 行内容 | 标题 + 时间，可带路径后缀 | 标题 + 标题右侧选中勾 + 时间 + 会话数，无路径 | 工作区/会话行 |
| 菜单关闭后的焦点 | — | 搜索框 | 行或省略号按钮 |
| 选中工作区 | 关闭并选中 | 单击行或回车选中，关闭 | 切换到工作区 |

## 非目标

- 不把紧凑层改成原生 `Menu`；不为了右键去掉紧凑层的搜索、相对时间和会话数。
- 不复制或打包 `ProjectRowItem` / `SessionNodeItem`，不改 DSH 本体。
- 不给 chooser 加分组、排序、归档筛选、会话搜索、拖拽或 HoverCard。
- 不改变工作区树已有的右键、省略号和 `Shift+F10` 行为。

## 成功标准

- [x] chooser 行右键或 `Shift+F10` 打开与工作区树相同的 workspace 菜单；
      行内不显示路径，行尾不显示省略号，选中勾紧随标题。
- [x] 打开菜单不选中行、不关闭 chooser；`Enter` 仍选中 active 行。
- [x] 菜单关闭后焦点回 chooser 搜索框；删除工作区后焦点不落 body。
- [x] 紧凑层右键仍无应用菜单；工作区树的菜单、省略号与焦点行为不回归。
- [x] `npm run check` 与脚手架检查通过。
- [x] 一次性 Web profile 实测右键、`Shift+F10`、无路径与无省略号、焦点。
- [ ] 桌面端刷新后复验。

## 验证计划

一次性 Web profile 加七个工作区（含嵌套），用 CDP 驱动：

1. 新会话页打开 chooser；确认行内没有路径行，行尾没有省略号。
2. 右键 workspace 行，确认菜单出现且包含重命名/删除；关闭菜单，确认焦点回搜索框。
3. `ArrowDown` 后按 `Shift+F10`，确认菜单出现；关闭后焦点回搜索框。
4. 触发重命名后取消，确认焦点回搜索框；删除一个工作区，确认焦点不落 body。
5. 紧凑层右键，确认没有应用菜单；工作区树右键仍打开菜单。
6. 截图记录行、菜单与焦点状态；`npm run check` 通过。

## 实施备注

- `row-interaction.ts` 只保留 `workspaceMenuTarget`；树保留自己的行内动作 wrapper、
  `contextMenu.button` 省略号和行内快捷操作。
- chooser 从 `shell.overlay` 只接收 `useContextMenu`；不再需要 `renderFactorySlot`、
  `useRowMenuTarget` 和 workspace locale seat，行上只绑定 `getTriggerProps`。
- 行尾没有省略号；键盘入口是搜索框上的 `Shift+F10`，右键仍可用。
- 原生重命名/删除对话框关闭后若焦点落回 body，`focusout` 回退把焦点送回 chooser 搜索框；对话框仍打开时不抢焦点。
