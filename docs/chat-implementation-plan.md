# Multica 聊天功能落地实施方案（multica-taro）

- 目标仓库：`/home/sjz/Codes/multica-taro`
- 参考实现：`/home/sjz/Codes/multica`（web `packages/views/chat`、移动端 `apps/mobile`、数据层 `packages/core/chat`）
- 平台范围：**H5（浏览器 / PWA）+ 现有 Capacitor Android 打包**。不做小程序、不做 RN、不做桌面浮窗。
- 方案定位：本文档可直接作为开发工单与提示词分发依据，工单之间用批次的「可并行 / 必须串行」约束保证不冲突。

---

## 0. 事实核查

### 0.1 当前 Android 打包链路

结论：**APK 就是一个 WebView 容器，加载 `npm run build:h5` 的产物，和浏览器部署的是同一套 H5 代码**，没有独立的原生 UI 或原生网络层。

链路（依据 `capacitor.config.ts`、`.github/workflows/release.yml`）：

1. CI 里执行 `npm run build:h5`，并注入 `TARO_APP_API_BASE`（默认 `https://multica.wnbgj.com`），产物在 `dist/`。
2. `capacitor.config.ts` 声明 `webDir: 'dist'`、`appId: 'com.multica.mobile'`，即 WebView 直接加载该目录。
3. `release.yml` 在 `android/` 不存在时 `npx cap add android`，随后 `npx cap sync android` 把 `dist/` 同步进 Android 工程。
4. 用 Gradle `assembleDebug` 出 APK；`versionName` 取 Git tag，`versionCode = major*10000 + minor*100 + patch`。

对聊天的具体影响：

| 事实 | 影响 |
| --- | --- |
| WebView 页面 Origin 是 `https://localhost`，没有 nginx 同源反代 | 构建 APK 必须使用绝对 `TARO_APP_API_BASE`；请求层已按该约定实现 |
| `realtime/ws-client.ts` 优先用 `__API_BASE_URL__` 拼 `wss://` | APK 内实时可用，前提是后端 WS 允许 WebView 的 Origin（现有接口已跑通） |
| `Taro.uploadFile` 在 WebView 中走 XHR | 图片附件上传与 H5 同一条代码路径 |
| H5 与 APK 同一份代码 | 聊天功能只需实现一次；所有平台差异判断都走 `process.env.TARO_ENV === 'h5'` |
| 软键盘由 WebView 处理 | 聊天输入框需要真实设备验证「键盘弹起 → 消息列表贴底 → 输入框不被遮挡」 |

### 0.2 「当前用户可调用的 Agent」接口核查

结论：**服务端不存在「返回当前用户可调用 agent」的专用接口。**

存在的是工作区级 `GET /api/agents`（`server/internal/handler/agent.go` 的 `ListAgents`），它只做**可见性**过滤，不做**调用权限**过滤：

| 项 | 事实 |
| --- | --- |
| 路由 | `GET /api/agents`（工作区由 `X-Workspace-Slug` 决定） |
| 过滤逻辑 | `ListAgents` 内 `memberAllowedToViewAgent`：成员能看到自己拥有的私有 agent，owner/admin 能看到他人私有 agent，`public_to` 仅在 allow-list 内可见 |
| 返回字段（与本任务相关） | `id`、`workspace_id`、`runtime_id`、`runtime_bound`、`runtime_availability`、`name`、`description`、`avatar_url`、`status`、`permission_mode`、`invocation_targets[{target_type,target_id}]`、`owner_id`、`archived_at`、`system_key`、`conversation_starters` |
| 调用闸门 | `POST /api/chat/sessions` 与发送消息时会做 `canInvokeAgent` 判定，不通过返回 **403 `invocation_not_allowed`**；agent 未绑定 runtime 返回 **409 `chat agent has no runtime`** |

也就是说：admin 能看到别人的私有 agent，但调用会被拒。前端选择器必须自己再筛一遍，否则用户会在发送时撞 403。

**需要移植的最小权限规则（只保留调用判定，其余全部不做）**，落点 `src/utils/agent-permissions.ts`：

```
canInvokeAgent(agent, ctx: { userId: string | null; role: 'owner'|'admin'|'member' | null }):
  1. ctx.userId 为空 → 拒绝（未登录）
  2. agent.owner_id === ctx.userId → 允许
  3. agent.permission_mode === 'private' → 拒绝（管理员也不放行）
  4. agent.invocation_targets 中存在 target_type === 'workspace' 且 ctx.role 非空 → 允许
  5. agent.invocation_targets 中存在 target_type === 'member' 且 target_id === ctx.userId → 允许
  6. 其余 → 拒绝（team 目标在 v1 不生效）
```

- 依据：`packages/core/permissions/rules.ts` 的 `canAssignAgentToIssue`（L57–L103）。
- 当前用户角色来源：`useMembers()`（`src/hooks/use-api.ts`）里 `member.user_id === user.id` 的 `role`；用户 id 来自 `useAuthStore().user.id`。
- 该规则只用于**过滤 agent 选择器**，最终仍以服务端 403/409 为准；两者都要处理。

---

## 1. 目标与范围

### 1.1 第一版要做

| 能力 | 说明 |
| --- | --- |
| 会话列表 | 置顶分组、最近排序、未读点、最后一条消息预览、新建 / 重命名 / 置顶 / 归档 / 删除 |
| 消息流 | 游标分页（上拉加载更早）、Markdown 渲染、user/assistant 气泡、失败气泡、耗时文案 |
| 发送 | 文本 + 图片附件、乐观插入、失败保留草稿、运行中切换为「停止」 |
| 运行态 | pending-task 状态胶囊（排队 / 运行中 / 等待本地目录）、5s 轮询兜底 |
| 过程轨迹 | 运行中可展开的 `task:message` 步骤列表（工具调用/结果/错误），完成后折叠 |
| 追问建议 | `quick_actions` 胶囊，点击即发送 |
| 附件 | 图片选择 → 上传 → 气泡内图片卡片；发送前可移除 |
| 实时 | `chat:*` 事件写入 React Query 缓存；`task:message` 写入本地运行轨迹；重连后全量失效 |
| 未读角标 | 新增第 4 个 Tab「聊天」，H5 用 Portal 角标，原生分支保留 |
| 空态 | 无会话空态、无可用 agent 提示、agent 未绑定 runtime 提示 |

### 1.2 明确不做

- 小程序 / RN 适配（不做 `Taro.request` / `Taro.connectSocket` 分支）
- 桌面浮窗、FAB、底部 chip bar、拖拽改宽高
- 跨设备草稿恢复（服务端 `draft-restores` 不接，草稿只存本地）
- wakeup（定时回访）的创建与展示；`message_kind === 'wakeup'` 的消息直接隐藏
- `onboarding_kickoff` / `onboarding_opening` 的引导卡片（按普通消息渲染或隐藏）
- 队列发送（`supports_queue` / `queued_tasks`）：运行中只允许停止，不允许继续发
- 项目上下文 `project_id`、@提醒、外部渠道来源标识、i18n、浅色/暗色主题扩展

### 1.3 前端硬约束（每条工单都必须遵守）

