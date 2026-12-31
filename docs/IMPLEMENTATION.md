# 工作区切换器实现说明

产品交互与成功标准见[产品设计](DESIGN.md)，入口收口决定见[chooser 模式设计记录](decisions/2026-11-29-chooser-mode.md)，
宿主内置插槽限制评估见[当前 DSH 接口核对](browser-extension-notes.md)。

## 弹窗接入与数据来源

切换器在构建时从 `@miorin/dsh-session-list` 引入 `catalog`、`attention`、`search` 和 `archive` 四个无界面子入口。
代码随客户端一起打包，切换器独立管理弹窗和快捷键。
源码构建步骤见[中文说明](../README.zh.md)。

- 会话、工作区与最近会话切换（`dsh-workspace-switcher:recent`）弹窗通过 `@miorin/dsh-global-overlay` 注册为三个受
  管浮层，并在 `shell.overlay` 中用 `OverlayOutlet` 只渲染当前激活的那一个；同一时刻也只可能有一个受管浮层。
  弹窗消费 DSH 的工作区与会话快照、实时会话状态、消息内容搜索与导航能力，同时保留内置侧栏使用自身组件与扩展贡献；
  两者共享官方最新祖先工作区树归属算法（含 UNC 共享根与同路径别名）。
- 所有受管浮层共用 `dsh-global-overlay` 快捷键模态作用域（`OVERLAY_MODAL`），`sidebar` 与它一起列入快捷键允许的模态。
  切换器不再硬编码中控台的弹窗 ID；中控台、会话状态或常驻会话浮窗打开时两个快捷键与标题栏按钮照常生效并替换当前弹窗。
  焦点由共享管理器记录并在回到无弹窗状态时恢复；归档会话查看器接手时使用不恢复焦点的关闭方式。
- 可选标题栏右侧按钮位于 `src/client/header-button.ts`：
  通过 `plugins.bundle.config` 提供 `KnobsPanel` 开关（`dsh.workspace-switcher.header-button.v1`，
  默认关闭，跨标签页经 `storage` 事件同步）。
  开启且左侧栏合起时，普通会话挂载在 `conversation.session.header.utilities`（`order: -50`），空白 Hero 页通
  过 `@miorin/dsh-sidebar-anchors` 的 `useBlankHeaderAnchor` 在 `[data-conversation-header-corner]` 左侧排队回退；
  点击调用 `controls.toggle('sessions')`。
- 工作区计数通过 `hasSessionRow` 排除侧边会话、子代理会话和缺失的成员，保留空白会话。
  工作区最近使用时间仍取所有成员的最新活动。
  会话导航和 `Ctrl+Tab` 最近记录使用 `isListedSession`，进一步排除空白会话。
  `mainSessionId` 只记录主视图里实际访问的会话。
  打开子代理不会把父会话记成一次访问。
- `sessionActivity` 读取待处理状态、会话自身是否运行、运行中子代理数和未读状态。
  仅子代理运行时，行上只显示子代理状态。
- `Mod+K` 与工作区树的 `Mod+Shift+K` 弹窗在输入停顿 250 毫秒后，通过 `runSearchLanes` 并行查询正文和旧标题。
  切换器把自己的归档筛选映射为 `default`、`show` 或 `only`，并解包 `ctx.sessions.search(query, signal)` 的结果。
  正文最长等待五秒。`createHistorySearch` 每次查询时动态读取可选 Client 服务 `sessionTitleHistorySearch`，
  调用 `searchHistory(query, signal, archive)`；服务不查询正文，
  返回 `ready`（含 `items: {sessionId, snippet}[]` 与 `hasMore`）、`timeout` 或 `unavailable`。
  旧标题摘要由服务本地化，切换归档筛选会重启搜索，并把 `all`、`archived` 或 `unarchived` 交给该服务。
- 每条路径各用一个取消信号，换查询、换归档筛选或关闭弹窗会取消两条路径并忽略晚到结果。
  正文超时只取消正文；任一超时都会保留本地化提示，即使另一条路径仍在等待、没有匹配项或已显示结果。
  共享库按会话 ID 合并结果，平铺结果保留先到匹配的顺序，工作区视图继续按原分组与排序呈现。
  原生正文依赖 Host `session-query-sqlite`（DSH 默认 `openAt: never`）；未启用时继续显示本地和可用的旧标题匹配。
  chooser 不发出搜索请求。
- 新会话页紧凑标签通过接管 `workspace.picker` 呈现最近五个工作区和搜索；
  「全部 N 个」调用 `controls.openChooser(query)` 关闭紧凑层，并打开 switcher 的 chooser 模式。
  chooser 是独立的 `ChooserDialog`，用 `buildRows`/`filterRows` 渲染扁平最近使用列表、相对时间、会话数、
  选中勾和底栏总数；选工作区时走 `controls.pickWorkspace`，最终仍调用 Hero `onPick`，复用草稿和智能体预设流程。
