# 新会话页工作区选择的收口：移除 hero 展开，新增 switcher chooser 模式

- 状态：已实施（Web 实机验证通过，待桌面复验）
- 日期：2026-11-29
- 相关：[产品设计](../DESIGN.md)、[实现说明](../IMPLEMENTATION.md)、[文档索引](../README.md)
- 背景：新会话页的 hero 选择器有紧凑层与展开层；switcher 在 hero 在场时进入 choosing 模式。
  两者标题和副标题相同，但列表结构、行信息、底栏和返回不同；从紧凑层进入后，Esc、查询和焦点也不连续。
  用户于 2026-11-29 确认按本记录收口。

## 决定

1. **移除 hero 的展开阶段。** `WorkspacePicker` 只保留紧凑层；删除 `expanded`、
   `onBack`、展开分支和 `SwitcherDialog` 的使用。
   hero 页只剩「标签 → 紧凑弹层」这一层。
2. **switcher 增加 chooser 模式。** 固定扁平列表，沿用最近使用/其他工作区分段、相对时间、会话数、选中勾、
   底栏添加入口与工作区总数；不显示视图选项，不搜索会话，不读写浏览模式的分组偏好。
3. **入口合并。** 紧凑层「全部 N 个」和正常对话之外的 `Mod+Shift+K`（新会话页）都打开同一个 chooser；
   正常对话里的 `Mod+Shift+K` 仍是工作区树。
4. **紧凑层保留为快速选择。** 打开 chooser 时关闭紧凑层；不把紧凑层叠在 modal 下面。
5. **Esc 关闭 chooser，不返回紧凑层，不显示 Back 箭头。** 原焦点仍在时保留；原焦点随紧凑层关闭时回到工作区标签。
6. **查询只向前带。** 从紧凑层进入时带入当前查询；快捷键进入时若紧凑层开着也带入；关闭时不回填紧凑层，
   因为紧凑层会按现有关闭逻辑重置。
7. **焦点有回退。** 关闭时优先保留仍连接的 origin；origin 断开且页面没有其他焦点时回到 hero 标签；
   选中后由 hero owner 接管 composer，不再强制落到 `document.body`。
8. **添加入口与 hero 一致。** 仅本地 Host 且目录流可用时显示；添加成功后选中新工作区并关闭；失败时保留错误提示。
9. **分组偏好只属于浏览模式。** chooser 不读 `groupingPreferences`，也不写；浏览模式的分组、排序和归档筛选不变。
10. **代码结构。** 新增独立的 `ChooserDialog`；`NavigationDialog` 删除 `choosing` 条件；
    `controls` 增加 `openChooser`、`focusTrigger`、查询与 canAdd 桥接。

## 入口与行为

| 场景 | 结果 |
| --- | --- |
| 新会话页点标签 | 紧凑层：搜索、最近五个、全部 N 个、添加工作区 |
| 紧凑层「全部 N 个」 | 关闭紧凑层，打开 chooser；带入当前查询 |
| 新会话页 Mod+Shift+K | 打开 chooser；紧凑层若开着，先带入查询再关闭 |
| 正常对话 Mod+Shift+K | 工作区树：分组、排序、筛选、会话，不变 |
| chooser 回车或单击 | 选中工作区，hero 草稿更新，关闭 |
| chooser Esc | 关闭；原焦点仍在时保留，否则回工作区标签 |
| chooser 添加 | 选目录 → 新工作区 → 选中并关闭 |

chooser 固定扁平；无查询时分「最近使用」（前五）与「其他工作区」；底栏显示添加入口与 N 个工作区；有查询时显示 N 个结果。
没有视图选项、会话搜索、归档筛选或当前会话标记。

## 非目标

- 不删除紧凑层；不改动侧栏、Host 工作区注册表或正常对话的浏览模式。
- 不为 chooser 增加分组、排序或筛选；不把浏览模式的分组偏好带进 chooser。
- 不做 hero 展开到 chooser 的 Back 栈；不把紧凑层叠在 modal 下。
- 不改 DSH 本体；只使用现有插槽、服务与公开组件。

## 成功标准

- [x] 新会话页不再渲染 hero 展开对话框；紧凑层仍可用。
- [x] 「全部 N 个」和 `Mod+Shift+K` 打开同一 chooser；标题、副标题、列表、底栏和勾选一致。
- [x] chooser 显示全部工作区或过滤结果、相对时间、会话数、底栏总数；无视图选项；无会话搜索。
- [x] 查询从紧凑层带入；关闭不回填；紧凑层关闭后重置。
- [x] Esc 或选中后焦点不回 `body`；origin 断开时回到标签；选中后 composer 优先，否则回到标签。
- [x] 正常对话的 `Mod+Shift+K` 仍是工作区树；chooser 不改变浏览模式的分组偏好。
- [ ] 添加入口条件与 hero 一致；成功后选中并关闭（条件已核对，未实际选目录）。
- [x] 八种 locale 不新增文案；现有文案覆盖 chooser（清单检查通过）。
- [x] `npm run check` 通过；一次性 Web profile 回归通过。
- [ ] 桌面端刷新后的最终复验。

## 验证计划

一次性 Web profile 加七个工作区（含嵌套），用 CDP 驱动：

1. 紧凑层搜索 →「全部 N 个」：查询带入、chooser 扁平、底栏总数、选中勾。
2. Esc：焦点在标签，不落到 body。
3. 选中：草稿更新、关闭、焦点在 composer 或标签。
4. 新会话页快捷键进同一 chooser；正常对话快捷键仍是工作区树。
5. 添加：本地可用时成功；成功后选中并关闭。
6. 浏览模式切换分组不影响 chooser；chooser 没有视图选项。
7. 构建、类型、测试通过；桌面端实际刷新后复验。

## 实施备注

- `ChooserDialog` 复用插件自身的 `SwitcherDialog`、`SearchField`、`WorkspaceRowButton`、`SectionHeader`、
  `AddWorkspaceButton`，以及 `buildRows`/`filterRows` 和 `relativeTime`；这些不是 DSH 原生行组件。
  原生复用边界与后续的行交互统一见[原生复用边界](2026-11-29-native-row-reuse.md)。
- 查询和 canAdd 通过 `controls` 桥接；打开 chooser 前先捕获查询，再关闭紧凑层，避免关闭重置清空。
- `focusTrigger` 由 hero 绑定的 `anchorRef` 提供；只在没有其他焦点时调用，避免覆盖 composer。
- 构建产物已更新；桌面端刷新后按验证计划复验。