1. 字号一律 `calc(<N>px * var(--font-scale))`，禁止裸 `px` 字号（历史 bug：混用导致字号忽大忽小）。
2. 颜色、圆角、间距优先用 `src/app.scss` 里的 CSS 变量与既有页面写法，不新增全局 token。
3. Markdown 复用 `src/components/markdown.tsx` + `src/utils/markdown.ts`；通用 UI 复用 `src/components/ui.tsx`（`Avatar`、`BottomSheet`、`Spinner`、`EmptyState`、`InlineError`、`SubPageHeader`、`PrimaryButton`）。
4. 禁止引入 `taro-ui`、NutUI、任何新 Markdown 库或任何新 npm 依赖。
5. 页面配置沿用现有约定：`navigationStyle: 'custom'`、`disableScroll: true`（需要页面内滚动时）。
6. 只允许改动工单列出的文件；共享文件（`src/app.config.ts`、`src/api/types.ts`、`src/api/mock.ts`、`src/realtime/realtime-bridge.tsx`、`src/hooks/use-tab-badge.ts`、`src/components/tab-badge.*`）只能由指定批次独占修改。

---

## 2. 文件地图

### 2.1 新增

```
src/api/endpoints/chat.ts          Chat HTTP 端点
src/utils/chat-format.ts           耗时/失败原因/标题工具
src/utils/agent-permissions.ts     canInvokeAgent 精简规则
src/stores/chat-store.ts           当前会话、选中 agent、草稿
src/stores/chat-run-store.ts       task:message 运行轨迹（内存）
src/hooks/use-chat.ts              chatKeys + 查询 + 变更 + 缓存写入助手
src/realtime/chat-events.ts        chat:* 事件 → 缓存
src/components/chat/chat-message-bubble.tsx / .scss
src/components/chat/chat-attachment-grid.tsx / .scss
src/components/chat/chat-quick-actions.tsx / .scss
src/components/chat/chat-run-transcript.tsx / .scss
src/components/chat/chat-run-status.tsx / .scss
src/components/chat/chat-composer.tsx / .scss
src/components/chat/chat-agent-picker.tsx / .scss
src/components/chat/chat-session-row.tsx / .scss
src/pages/chat/index.tsx / index.config.ts / index.scss
src/pages/chat-sessions/index.tsx / index.config.ts / index.scss
src/assets/tab/chat.png / chat-active.png   81x81 PNG
```

### 2.2 改动

```
src/api/types.ts                   追加 Chat* 类型；扩展 Agent 字段
config/index.ts                    注入 __LIVE_API__ 开关
global.d.ts                        声明 __LIVE_API__
src/api/mock.ts                    支持 TARO_APP_LIVE_API；补 chat fixtures
src/realtime/realtime-bridge.tsx   放开 dev、分发 chat:*、转发 task:message
src/app.config.ts                  注册两个页面；tabBar 插入「聊天」
src/hooks/use-tab-badge.ts         同时同步收件箱(0)与聊天(1)角标
src/components/tab-badge.h5.tsx    渲染两个角标
src/components/tab-badge.scss      4 等分定位
```

---

## 3. 分期工单

批次总览：

| 批次 | 串行/并行 | 工单 | 依赖 |
| --- | --- | --- | --- |
| A1 | 串行（1） | T01 类型底座 | — |
| A2 | 并行（4） | T02 端点、T03 工具、T04 store、T05 mock | T01 |
| A3 | 串行（1） | T06 hooks | T01、T02 |
| B1 | 并行（5） | T07 追问胶囊、T08 运行状态+轨迹、T09 输入框、T10 agent 选择、T11 会话行 | A3 |
| B2 | 串行（1） | T12 消息气泡（含附件） | B1（T07、T08） |
| C | 并行（2） | T13 聊天页、T14 会话列表页 | B2、B1（T09、T10、T11） |
| D | 并行（2） | T15 实时接线、T16 Tab 与角标 | A3、C |
| E | 串行（1） | T17 联调与验收 | 全部 |

### T01 类型底座

- 目标：把聊天与 agent 权限所需的类型落到 `src/api/types.ts`。
- 文件：改 `src/api/types.ts`。
- 内容：
  - 从 `/home/sjz/Codes/multica/packages/core/types/chat.ts` 搬运并裁剪：`ChatSession`、`ChatLastMessage`、`ChatMessage`、`ChatMessagesPage`、`ChatMessageKind`、`ChatQuickAction`、`ChatPendingTask`、`SendChatMessageResponse`。
  - `ChatMessage.attachments?: Attachment[]`（复用已有 `Attachment`）。
  - 扩展已有 `Agent`：新增 `owner_id: string | null`、`permission_mode: 'private' | 'public_to'`、`invocation_targets?: { target_type: 'workspace'|'member'|'team'; target_id: string | null }[]`、`status?: string`、`runtime_availability?: string`、`system_key?: string`。全部可选，避免破坏既有用法。
  - 新增 `TaskMessagePayload`（`task_id`、`chat_session_id?`、`seq`、`type: 'text'|'thinking'|'tool_use'|'tool_result'|'error'`、`tool?`、`content?`、`input?`、`output?`）。
- 完成标准：`npm run typecheck` 通过；无 `any`。

### T02 HTTP 端点

- 目标：`src/api/endpoints/chat.ts`，全部走 `getApiClient()`，风格对齐 `src/api/endpoints/inbox.ts`。
- 文件：新增 `src/api/endpoints/chat.ts`。
- 端点：
  - `listChatSessions(status = 'all')` → `GET /api/chat/sessions?status=`
  - `getChatSession(id)` → `GET /api/chat/sessions/{id}`
  - `createChatSession({agent_id, title?, project_id?})` → `POST /api/chat/sessions`
  - `updateChatSession(id, {title})` → `PATCH /api/chat/sessions/{id}`
  - `setChatSessionPinned(id, pinned)` → `PATCH /api/chat/sessions/{id}/pin`
  - `setChatSessionArchived(id, archived)` → `PATCH /api/chat/sessions/{id}/archive`
  - `deleteChatSession(id)` → `DELETE /api/chat/sessions/{id}`
  - `markChatSessionRead(id)` → `POST /api/chat/sessions/{id}/read`
  - `listChatMessagesPage(id, {before?, limit=50})` → `GET .../messages/page?limit=&before_created_at=&before_id=`
  - `sendChatMessage(id, {content, attachment_ids?})` → `POST .../messages`，body `{content, steer: true, attachment_ids?}`
  - `getPendingChatTask(id)` → `GET .../pending-task`
  - `cancelChatTask(taskId)` → `POST /api/tasks/{taskId}/cancel`
- 完成标准：`npm run typecheck` 通过。

### T03 工具层

- 目标：格式化与权限。
- 文件：新增 `src/utils/chat-format.ts`、`src/utils/agent-permissions.ts`。
- 内容：
  - `formatElapsedMs(ms)` / `formatElapsedSecs(secs)`：`<60s` 显示 `38s`，否则 `2m 5s` / `2m`。
  - `FAILURE_REASON_LABELS: Record<string,string>`：从 `/home/sjz/Codes/multica/apps/mobile/locales/zh-Hans/chat.json` 的 `failure_reason` 段整段照搬（键把 `.` 换成 `_`）。
  - `failureReasonLabel(reason)`：未知/空 → `运行失败`。
  - `chatSessionTitle(title)`：空 → `新聊天`。
  - `canInvokeAgent(agent, ctx)`：见 §0.2 六条规则。
- 完成标准：`npm run typecheck` 通过；两个文件不 import React/Taro。

### T04 客户端状态