- 查询和添加可用性由 `controls` 桥接：紧凑层在查询变化时写入，打开 chooser 前先捕获，避免关闭紧凑层时的重置清空值。
  `focusTrigger` 由 Hero 绑定的标签 `anchorRef` 提供；关闭时先保留仍连接的 origin，没有其他焦点时再回到标签，
  避免覆盖 Hero owner 设置的 composer。
- chooser 不读写浏览模式的偏好，也不显示视图选项。

## 浏览视图的配置与本机状态

Host 条目 `workspace-switcher` 以 `.volatile()` 声明 `grouping`、`orderBy` 和 `archiveFilter`，关闭自动设置面板。
Client 将该条目的 `configForms` 表单交给
[`@miorin/dsh-client-preferences/profile`](https://github.com/miorin-chan/dsh-client-preferences#readme)。
`NavigationDialog` 订阅配置和本机顺序，单独保存当前弹窗是否平铺。
切换至手动排序时，等 Host 确认后再补齐本机顺序。

旧键 `dsh-workspace-welcome-switcher.grouping` 保存非平铺分组。
旧键 `dsh-workspace-welcome-switcher.session-view` 中只有 `orderBy` 和 `archiveFilter` 参与迁移。
清理旧字段和保存本机 `orders` 时都重新读取该对象，只改动目标字段，保留其他内容。
标题栏按钮继续使用独立的本机开关。

## 行交互与原生复用边界

- 平铺列表与工作区树的行按钮和搜索框回车共用 `NavigationDialog` 的 `choose`。
  `chooseSession` 只在激活归档行时通过 `requestArchive` 读取可选客户端服务 `miorinArchivedSessionViewer`，
  调用 `open(sessionId: SessionId): boolean`。
  只有同步返回 `true` 才收起切换器，并跳过下一帧的焦点恢复，让查看器管理焦点、权限和读取。
  服务缺失、拒绝、接口不兼容或抛错时只高亮该行。
  普通会话和 `Ctrl+Tab` 仍走 `uiWorkspace.openSession`，新会话页的 chooser 独立处理工作区选择。
- 原生行组件 `ProjectRowItem` / `SessionNodeItem` 不是公开复用出口；插件不打包其源码，只通过公开服务复用行交互。
  原生复用清单与限制见[设计记录](decisions/2026-11-29-native-row-reuse.md)。
- `row-interaction.ts` 只提供树与 chooser 共用的 `workspaceMenuTarget`；树的菜单打开状态在 `ResultRow` 里计算。
  树保留自己的行内动作 wrapper、`contextMenu.button` 省略号和悬停快捷操作；chooser 只绑定 `getTriggerProps`。
- chooser 是 combobox：右键或 `Shift+F10` 打开菜单时，行的 focus 事件把该行设为 active 并把焦点送回搜索框；
  菜单关闭后焦点回到搜索框。
  行内不显示路径，行尾没有省略号，选中勾紧随标题；删除工作区后重新计算 active，不把焦点落到 body。
- 紧凑层保留菜单语义：`WorkspaceRowButton` 不接行菜单；原生 hero 的 `Menu` 同样没有右键。
  紧凑层的自绘边界是搜索、相对时间和会话数，原生 `Menu` 无法容纳搜索框。

## 菜单、状态与测试边界

- 视图菜单使用 DSH Web 共享 `Menu` 与原生图标；浏览模式的行内省略号由 `contextMenu.button` 创建，
  右键与 `Shift+F10` 通过 `useContextMenu` 绑定，行内快捷按钮解析 DSH 已注册的同一菜单动作。
- 桌面端最近会话切换通过 `ctx.shortcuts.registerFixed` 注册 `workspace.recentSession`（`Ctrl+Tab`）
  与 `workspace.recentSessionReverse`（`Ctrl+Shift+Tab`），并经 `observeFixedInput` 消费按键、
  在 `window` 捕获阶段监听 `Control` `keyup` 提交（`Shift` 抬起且 `ctrlKey` 仍为真时保持打开）。
  不走可编辑快捷键的 `shortcuts.register`，以避免 Electron 主进程 `before-input-event` 的
  `preventDefault()` 触发 Chromium `suppress_events_until_keydown_` 吞掉后续松键。
  首次按键后设置 80 毫秒防闪烁显现阈值（`REVEAL_DELAY_MS`）：
  阈值内松开 `Ctrl` 直接切换且不挂载浮层；按住超过 80 毫秒、连按第二次 `Tab` / `Shift+Tab`、
  按方向键或从其他受管浮层切入时展开无暗色模糊遮罩的轻浮 `RecentSessionDialog`（`.wsp-modal-layer-floating`，
  柔和淡入且遵循 `prefers-reduced-motion`）。
  `confirm` 真正切换到另一会话时以 `restoreFocus: false` 关闭浮层，由新会话的 `InputBar` 接管焦点；
  取消或停留在原会话时保持默认焦点恢复。
  候选顺序以当前窗口访问记录优先，去重后顺接 `orderByRecency` 排序的其余未归档常规会话，上限 32 条。