- 目标：跨页面共享的聊天 UI 状态 + 运行轨迹。
- 文件：新增 `src/stores/chat-store.ts`、`src/stores/chat-run-store.ts`。
- 内容：
  - `chat-store`（zustand）：`activeSessionId`、`selectedAgentId`、`drafts: Record<string, {text, attachments}>`；`setActiveSession`、`setSelectedAgent`、`setDraft`、`clearDraft`、`pruneDrafts(sessionIds)`。
  - 持久化：手动读写 `Taro.getStorageSync/setStorageSync`，key `chat_ui_v1:<workspaceSlug>`（slug 取 `useWorkspaceStore.getState().currentSlug ?? 'default'`）；只持久化草稿与 selectedAgentId，不持久化 activeSessionId。
  - `chat-run-store`（zustand，纯内存）：`runs: Record<taskId, TaskMessagePayload[]>`；`pushRunMessage(taskId, payload)` 按 `seq` 去重、上限 200 条；`clearRun(taskId)`；`resetAll()`（工作区切换时）；`buffered` + `bufferRunMessage` / `claimBufferedRun`：发送响应返回前先暂存「taskId 还未注册」的首帧，拿到真实 taskId 后合并进 `runs`。
- 完成标准：`npm run typecheck` 通过；不引入 `zustand/middleware`。

### T05 开发数据层

- 目标：让 UI 在没有真实后端 / agent runtime 时也能开发调试。
- 文件：改 `config/index.ts`（`defineConstants` 注入 `__LIVE_API__`）、`global.d.ts`（声明）、`src/api/mock.ts`。
- 内容：
  - `config/index.ts` 的 `defineConstants` 增加 `__LIVE_API__: JSON.stringify(process.env.TARO_APP_LIVE_API === '1')`。
  - `src/api/mock.ts`：`USE_MOCK = !__LIVE_API__ && process.env.NODE_ENV === 'development'`，即 `TARO_APP_LIVE_API=1 npm run dev:h5` 走真实代理。
  - 新增 chat fixtures：3 个会话（1 个 pinned、1 个有未读、1 个已归档）、每个会话 8~15 条消息（含 1 条失败消息、1 条带 `elapsed_ms`、1 条带 `quick_actions`）、`pending-task` 支持「发送后返回 task_id，3 秒后模拟 `chat:done` 追加一条 assistant 消息」。
  - 支持 `POST .../messages` 追加到内存数组、`PATCH` 置顶/归档/改名、`DELETE` 删除、`/read` 清未读。
  - `GET .../messages/page` 的分页方向与服务端一致：page 0 是最新窗口，**页内按 `created_at` 升序**，`next_cursor` 指向页内最旧的那条（服务端先按 `created_at DESC, id DESC` 取窗口再整页反转）；mock 用 `windowed.slice(-limit)` 取尾部、**不做 newest-first 反转**，避免 mock 掩盖客户端的顺序问题。
  - `POST .../messages` 落库时把 `attachment_ids` 映射成附件对象（mock 内维护 `MOCK_ATTACHMENTS` 注册表），否则回复后的整页 refetch 会让图片预览消失。
  - 不改动既有 fixtures 行为。
- 完成标准：`npm run typecheck`；`npm run dev:h5` 打开 `/pages/chat/index` 能看到 mock 会话（页面在 T13 落地前可用临时直连 URL 验证，或在 T17 验收）。

### T06 数据 hooks

- 目标：`src/hooks/use-chat.ts`。
- 文件：新增 `src/hooks/use-chat.ts`。
- 内容：
  - 本地导出 `chatKeys`（不要改 `src/hooks/use-api.ts` 的 `queryKeys`）：
    `sessions(slug)`、`session(slug,id)`、`messages(slug,id)`、`pendingTask(slug,id)`、`unreadCount(slug)`，均为 `['chat', slug, ...]`。
  - 查询：`useChatSessions()`（`staleTime 15s`，排序：pinned 优先，其次 `last_message.created_at` 倒序）、`useChatMessages(sessionId)`（`useInfiniteQuery`，`getNextPageParam` 取 `next_cursor`，`staleTime Infinity`）、`useChatPendingTask(sessionId)`（有 `task_id` 时 `refetchInterval 5000`）、`useChatUnreadCount()`（未归档且 `has_unread` 的会话数）。
  - 变更：`useCreateChatSession`、`useSendChatMessage`（`onMutate` 乐观追加临时消息 + 乐观 pending，`onError` 回滚，`onSuccess` 用返回的 `message_id/created_at/task_id` 替换）、`useCancelChatTask`、`useUpdateChatSession`、`usePinChatSession`、`useArchiveChatSession`、`useDeleteChatSession`、`useMarkChatSessionRead`（成功后本地把 `has_unread=false`）。
  - 导出缓存助手供 T15 复用：`appendMessage(queryClient, slug, sessionId, msg)`、`upsertMessage(...)`、`patchMessage(...)`、`setPendingTask(...)`、`clearPendingTask(...)`，内部处理 `InfiniteData` 多页去重与 `created_at` 升序。
- 完成标准：`npm run typecheck` 通过；不存在对 `src/hooks/use-api.ts` 的修改。

### T07 追问胶囊

- 目标：`chat-quick-actions.tsx`。
- 文件：新增 `src/components/chat/chat-quick-actions.tsx` / `.scss`。
- 内容：入参 `{ actions, disabled, onPick }`；横向可滚动的胶囊列表，`primary` 用主色描边；最多渲染 3 个；点击回传 `action.prompt`。参考 `/home/sjz/Codes/multica/apps/mobile/components/chat/chat-message-list.tsx` 的 quick-actions 段落。
- 完成标准：`npm run typecheck`。

### T08 运行状态与过程轨迹

- 目标：`chat-run-status.tsx` + `chat-run-transcript.tsx`。
- 文件：新增 `src/components/chat/chat-run-status.tsx` / `.scss`、`src/components/chat/chat-run-transcript.tsx` / `.scss`。
- 内容：
  - `ChatRunStatus`：入参 `{ pendingTask, startedAt, runMessages }`；文案优先级 `waiting_local_directory`（等待本地目录）→ `queued`（排队中）→ 运行中（按最近一条 `tool_use` 映射：命令/读文件/搜索/编辑/联网）；带 1s 自增的耗时；无 pending 时不渲染。
  - `ChatRunTranscript`：入参 `{ runMessages, taskId }`；默认折叠，标题 `N 个步骤`；展开后按 `seq` 渲染 `tool_use`（工具名 + 参数摘要）、`tool_result`（结果，超长截断 240 字）、`error`（红色）；空轨迹不渲染。
  - 只做展示，不发请求。参考 `/home/sjz/Codes/multica/apps/mobile/lib/run-transcript.ts` 与 `/home/sjz/Codes/multica/apps/mobile/components/chat/status-pill.tsx`、`chat-timeline.tsx`。
- 完成标准：`npm run typecheck`。

### T09 输入框

- 目标：`chat-composer.tsx`。
- 文件：新增 `src/components/chat/chat-composer.tsx` / `.scss`。
- 内容：
  - 入参：`{ value, attachments, sending, disabled, runtimeMissing, onChange, onSend, onStop, onPickImage, onRemoveAttachment }`。
  - `Taro.Textarea`（`autoHeight`、`maxlength 8000`、`adjustPosition`）；发送按钮空文本/上传中禁用；`sending` 时展示停止按钮。
  - 附件缩略图行（可删除），上传中显示 `Spinner`。
  - 底部 `padding-bottom: calc(10px + env(safe-area-inset-bottom))`；字号全部走 `--font-scale`。
- 完成标准：`npm run typecheck`。

### T10 Agent 选择

- 目标：`chat-agent-picker.tsx`。
- 文件：新增 `src/components/chat/chat-agent-picker.tsx` / `.scss`。
- 内容：基于 `BottomSheet`；`useAgents()` + `useMembers()` + `useAuthStore().user.id`，用 `canInvokeAgent` 过滤；隐藏 `archived_at` 非空与 `system_key === 'mika'` 的 agent；条目显示 `Avatar` + 名称 + 描述一行 + `runtime_bound === false` 时「未绑定运行时」标记；选中回调 `onSelect(agent)`。
- 完成标准：`npm run typecheck`。

### T11 会话行

- 目标：`chat-session-row.tsx`。
- 文件：新增 `src/components/chat/chat-session-row.tsx` / `.scss`。
- 内容：入参 `{ session, active, onSelect, onMore }`；左侧 `Avatar`（用 agent 头像，取 `useAgents` 映射，缺省首字母）、标题（`chatSessionTitle`）、最后一条消息预览（含 `failure_reason` 时显示「运行失败」）、右侧时间（今天显示 `HH:mm`，否则 `MM-DD`）+ 未读圆点；`onMore` 由调用方弹出操作面板。
- 完成标准：`npm run typecheck`。

### T12 消息气泡

- 目标：`chat-message-bubble.tsx` + `chat-attachment-grid.tsx`。
- 文件：新增 `src/components/chat/chat-message-bubble.tsx` / `.scss`、`src/components/chat/chat-attachment-grid.tsx` / `.scss`。
- 依赖：T07、T08（import 这两个组件）。
- 内容：
  - user 右对齐实色气泡，纯文本；assistant 左对齐白底气泡，正文用 `Markdown`。
  - `failure_reason` 非空 → 失败气泡（红色边）+ `failureReasonLabel` + `elapsed_ms`（`失败耗时 12s`）。
  - `elapsed_ms` 且成功 → 气泡下 `回复耗时 38s`。
  - 附件网格：图片用 `markdown_url || url` 渲染，点击 `Taro.previewImage`；非图片显示文件名卡片。
  - `quick_actions` 渲染在气泡下方，`onPickQuickAction(prompt)`。
  - 运行中（最后一条 assistant 之后）由页面插槽传入 `ChatRunStatus`，气泡组件不自己取数据。
  - `message_kind === 'wakeup' | 'onboarding_kickoff'` 返回 `null`。
- 完成标准：`npm run typecheck`；不新增 Markdown 实现。

### T13 聊天页

- 目标：`pages/chat/index`，Tab 页。
- 文件：新增 `src/pages/chat/index.tsx`、`index.config.ts`（`navigationStyle:'custom'`、`disableScroll:true`）、`index.scss`。
- 依赖：T06、T09、T10、T12、T01。
- 内容：
  1. 会话解析：`useRouter().params.session` → `chat-store.activeSessionId` → 最近一个会话；都没有则空态（居中「开始新的对话」+ 选择 agent 按钮）。
  2. Header：会话标题（点击 `Taro.navigateTo('/pages/chat-sessions/index')`）、右侧「新对话」按钮；`SubPageHeader` 不适用（Tab 页），用 `PageHeader` 风格自绘。
  3. Banner：无可用 agent；当前 agent `runtime_bound === false` 或 `runtime_availability === 'offline'` 时提示「智能体未绑定/离线运行时，暂时无法回复」。
  4. 消息列表：`ScrollView`（`scroll-y`、`scroll-with-animation`、`scrollIntoView`），上拉触顶加载更早（`scrollTop < 40` 且 `hasNextPage`）；新消息时若用户接近底部则自动贴底，否则显示「回到底部」按钮。
  5. 发送：`ensureSession()`（无会话时 `createChatSession({agent_id: selectedAgentId})`，未选 agent 则先开选择器）→ 调用 `useSendChatMessage`；成功后清空草稿，失败保留草稿并 `Taro.showToast`。
  6. 图片：`Taro.chooseImage({count:9-size})` → `uploadFile`（复用 `src/api/endpoints/issues.ts`）→ 本地附件列表；发送时传 `attachment_ids`。
  7. 运行态：`useChatPendingTask` + `chat-run-store` 的 `runs[task_id]`；停止调用 `cancelChatTask`，成功后清 pending 并失效消息。
  8. 进入会话且 `has_unread` 时 `markChatSessionRead`。
  9. 挂载 `<TabBadge />`（与 inbox/issues/settings 页一致）。
- 完成标准：`npm run typecheck`、`npm run build:h5`；无 `any`。

### T14 会话列表页

- 目标：`pages/chat-sessions/index`（二级页）。
- 文件：新增 `src/pages/chat-sessions/index.tsx`、`index.config.ts`、`index.scss`。
- 依赖：T06、T10、T11。
- 内容：
  - `SubPageHeader` 标题「聊天」，右侧「新对话」。
  - 分组：置顶 / 全部；底部「已归档」折叠区（`status === 'archived'`）。
  - 行操作：点击选中 → 写 `chat-store.activeSessionId` → `Taro.navigateBack()`；行尾「⋯」打开 `BottomSheet`：重命名（`Input` + 确认，`updateChatSession`）、置顶/取消置顶、归档/取消归档、删除（`Taro.showModal` 二次确认）。
  - 新建：打开 `ChatAgentPicker`，选中后 `createChatSession` → 写入 active/selected → 返回。
  - 空态复用 `EmptyState`。
- 完成标准：`npm run typecheck`、`npm run build:h5`。

### T15 实时接线

- 目标：聊天事件写入缓存 + 放开开发环境。
- 文件：新增 `src/realtime/chat-events.ts`；改 `src/realtime/realtime-bridge.tsx`。
- 依赖：T06。
- 内容：
  - `applyChatEvent(queryClient, slug, message): boolean`：
    - `chat:message` → 若 `chat_session_id` 已有消息缓存则 `upsertMessage`（按 id 去重）；同时失效会话列表（更新预览）。
    - `chat:done` → `payload.message_id && content` 时追加 assistant 消息（带 `elapsed_ms`、`message_kind`、`quick_actions`），否则失效消息；清除 pending；失效会话列表。
    - `chat:quick_actions` → `patchMessage(message_id, {quick_actions})`。
    - `chat:session_read` → 本地置 `has_unread=false`（失效即可）。
    - `chat:session_created|updated|deleted|wakeup_changed`、`chat:cancel_finalized` → 失效会话列表；`deleted` 额外移除缓存，若等于 `activeSessionId` 则清空。
    - `task:message` → 用 `task_id` 判定是否持有该轨迹（run store 里已有帧，或该 session 的 `pending-task` 缓存指向它），命中则 `pushRunMessage(task_id, payload)` 并返回 `true`（不触发 issue 失效）。发送响应还没回来（`pending-task` 仍是 `temp-*` 占位）时，首个帧先写入 `chat-run-store` 的 `bufferRunMessage`，等 `setPendingTask` 写入真实 taskId 时用 `claimBufferedRun` 合并，保证首帧不丢；无 `issue_id` 的聊天帧一律返回 `true`。
    - 其余 `task:*` → 失效当前 slug 下所有 pending-task 查询；带 `chat_session_id` 的聊天生命周期事件（`task:queued` / `dispatched` / `completed` 等）返回 `true` 消费掉，不再落到 bridge 的通用 `task:*` 分支失效 issues；只有 issue 运行事件返回 `false`。
  - `realtime-bridge.tsx`：在 `handleMessage` 顶部无条件调用 `applyChatEvent(...)`，返回 `true` 即 return；`applyChatEvent` 内部只接管 `chat:*` 与 `task:*`，其余事件返回 `false` 继续走 issue/inbox 分支。删除 `process.env.NODE_ENV !== 'production'` 的早退（`config/dev.ts` 已配好 `/ws` 代理且关闭了 devServer 自带 WS）。
  - 断线重连后调用 `queryClient.invalidateQueries({ queryKey: ['chat'] })`（用 `onStatus` 回调检测从 `disconnected → connected`）。
- 完成标准：`npm run typecheck`、`npm run build:h5`；`npm run dev:h5` 下 WS 能连上（Network 面板 `101 Switching Protocols`）。

### T16 Tab 与角标

- 目标：新增第 4 个 Tab 并接未读角标。
- 文件：改 `src/app.config.ts`、`src/hooks/use-tab-badge.ts`、`src/components/tab-badge.h5.tsx`、`src/components/tab-badge.scss`；新增 `src/assets/tab/chat.png`、`src/assets/tab/chat-active.png`。
- 依赖：T06、T13、T14。
- 内容：
  - `pages` 追加 `pages/chat/index`、`pages/chat-sessions/index`。
  - `tabBar.list` 顺序改为：收件箱(0) / 聊天(1) / 任务(2) / 我的(3)；聊天图标 81x81 PNG，灰度 `#98a2b3`、选中 `#4c84ff`，样式与现有图标一致（可用 Python PIL 生成脚本，脚本放 `/tmp`，不提交）。
  - `use-tab-badge.ts`：抽成同时同步 index 0（收件箱）与 index 1（聊天），非 H5 分支继续用 `Taro.setTabBarBadge/removeTabBarBadge`。
  - `tab-badge.h5.tsx`：渲染两个角标（收件箱 + 聊天），聊天未读数用 `useChatUnreadCount()`。
  - `tab-badge.scss`：4 等分定位 `left: calc(12.5% + 7px)`（index 0）与 `calc(37.5% + 7px)`（index 1），保留 `z-index: 9999` 与安全区底部偏移。
- 完成标准：`npm run typecheck`、`npm run build:h5`；H5 上两个 Tab 角标位置正确且不被遮挡。

### T17 联调与验收

- 目标：端到端跑通并修尾。
- 文件：允许在所有聊天相关文件内做最小修正；不得改动与聊天无关的模块。
- 依赖：T01–T16。
- 内容：按 §4.5 的验收清单逐项过；补齐遗漏的空态/错误提示；确认 `tab-badge` 不与 `inbox` 现有行为冲突。
- 完成标准：见 §4.5。

---

## 4. 提示词集合

### 4.1 使用方式

- 批次内提示词可同时发给不同 agent；**同一批次内不得出现同一文件的改动**。
- 每完成一个批次，先跑该批次的验收命令，再进入下一批。
- 所有提示词都已自包含（仓库路径、范围、既有约定、边界、验收）。直接整段复制即可。

### 4.2 可并行提示词

#### 批次 A2（4 个并行）

```text
【T02 / multica-taro / 可并行】
仓库：/home/sjz/Codes/multica-taro（Taro 4 + React 18 + TanStack Query + zustand，H5 优先）。
任务：新增 src/api/endpoints/chat.ts，封装聊天 HTTP 端点。
约定：参照 src/api/endpoints/inbox.ts 的写法，统一用 getApiClient().get/post/patch/delete，不自己拼 fetch，不引入依赖。
端点：listChatSessions(status='all')、getChatSession(id)、createChatSession({agent_id,title?,project_id?})、updateChatSession(id,{title})、setChatSessionPinned(id,pinned)、setChatSessionArchived(id,archived)、deleteChatSession(id)、markChatSessionRead(id)、listChatMessagesPage(id,{before?,limit=50})（query: limit/before_created_at/before_id）、sendChatMessage(id,{content,attachment_ids?})（body 需含 steer:true）、getPendingChatTask(id)、cancelChatTask(taskId)（POST /api/tasks/{taskId}/cancel）。
类型：从 '@/api/types' 导入，Chat* 类型由 T01 提供；若类型暂缺，先只写函数签名并在注释标明依赖 T01，不要自己新增类型定义。
边界：只新增这一个文件；不改 client.ts、types.ts、use-api.ts。
验收：cd /home/sjz/Codes/multica-taro && npm run typecheck 通过。
```

```text
【T03 / multica-taro / 可并行】
仓库：/home/sjz/Codes/multica-taro。
任务：新增两个纯工具文件 src/utils/chat-format.ts 与 src/utils/agent-permissions.ts。
chat-format.ts：
1) formatElapsedSecs(secs) 与 formatElapsedMs(ms)：<60s 输出 "38s"，否则 "2m 5s" / "2m"；
2) FAILURE_REASON_LABELS 与 failureReasonLabel(reason)：把 /home/sjz/Codes/multica/apps/mobile/locales/zh-Hans/chat.json 中 failure_reason 段全部键值照搬，键里的 "." 替换为 "_"，未知或空返回 "运行失败"；
3) chatSessionTitle(title)：空值返回 "新聊天"。
agent-permissions.ts：实现 canInvokeAgent(agent, ctx)，规则见 /home/sjz/Codes/multica/packages/core/permissions/rules.ts 的 canAssignAgentToIssue（L57-L103）：userId 为空拒绝；owner_id === userId 允许；permission_mode==='private' 拒绝；invocation_targets 含 workspace 且 role 非空允许；含 member 且 target_id===userId 允许；其余拒绝。返回 {allowed:boolean, reason?:string}。
边界：只新增这两个文件；不 import React/Taro；不改 src/api/types.ts（Agent 新字段由 T01 提供，缺失时用可选字段访问）。
验收：cd /home/sjz/Codes/multica-taro && npm run typecheck。
```

```text
【T04 / multica-taro / 可并行】
仓库：/home/sjz/Codes/multica-taro（zustand 已在用，参考 src/stores/auth-store.ts）。
任务：新增 src/stores/chat-store.ts 与 src/stores/chat-run-store.ts。
chat-store：activeSessionId、selectedAgentId、drafts（key 为 sessionId 或 '__new__'，值 {text, attachments:Attachment[]}）；actions：setActiveSession、setSelectedAgent、setDraft、clearDraft、pruneDrafts(ids)。持久化用 Taro.getStorageSync/setStorageSync，key 为 `chat_ui_v1:${useWorkspaceStore.getState().currentSlug ?? 'default'}`，只存草稿与 selectedAgentId。
chat-run-store：纯内存，runs: Record<taskId, TaskMessagePayload[]>；pushRunMessage(taskId,payload) 按 seq 去重、单任务上限 200；clearRun(taskId)；resetAll()。
边界：只新增这两个文件；不改现有 store；不引入 zustand/middleware 或新依赖。
验收：cd /home/sjz/Codes/multica-taro && npm run typecheck。
```

```text
【T05 / multica-taro / 可并行】
仓库：/home/sjz/Codes/multica-taro。
任务：只改 config/index.ts、global.d.ts、src/api/mock.ts，让聊天 UI 可以在无后端、无 agent runtime 的开发环境调试。
要求：
1) config/index.ts 的 defineConstants 增加 __LIVE_API__: JSON.stringify(process.env.TARO_APP_LIVE_API === '1')；global.d.ts 追加 declare const __LIVE_API__: boolean；
2) src/api/mock.ts 的 USE_MOCK 改为 !__LIVE_API__ && process.env.NODE_ENV === 'development'，并在文件顶部注释同步说明 TARO_APP_LIVE_API=1 可切真实代理；
3) 在 mockFetch 里补 chat 路由：GET /api/chat/sessions、GET /api/chat/sessions/:id、POST /api/chat/sessions、PATCH /api/chat/sessions/:id、PATCH .../pin、PATCH .../archive、DELETE /api/chat/sessions/:id、POST .../read、GET .../messages/page、POST .../messages、GET .../pending-task、POST /api/tasks/:id/cancel；
4) fixtures：3 个会话（一个 pinned、一个有未读、一个 archived），每个 8~15 条消息，其中包含 1 条 failure_reason + elapsed_ms 的 assistant 消息、1 条带 quick_actions 的消息；图片附件用 MOCK_IMAGE；
5) GET .../messages/page 按服务端语义实现：page 0 为最新窗口、页内 created_at 升序、next_cursor 指向页内最旧一条（取尾部 slice，不要 newest-first 反转）；POST messages 写入内存数组时把 attachment_ids 映射成附件对象（模块级注册表），保证 refetch 后图片预览不丢；返回 {message_id, task_id, created_at, supports_queue:true}，并在 3 秒后用 setTimeout 追加一条 assistant 消息；cancel 清 pending；
6) 不改动任何既有 fixtures 的返回结构与行为。
边界：只改这三个文件；不动 client.ts。
验收：cd /home/sjz/Codes/multica-taro && npm run typecheck。
```

#### 批次 B1（5 个并行）

```text
【T07 / multica-taro / 可并行】
仓库：/home/sjz/Codes/multica-taro。
任务：新增 src/components/chat/chat-quick-actions.tsx 与 chat-quick-actions.scss。
接口：ChatQuickActions({ actions, disabled, onPick })，actions 为 {label,prompt,primary?}[]，最多渲染 3 个，横向滚动胶囊，primary 用主色描边，点击回传 prompt。
样式：复用 src/app.scss 的 CSS 变量；字号必须 calc(Npx * var(--font-scale))。
参考：/home/sjz/Codes/multica/apps/mobile/components/chat/chat-message-list.tsx 的 quick actions 部分（只借鉴逻辑与文案结构，不照搬 RN 组件）。
边界：只新增这两个文件；不引入依赖；不改其他文件。
验收：cd /home/sjz/Codes/multica-taro && npm run typecheck。
```

```text
【T08 / multica-taro / 可并行】
仓库：/home/sjz/Codes/multica-taro。
任务：新增 src/components/chat/chat-run-status.tsx/.scss 与 chat-run-transcript.tsx/.scss。
ChatRunStatus({pendingTask, startedAt, runMessages})：无 task_id 返回 null；状态文案优先级 waiting_local_directory（等待本地目录）→ queued（排队中）→ 运行中，运行中按最近一条 tool_use 的 tool 映射（bash/exec=执行命令，read/glob=读取文件，grep=搜索代码，write/edit=修改文件，web_search=联网搜索），附 1s 自增耗时（使用 T03 的 formatElapsedSecs）。
ChatRunTranscript({runMessages, taskId})：默认折叠，标题 "N 个步骤"；展开按 seq 渲染 tool_use（工具名+入参摘要）、tool_result（结果截断 240 字）、error（红色）；空数组返回 null。
参考：/home/sjz/Codes/multica/apps/mobile/lib/run-transcript.ts、apps/mobile/components/chat/status-pill.tsx、apps/mobile/components/chat/chat-timeline.tsx。
边界：只新增这四个文件；只做展示不发请求；字号用 calc(Npx * var(--font-scale))；不引入依赖。
验收：cd /home/sjz/Codes/multica-taro && npm run typecheck。
```

```text
【T09 / multica-taro / 可并行】
仓库：/home/sjz/Codes/multica-taro（Taro 组件只能用 @tarojs/components）。
任务：新增 src/components/chat/chat-composer.tsx 与 chat-composer.scss。
接口：({ value, attachments, sending, disabled, runtimeMissing, onChange, onSend, onStop, onPickImage, onRemoveAttachment })。
实现：Taro Textarea（autoHeight、maxlength 8000、adjustPosition），底部固定；空文本或上传中禁用发送；sending 时发送按钮换成"停止"；附件缩略图行可删除，上传中显示 components/ui.tsx 的 Spinner；runtimeMissing 时显示禁用提示"智能体暂不可用"；底部 padding-bottom: calc(10px + env(safe-area-inset-bottom))。
约束：字号 calc(Npx * var(--font-scale))；颜色用 app.scss 变量；复用 ui.tsx 组件。
边界：只新增这两个文件；不改其他文件；不引入依赖。
验收：cd /home/sjz/Codes/multica-taro && npm run typecheck。
```

```text
【T10 / multica-taro / 可并行】
仓库：/home/sjz/Codes/multica-taro。
任务：新增 src/components/chat/chat-agent-picker.tsx 与 .scss，基于 src/components/ui.tsx 的 BottomSheet。
接口：({ open, onClose, onSelect })。
数据：useAgents()、useMembers()（都在 src/hooks/use-api.ts）、useAuthStore().user.id；用 T03 的 canInvokeAgent 过滤（role 从 members 里 user_id 匹配得到）；再过滤掉 archived_at 非空与 system_key==='mika'。
展示：Avatar + 名称 + 单行描述 + runtime_bound===false 时"未绑定运行时"标签；空列表用 EmptyState。
边界：只新增这两个文件；不改 ui.tsx；不引入依赖；字号 calc(Npx * var(--font-scale))。
验收：cd /home/sjz/Codes/multica-taro && npm run typecheck。
```

```text
【T11 / multica-taro / 可并行】
仓库：/home/sjz/Codes/multica-taro。
任务：新增 src/components/chat/chat-session-row.tsx 与 .scss。
接口：({ session, active, onSelect, onMore })，session 为 ChatSession。
展示：Avatar（agent 头像，由父级传入或按 agent_id 自行用 useAgents 映射，缺省首字母）、标题用 T03 的 chatSessionTitle、预览取 last_message.content（failure_reason 非空时显示"运行失败"）、右侧时间（今天 HH:mm，否则 MM-DD）+ 未读圆点（has_unread）、pinned 时显示"置顶"标记；active 时行背景高亮；行尾"⋯"触发 onMore。
边界：只新增这两个文件；不改其他文件；字号 calc(Npx * var(--font-scale))。
验收：cd /home/sjz/Codes/multica-taro && npm run typecheck。
```

#### 批次 C（2 个并行）

```text
【T13 / multica-taro / 可并行】
仓库：/home/sjz/Codes/multica-taro。
任务：新增聊天 Tab 页 src/pages/chat/index.tsx、index.config.ts、index.scss。
页面配置：navigationStyle:'custom'、navigationBarTitleText:'聊天'、disableScroll:true。
依赖既有：@/hooks/use-chat（会话/消息/pending/发送/markRead）、@/stores/chat-store、@/stores/chat-run-store、@/components/chat/{chat-message-bubble,chat-composer,chat-agent-picker,chat-run-status,chat-run-transcript,chat-quick-actions}、@/components/ui.tsx（Avatar/Spinner/EmptyState/InlineError）、@/components/tab-badge。
行为：
1) 会话来源 useRouter().params.session → chat-store.activeSessionId → 最近的会话；都没有显示空态并提供"选择智能体开始对话"；
2) 顶部自绘 Header：标题（点击跳 /pages/chat-sessions/index）+ "新对话"；
3) Banner：无可用 agent / 当前 agent runtime_bound===false 或 runtime_availability==='offline' 时提示暂不可回复；
4) 消息 ScrollView：上拉触顶加载更早一页（scrollTop<40 且 hasNextPage），新消息时若接近底部自动贴底，否则显示"回到底部"，列表底部渲染 ChatRunStatus + ChatRunTranscript；
5) 发送：无会话先 createChatSession({agent_id})，未选 agent 先打开 ChatAgentPicker；成功后清空草稿，失败保留草稿并 showToast；
6) 图片：Taro.chooseImage → src/api/endpoints/issues.ts 的 uploadFile → 附件列表，发送时传 attachment_ids；
7) 运行中发送按钮变停止，调用 cancelChatTask 后清 pending 并失效消息；
8) 进入会话且 has_unread 时 markChatSessionRead；
9) 页面底部挂 <TabBadge />。
约束：字号 calc(Npx * var(--font-scale))；复用 src/components/markdown.tsx；不引入任何依赖；不改共享文件（app.config.ts 由 T16 负责）。
边界：只新增这三个文件；若依赖的 hook/组件尚未就绪，先按上述接口 import，不要自己复制实现。
验收：cd /home/sjz/Codes/multica-taro && npm run typecheck && npm run build:h5。
```

```text
【T14 / multica-taro / 可并行】
仓库：/home/sjz/Codes/multica-taro。
任务：新增二级页 src/pages/chat-sessions/index.tsx、index.config.ts、index.scss。
页面配置：navigationStyle:'custom'、navigationBarTitleText:'聊天'、disableScroll:true。
依赖：@/hooks/use-chat、@/stores/chat-store、@/components/chat/{chat-session-row,chat-agent-picker}、@/components/ui.tsx（SubPageHeader/BottomSheet/EmptyState/Input 类组件）。
行为：SubPageHeader 标题"聊天"+右侧"新对话"；列表分组"置顶/全部"，底部"已归档"折叠区；点击行写 chat-store.activeSessionId 后 navigateBack；行尾"⋯"打开 BottomSheet：重命名（Input+确认）、置顶/取消、归档/取消归档、删除（Taro.showModal 二次确认）；新建走 ChatAgentPicker → createChatSession → 设 active/selected → 返回；空态用 EmptyState。
约束：字号 calc(Npx * var(--font-scale))；不引入依赖；不改共享文件。
边界：只新增这三个文件。
验收：cd /home/sjz/Codes/multica-taro && npm run typecheck && npm run build:h5。
```

#### 批次 D（2 个并行，互不重叠）

```text
【T15 / multica-taro / 可并行（共享文件，独占）】
仓库：/home/sjz/Codes/multica-taro。
任务：新增 src/realtime/chat-events.ts，并改 src/realtime/realtime-bridge.tsx（本工单独占这两个文件）。
chat-events：导出 applyChatEvent(queryClient, slug, message): boolean，复用 @/hooks/use-chat 的 chatKeys 与 appendMessage/upsertMessage/patchMessage/setPendingTask/clearPendingTask：
- chat:message → 有对应消息缓存时 upsertMessage（按 id 去重），并失效会话列表；
- chat:done → message_id && content 时追加 assistant 消息（带 elapsed_ms/message_kind/quick_actions），否则失效消息；清 pending；失效会话列表；
- chat:quick_actions → patchMessage(message_id,{quick_actions})；
- chat:session_read → 失效会话列表并本地置 has_unread=false；
- chat:session_created/updated/deleted/wakeup_changed、chat:cancel_finalized → 失效会话列表，deleted 额外移除缓存且等于 activeSessionId 时清空 store；
- task:message → 用 task_id 判定是否持有轨迹（run store 已有帧，或该 session 的 pending-task 缓存指向它）：命中则 pushRunMessage 并返回 true；发送响应未回（pending 仍是 temp-* 占位）时首帧先 bufferRunMessage，等真实 taskId 写入时 claimBufferedRun 合并；无 issue_id 的聊天帧一律返回 true；
- 其他 task:* → 失效该 slug 下的 pending-task 查询；带 chat_session_id 的聊天生命周期事件返回 true 消费掉，只有 issue 运行事件返回 false 交给 bridge 失效 issues。
realtime-bridge：在 handleMessage 顶部无条件调用 applyChatEvent（返回 true 即 return；内部只接管 chat:* 与 task:*），并删除 process.env.NODE_ENV !== 'production' 早退（dev 代理已就绪）；用 onStatus 检测 disconnected→connected 后 invalidate ['chat']。
约束：不改 src/hooks/use-chat.ts；不改 app.config.ts、tab-badge 相关文件；字号规则不涉及。
边界：只改这两个文件。
验收：cd /home/sjz/Codes/multica-taro && npm run typecheck && npm run build:h5；npm run dev:h5 下 Network 可见 /ws 101。
```

```text
【T16 / multica-taro / 可并行（共享文件，独占）】
仓库：/home/sjz/Codes/multica-taro。
任务：新增第 4 个 Tab"聊天"并接未读角标；本工单独占 src/app.config.ts、src/hooks/use-tab-badge.ts、src/components/tab-badge.h5.tsx、src/components/tab-badge.scss 与 src/assets/tab/chat*.png。
要求：
1) app.config.ts：pages 追加 pages/chat/index 与 pages/chat-sessions/index；tabBar.list 顺序改为 收件箱(0)/聊天(1)/任务(2)/我的(3)；
2) 生成 81x81 的 chat.png（#98a2b3）与 chat-active.png（#4c84ff），风格与现有 assets/tab/*.png 一致（可用 Python PIL 写临时脚本到 /tmp 生成，不要提交脚本）；
3) use-tab-badge.ts：同时同步 index 0（useUnreadCount）与 index 1（useChatUnreadCount），非 H5 用 setTabBarBadge/removeTabBarBadge；
4) tab-badge.h5.tsx：渲染收件箱与聊天两个角标，聊天用 useChatUnreadCount；
5) tab-badge.scss：4 等分定位，收件箱 left: calc(12.5% + 7px)，聊天 left: calc(37.5% + 7px)，保留 z-index:9999 与安全区偏移。
约束：不改 realtime-bridge.tsx、不改聊天页面与组件；字号 calc(Npx * var(--font-scale))。
边界：只改上述 6 个文件（4 改 + 2 新增）。
验收：cd /home/sjz/Codes/multica-taro && npm run typecheck && npm run build:h5；H5 上两个角标位置正确、不被 TabBar 遮挡。
```

### 4.3 必须串行的提示词

#### 批次 A1（第 1 个执行）

```text
【T01 / multica-taro / 串行第一步】
仓库：/home/sjz/Codes/multica-taro（TypeScript strict）。
任务：只改 src/api/types.ts，补齐聊天与 agent 权限所需类型。
内容：
1) 参照 /home/sjz/Codes/multica/packages/core/types/chat.ts 裁剪后追加：ChatMessageKind、ChatQuickAction、ChatLastMessage、ChatSession、ChatMessage、ChatMessagesCursor、ChatMessagesPage、ChatPendingTask、SendChatMessageResponse；ChatMessage.attachments 复用已有 Attachment 类型。
2) 追加 TaskMessagePayload（task_id、chat_session_id?、seq、type:'text'|'thinking'|'tool_use'|'tool_result'|'error'、tool?、content?、input?、output?）。
3) 扩展已有 Agent 接口，新增可选字段：owner_id、permission_mode、invocation_targets、status、runtime_availability、system_key。
约束：不新增依赖；不改其他文件；保持既有字段不变，新字段全部可选，避免破坏现有调用。
验收：cd /home/sjz/Codes/multica-taro && npm run typecheck。
```

#### 批次 A3（A2 全部完成后执行）

```text
【T06 / multica-taro / 串行，依赖 T01+T02】
仓库：/home/sjz/Codes/multica-taro。
任务：新增 src/hooks/use-chat.ts（不要修改 src/hooks/use-api.ts）。
内容：
1) 本地导出 chatKeys：sessions(slug)、session(slug,id)、messages(slug,id)、pendingTask(slug,id)、unreadCount(slug)，都由 ['chat', slug, ...] 组成；slug 取 useWorkspaceStore。
2) useChatSessions：staleTime 15s，排序 pinned 优先、其次 last_message.created_at 倒序；
   useChatMessages(sessionId)：useInfiniteQuery + listChatMessagesPage，initialPageParam null，getNextPageParam 用 next_cursor，staleTime Infinity；
   useChatPendingTask(sessionId)：有 task_id 时 refetchInterval 5000；
   useChatUnreadCount：未归档且 has_unread 的会话数。
3) 变更：useCreateChatSession、useSendChatMessage（onMutate 乐观插入临时消息+乐观 pending；onError 回滚；onSuccess 用 message_id/created_at/task_id 替换）、useCancelChatTask、useUpdateChatSession、usePinChatSession、useArchiveChatSession、useDeleteChatSession、useMarkChatSessionRead（成功后本地置 has_unread=false）。
4) 导出缓存助手：appendMessage、upsertMessage、patchMessage、setPendingTask、clearPendingTask，签名 (queryClient, slug, sessionId, ...)，内部处理 InfiniteData 多页、按 id 去重、created_at 升序。
约束：不改 src/hooks/use-api.ts；不改其他共享文件；不引入依赖。
验收：cd /home/sjz/Codes/multica-taro && npm run typecheck。
```

#### 批次 B2（B1 的 T07、T08 完成后执行）

```text
【T12 / multica-taro / 串行，依赖 T07+T08】
仓库：/home/sjz/Codes/multica-taro。
任务：新增 src/components/chat/chat-message-bubble.tsx/.scss 与 chat-attachment-grid.tsx/.scss。
接口：ChatMessageBubble({ message, quickActionsDisabled, onPickQuickAction })。
渲染：
- role==='user'：右对齐实色气泡，纯文本；
- role==='assistant'：左对齐白底气泡，正文用 @/components/markdown；
- failure_reason 非空：红色描边气泡 + failureReasonLabel + "失败耗时 Ns"（T03）；
- elapsed_ms 且成功："回复耗时 Ns"；
- attachments 非空：图片用 markdown_url||url 渲染并 Taro.previewImage，非图片显示文件名卡片；
- quick_actions：气泡下方渲染 chat-quick-actions；
- message_kind 为 'wakeup' 或 'onboarding_kickoff' 返回 null。
约束：字号 calc(Npx * var(--font-scale))；复用 markdown 与 ui 组件；不新增 Markdown 实现或依赖。
边界：只新增这四个文件；不改 T07/T08 的组件。
验收：cd /home/sjz/Codes/multica-taro && npm run typecheck。
```

#### 批次 E（最后执行）

```text
【T17 / multica-taro / 串行收尾】
仓库：/home/sjz/Codes/multica-taro。
任务：聊天功能联调与验收，允许在聊天相关文件内做最小修正。
必跑：npm run typecheck && npm run build:h5。
逐项自查并修复：
1) 免登录 mock：npm run dev:h5 打开聊天 Tab，能看到 3 个会话、未读点、置顶；发送后 3 秒出现回复；失败消息显示失败文案与耗时；
2) 真实后端：TARO_APP_LIVE_API=1 npm run dev:h5，登录后验证会话列表、历史分页、发送、停止、图片上传、quick_actions 点击发送、置顶/改名/归档/删除、已读清角标；
3) 实时：另开一个浏览器窗口发送消息，本窗口 1s 内出现；断网 10s 后恢复，消息不丢；
4) Agent 权限：选择一个他人私有 agent 不应出现在选择器；若强行请求应看到 403 提示而不是白屏；
5) 未绑定 runtime 的 agent：发送前有提示，发送失败有可读文案；
6) Tab 角标：收件箱与聊天角标均正确，切换 Tab 不遮挡、不残留；
7) 字号：在设置里调大/调小字号，聊天列表、气泡、输入框、角标相对比例一致，正文不溢出；
8) 键盘：窄屏（375x667）下输入框不被键盘遮挡，消息列表能贴底。
边界：只改聊天相关文件（src/api/endpoints/chat.ts、src/hooks/use-chat.ts、src/utils/chat-format.ts、src/utils/agent-permissions.ts、src/stores/chat-*.ts、src/components/chat/*、src/pages/chat*、src/realtime/chat-events.ts、tab-badge 相关）。不改任务/收件箱等无关模块。
验收：npm run typecheck 与 npm run build:h5 全绿，并输出一份逐项结论（通过/不通过+原因）。
```

### 4.4 并行安全性说明

| 共享文件 | 独占工单 | 原因 |
| --- | --- | --- |
| `src/api/types.ts` | T01 | 所有类型定义的唯一入口 |
| `src/api/mock.ts`、`config/index.ts`、`global.d.ts` | T05 | dev 数据与构建常量 |
| `src/hooks/use-api.ts` | 无人修改 | 聊天 query key 放在 `use-chat.ts`，避免冲突 |
| `src/realtime/realtime-bridge.tsx` | T15 | 实时事件分发 |
| `src/app.config.ts` | T16 | 路由与 tabBar |
| `src/hooks/use-tab-badge.ts`、`src/components/tab-badge.*` | T16 | 角标定位与挂载 |
| `src/app.tsx` | 无人修改 | `useTabBadge()` 与 `useRealtime()` 签名不变 |

同一批次内所有工单的新增文件互不重叠；B1 的 T07/T08 被 T12 import，因此 T12 单独排在 B2。

### 4.5 整体验收清单

- [ ] `npm run typecheck` 通过
- [ ] `npm run build:h5` 通过
- [ ] 聊天 Tab 可进入，4 个 Tab 顺序为 收件箱 / 聊天 / 任务 / 我的
- [ ] 会话列表：置顶分组、未读点、最后消息预览、已归档折叠区
- [ ] 消息：Markdown、失败气泡（失败原因 + 耗时）、成功耗时、图片附件预览
- [ ] 发送：乐观插入、失败保留草稿、运行中可停止
- [ ] 运行轨迹：运行中可展开步骤，完成后折叠
- [ ] quick_actions：展示并可点击发送
- [ ] 实时：`chat:message` / `chat:done` / `chat:session_*` 生效，重连后不丢消息
- [ ] 未读角标：收件箱与聊天均正确，H5 不被裁切
- [ ] 权限：不可调用 agent 不出现在选择器；403/409 有可读提示
- [ ] APK：`npm run build:h5`（带 `TARO_APP_API_BASE`）→ `npx cap sync android` → Gradle 构建后，聊天与实时在真机可用
