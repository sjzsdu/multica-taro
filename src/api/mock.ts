/**
 * Development-only mock backend.
 *
 * `USE_MOCK` is true only when the build is a development build and
 * `TARO_APP_LIVE_API` has not been set. Run `TARO_APP_LIVE_API=1 npm run
 * dev:h5` to bypass these fixtures and hit the real proxied API while
 * developing; production builds never import this path at runtime because the
 * flag is false there.
 */
import type {
  Agent,
  AppConfig,
  Attachment,
  ChatMessage,
  ChatMessagesPage,
  ChatPendingTask,
  ChatSession,
  Comment,
  InboxItem,
  Issue,
  Member,
  Project,
  SendChatMessageResponse,
  Squad,
  TimelineEntry,
  User,
  Workspace,
} from './types'

// `NODE_ENV` and `__LIVE_API__` are replaced statically by Taro's build, so
// this stays safe in the browser. Only dev builds without an explicit live-API
// opt-in enable mocks.
export const USE_MOCK = !__LIVE_API__ && process.env.NODE_ENV === 'development'

const NOW = Date.now()
const at = (minutesAgo: number): string => new Date(NOW - minutesAgo * 60_000).toISOString()
const future = (days: number): string => new Date(NOW + days * 86_400_000).toISOString()

// Self-contained PNG so image rendering works offline and in every renderer.
const PNG =
  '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'
export const MOCK_IMAGE = `data:image/png;base64,${PNG}`

export const MOCK_USER: User = {
  id: 'user_me',
  name: '林可',
  email: '122828837@qq.com',
  avatar_url: null,
  timezone: 'Asia/Shanghai',
  language: 'zh-CN',
  profile_description: '移动端体验负责人',
  created_at: at(20_000),
  updated_at: at(120),
}

const WORKSPACE: Workspace = {
  id: 'ws_demo',
  name: '星尘工作室',
  slug: 'demo',
  description: '本地 mock 演示工作区',
  issue_prefix: 'ST',
  avatar_url: null,
  created_at: at(20_000),
  updated_at: at(60),
}

const MEMBERS: Member[] = [
  {
    id: 'member_me',
    workspace_id: WORKSPACE.id,
    user_id: MOCK_USER.id,
    role: 'owner',
    created_at: at(20_000),
    name: MOCK_USER.name,
    email: MOCK_USER.email,
    avatar_url: null,
  },
  {
    id: 'member_zhou',
    workspace_id: WORKSPACE.id,
    user_id: 'user_zhou',
    role: 'member',
    created_at: at(18_000),
    name: '周一鸣',
    email: 'zhou@example.com',
    avatar_url: null,
  },
  {
    id: 'member_yu',
    workspace_id: WORKSPACE.id,
    user_id: 'user_yu',
    role: 'member',
    created_at: at(17_000),
    name: '余安',
    email: 'yu@example.com',
    avatar_url: null,
  },
]

const AGENTS: Agent[] = [
  {
    id: 'agent_astro',
    workspace_id: WORKSPACE.id,
    runtime_id: 'runtime_local',
    runtime_bound: true,
    name: '小星',
    description: '前端体验智能体',
    avatar_url: null,
    visibility: 'workspace',
    created_at: at(15_000),
    updated_at: at(200),
  },
  {
    id: 'agent_boat',
    workspace_id: WORKSPACE.id,
    runtime_id: 'runtime_local',
    runtime_bound: true,
    name: '小舟',
    description: '后端与数据智能体',
    avatar_url: null,
    visibility: 'workspace',
    created_at: at(15_000),
    updated_at: at(300),
  },
]

const SQUADS: Squad[] = [
  {
    id: 'squad_mobile',
    workspace_id: WORKSPACE.id,
    name: '移动端小组',
    description: '负责 Taro 端体验',
    avatar_url: null,
    leader_id: MOCK_USER.id,
    member_count: 3,
    created_at: at(14_000),
    updated_at: at(100),
  },
]

const PROJECTS: Project[] = [
  {
    id: 'proj_mobile',
    workspace_id: WORKSPACE.id,
    title: '移动端重构',
    description: '拆分、美化、提速',
    icon: '📱',
    status: 'in_progress',
    priority: 'high',
    lead_type: 'agent',
    lead_id: 'agent_astro',
    start_date: at(9_000),
    due_date: future(20),
    created_at: at(12_000),
    updated_at: at(90),
    issue_count: 5,
    done_count: 2,
    resource_count: 3,
  },
  {
    id: 'proj_growth',
    workspace_id: WORKSPACE.id,
    title: '增长实验',
    description: null,
    icon: '📈',
    status: 'planned',
    priority: 'medium',
    lead_type: null,
    lead_id: null,
    start_date: null,
    due_date: null,
    created_at: at(11_000),
    updated_at: at(400),
    issue_count: 3,
    done_count: 0,
    resource_count: 0,
  },
]

let issueSeq = 0

function makeIssue(partial: Partial<Issue> & { title: string }): Issue {
  issueSeq += 1
  const n = issueSeq
  return {
    id: `issue_${n}`,
    workspace_id: WORKSPACE.id,
    number: n,
    identifier: `ST-${n}`,
    description: null,
    status: 'todo',
    status_category: 'unstarted',
    priority: 'medium',
    assignee_type: null,
    assignee_id: null,
    creator_type: 'member',
    creator_id: MOCK_USER.id,
    parent_issue_id: null,
    project_id: null,
    position: n,
    stage: null,
    start_date: null,
    due_date: null,
    metadata: {},
    labels: [],
    created_at: at(5_000 - n * 120),
    updated_at: at(40 + n),
    last_activity_at: at(40 + n),
    revision: 1,
    ...partial,
  }
}

const ISSUES: Issue[] = [
  makeIssue({
    title: '登录后首页偶发白屏，需要兜底骨架屏',
    description:
      '## 背景\n\n登录后**首页**偶发白屏，*慢网*下更明显。监控见 [性能面板](https://example.com/perf)。\n\n' +
      '### 复现步骤\n\n1. 冷启动进入首页\n2. 网络较慢时首屏空白约 1.5s\n   - 4G 下必现\n   - WiFi 下偶发\n\n' +
      '### 验收标准\n\n- [x] 首屏展示骨架屏\n- [ ] 1.5s 内完成首屏渲染\n- [ ] 补充埋点，~~旧版 loading 兜底~~ 已废弃\n\n' +
      '| 环境 | 复现率 | 备注 |\n| --- | :---: | ---: |\n| iOS | 80% | 弱网明显 |\n| Android | 45% | 偶发 |\n\n' +
      '> 注意：仅影响首次冷启动，\n> 热启动不受影响。\n\n' +
      '```ts\nconst skeleton = useSkeleton({ delay: 150 })\n```\n\n' +
      '![首屏截图](' +
      MOCK_IMAGE +
      ')',
    status: 'in_progress',
    status_category: 'started',
    priority: 'high',
    assignee_type: 'agent',
    assignee_id: 'agent_astro',
    project_id: 'proj_mobile',
    due_date: future(4),
  }),
  makeIssue({
    title: '评论区分段展示与「开启新一轮」入口',
    description: '按智能体轮次把评论分段，段内可接续评论。',
    status: 'in_review',
    status_category: 'started',
    priority: 'urgent',
    assignee_type: 'agent',
    assignee_id: 'agent_astro',
    project_id: 'proj_mobile',
  }),
  makeIssue({
    title: '任务列表卡片在窄屏溢出',
    description: 'iPhone SE 宽度下标签换行错位。',
    status: 'todo',
    status_category: 'unstarted',
    priority: 'medium',
    assignee_type: 'member',
    assignee_id: 'member_zhou',
    project_id: 'proj_mobile',
  }),
  makeIssue({
    title: '收件箱批量已读后角标未刷新',
    description: null,
    status: 'blocked',
    status_category: 'started',
    priority: 'high',
    assignee_type: 'agent',
    assignee_id: 'agent_boat',
    project_id: 'proj_growth',
  }),
  makeIssue({
    title: '深色模式下输入框对比度偏低',
    description: '评论区输入框占位文字难以辨认。',
    status: 'done',
    status_category: 'done',
    priority: 'low',
    assignee_type: 'member',
    assignee_id: 'member_yu',
    project_id: 'proj_mobile',
  }),
  makeIssue({
    title: '接入新的通知聚合服务',
    description: '评估并接入聚合服务，降低推送噪音。',
    status: 'backlog',
    status_category: 'unstarted',
    priority: 'none',
    assignee_type: null,
    assignee_id: null,
    project_id: 'proj_growth',
  }),
  makeIssue({
    title: '图片附件在评论中不显示',
    description: '粘贴的截图在评论区只显示占位。',
    status: 'todo',
    status_category: 'unstarted',
    priority: 'urgent',
    assignee_type: 'agent',
    assignee_id: 'agent_astro',
    project_id: 'proj_mobile',
  }),
  makeIssue({
    title: '整理下季度技术债清单',
    description: null,
    status: 'cancelled',
    status_category: 'closed',
    priority: 'low',
    assignee_type: 'member',
    assignee_id: 'member_zhou',
    project_id: null,
  }),
]

// Rich timeline for the first issue: a human thread with two agent rounds.
const TIMELINE_1: TimelineEntry[] = [
  {
    type: 'comment',
    id: 'c_1',
    actor_type: 'member',
    actor_id: MOCK_USER.id,
    actor_name: MOCK_USER.name,
    created_at: at(150),
    content:
      '首页冷启动白屏比较稳定复现，麻烦先加一个骨架屏兜底。\n\n' +
      '**复现要点**：\n- 仅 4G 弱网下出现\n- iOS 与 Android 都能复现\n- 关键逻辑在 `app.tsx` 的 `restoreSession()`\n\n' +
      '- [x] 已抓取首屏截图\n- [ ] 已确认埋点\n\n' +
      '![首屏截图](' +
      MOCK_IMAGE +
      ')',
  },
  {
    type: 'comment',
    id: 'c_2',
    actor_type: 'agent',
    actor_id: 'agent_astro',
    actor_name: '小星',
    parent_id: 'c_1',
    source_task_id: 'task_a',
    created_at: at(145),
    content:
      '第一轮：已定位到问题。首页在会话恢复完成前就渲染了空态，导致短暂白屏。方案是增加本地骨架屏 + 会话恢复超时兜底。',
  },
  {
    type: 'comment',
    id: 'c_3',
    actor_type: 'agent',
    actor_id: 'agent_astro',
    actor_name: '小星',
    parent_id: 'c_1',
    source_task_id: 'task_a',
    created_at: at(140),
    content: '补充：骨架屏已提测，附上效果截图。',
    attachments: [
      {
        id: 'att_1',
        filename: 'skeleton.png',
        content_type: 'image/png',
        size_bytes: 84_200,
        url: MOCK_IMAGE,
        download_url: MOCK_IMAGE,
        markdown_url: MOCK_IMAGE,
      },
    ],
  },
  {
    type: 'activity',
    id: 'a_1',
    actor_type: 'agent',
    actor_id: 'agent_astro',
    actor_name: '小星',
    created_at: at(120),
    action: 'status_changed',
    details: { from: 'todo', to: 'in_progress' },
  },
  {
    type: 'activity',
    id: 'a_2',
    actor_type: 'agent',
    actor_id: 'agent_astro',
    actor_name: '小星',
    created_at: at(110),
    action: 'task_completed',
  },
  {
    type: 'comment',
    id: 'c_4',
    actor_type: 'agent',
    actor_id: 'agent_astro',
    actor_name: '小星',
    parent_id: 'c_1',
    source_task_id: 'task_b',
    created_at: at(40),
    content: '第二轮：根据反馈收紧了骨架屏的展示时长，并补了弱网下的兜底文案。',
  },
  {
    type: 'activity',
    id: 'a_3',
    actor_type: 'agent',
    actor_id: 'agent_astro',
    actor_name: '小星',
    created_at: at(35),
    action: 'task_completed',
  },
]

const TIMELINE_2: TimelineEntry[] = [
  {
    type: 'comment',
    id: 'c_21',
    actor_type: 'member',
    actor_id: 'member_zhou',
    actor_name: '周一鸣',
    created_at: at(200),
    content: '分段设计我同意，但要注意段内多条评论的视觉分隔不要用太多边框。',
  },
  {
    type: 'comment',
    id: 'c_22',
    actor_type: 'agent',
    actor_id: 'agent_astro',
    actor_name: '小星',
    parent_id: 'c_21',
    source_task_id: 'task_seg',
    created_at: at(180),
    content: '收到，已改为用背景色区分层级，去掉嵌套描边。',
  },
  {
    type: 'activity',
    id: 'a_21',
    actor_type: 'member',
    actor_id: 'member_zhou',
    actor_name: '周一鸣',
    created_at: at(170),
    action: 'priority_changed',
    details: { from: 'high', to: 'urgent' },
  },
]

const TIMELINES: Record<string, TimelineEntry[]> = {
  issue_1: TIMELINE_1,
  issue_2: TIMELINE_2,
}

function timelineFor(issueId: string): TimelineEntry[] {
  if (!TIMELINES[issueId]) {
    const issue = ISSUES.find((item) => item.id === issueId)
    TIMELINES[issueId] = issue
      ? [
          {
            type: 'activity',
            id: `a_${issueId}`,
            actor_type: 'member',
            actor_id: MOCK_USER.id,
            actor_name: MOCK_USER.name,
            created_at: issue.created_at,
            action: 'created',
          },
        ]
      : []
  }
  return TIMELINES[issueId]
}

const INBOX: InboxItem[] = [
  {
    id: 'inbox_1',
    workspace_id: WORKSPACE.id,
    recipient_type: 'member',
    recipient_id: MOCK_USER.id,
    actor_type: 'agent',
    actor_id: 'agent_astro',
    type: 'task_completed',
    severity: 'info',
    issue_id: 'issue_1',
    title: '小星 完成了「登录后首页偶发白屏」',
    body: '第二轮修复已提交，等待你确认。',
    issue_status: 'in_progress',
    issue_priority: 'high',
    read: false,
    archived: false,
    created_at: at(35),
    details: null,
  },
  {
    id: 'inbox_2',
    workspace_id: WORKSPACE.id,
    recipient_type: 'member',
    recipient_id: MOCK_USER.id,
    actor_type: 'member',
    actor_id: 'member_zhou',
    type: 'mentioned',
    severity: 'attention',
    issue_id: 'issue_2',
    title: '周一鸣 在「评论区分段展示」中提到了你',
    body: '@林可 帮忙看下分段样式？',
    issue_status: 'in_review',
    issue_priority: 'urgent',
    read: false,
    archived: false,
    created_at: at(180),
    details: null,
  },
  {
    id: 'inbox_3',
    workspace_id: WORKSPACE.id,
    recipient_type: 'member',
    recipient_id: MOCK_USER.id,
    actor_type: 'agent',
    actor_id: 'agent_boat',
    type: 'agent_blocked',
    severity: 'action_required',
    issue_id: 'issue_4',
    title: '小舟 在「收件箱批量已读」受阻',
    body: '缺少接口权限，需要你补充授权。',
    issue_status: 'blocked',
    issue_priority: 'high',
    read: false,
    archived: false,
    created_at: at(240),
    details: null,
  },
  {
    id: 'inbox_4',
    workspace_id: WORKSPACE.id,
    recipient_type: 'member',
    recipient_id: MOCK_USER.id,
    actor_type: 'member',
    actor_id: 'member_yu',
    type: 'new_comment',
    severity: 'info',
    issue_id: 'issue_3',
    title: '余安 评论了「任务列表卡片在窄屏溢出」',
    body: '我这边也复现了。',
    issue_status: 'todo',
    issue_priority: 'medium',
    read: true,
    archived: false,
    created_at: at(600),
    details: null,
  },
  {
    id: 'inbox_5',
    workspace_id: WORKSPACE.id,
    recipient_type: 'member',
    recipient_id: MOCK_USER.id,
    actor_type: 'system',
    actor_id: null,
    type: 'children_done',
    severity: 'info',
    issue_id: 'issue_5',
    title: '「深色模式下输入框对比度」的子任务已全部结束',
    body: null,
    issue_status: 'done',
    issue_priority: 'low',
    read: true,
    archived: true,
    created_at: at(1_200),
    details: null,
  },
]

const CONFIG: AppConfig = {
  allow_signup: true,
  server_version: 'mock-dev',
  feature_flags: {},
}

// ---------------------------------------------------------------------------
// Chat
//
// These fixtures let the messaging UI run with neither a backend nor an agent
// runtime: three sessions cover the pinned / unread / archived states, each
// with a failure turn and quick actions. Sending a message resolves locally and
// appends a canned assistant reply after three seconds unless the pending task
// is cancelled first.
// ---------------------------------------------------------------------------

let chatMessageSeq = 0

/**
 * Attachments uploaded by this dev client, keyed by id. The real server stores
 * the attachment rows and joins them when a message is read back, so the mock
 * keeps its own registry to rebuild `attachments` from `attachment_ids`.
 */
const MOCK_ATTACHMENTS: Record<string, Attachment> = {}

/** Remember an uploaded attachment so a later message refetch can resolve it. */
export function rememberMockAttachment(attachment: Attachment): void {
  if (!attachment?.id) return
  MOCK_ATTACHMENTS[attachment.id] = attachment
}

function makeChatMessage(
  sessionId: string,
  role: ChatMessage['role'],
  content: string,
  minutesAgo: number,
  extra: Partial<ChatMessage> = {},
): ChatMessage {
  chatMessageSeq += 1
  return {
    id: `cmsg_${chatMessageSeq}`,
    chat_session_id: sessionId,
    role,
    content,
    task_id: role === 'assistant' ? `task_chat_${chatMessageSeq}` : null,
    created_at: at(minutesAgo),
    message_kind: 'message',
    ...extra,
  }
}

const CHAT_MESSAGES: Record<string, ChatMessage[]> = {
  chat_session_1: [
    makeChatMessage('chat_session_1', 'user', '首页冷启动白屏还没解决，麻烦帮我看下 `restoreSession()` 的时序。', 340),
    makeChatMessage(
      'chat_session_1',
      'assistant',
      '我梳理了一下启动链路：\n\n```ts\nasync function boot() {\n  renderEmptyState()\n  await restoreSession()\n}\n```\n\n' +
        '空态先于会话恢复渲染，是白屏的直接原因。',
      332,
    ),
    makeChatMessage(
      'chat_session_1',
      'user',
      '这是线上弱网下的截图，首屏大概空白 1.5 秒。\n\n![首屏截图](' + MOCK_IMAGE + ')',
      320,
    ),
    makeChatMessage(
      'chat_session_1',
      'assistant',
      '收到，截图里确实没有骨架屏。建议在路由层加一个 150ms 延迟的骨架屏兜底。',
      310,
    ),
    makeChatMessage('chat_session_1', 'assistant', '本轮回复中断：agent runtime 60s 内没有返回结果。', 300, {
      failure_reason: 'timeout',
      elapsed_ms: 60_000,
    }),
    makeChatMessage('chat_session_1', 'user', '失败那次重试一下，顺便带上埋点数据。', 250),
    makeChatMessage('chat_session_1', 'assistant', '可以，给你两个下一步：', 240, {
      quick_actions: [
        { label: '生成骨架屏方案', prompt: '给出骨架屏兜底的实现方案', primary: true },
        { label: '补埋点', prompt: '列出首屏渲染相关的埋点字段' },
      ],
    }),
    makeChatMessage('chat_session_1', 'user', '方案可以，弱网兜底文案也一起补上。', 200),
    makeChatMessage(
      'chat_session_1',
      'assistant',
      '已补充文案，并附上效果对比：\n\n![骨架屏效果](' + MOCK_IMAGE + ')',
      190,
    ),
    makeChatMessage('chat_session_1', 'assistant', '第二轮修改已提交，等你在真机上确认。', 15),
  ],
  chat_session_2: [
    makeChatMessage('chat_session_2', 'user', '增长实验的埋点面板能用了，但漏斗数据看起来对不上。', 620),
    makeChatMessage(
      'chat_session_2',
      'assistant',
      '我先核对事件口径：曝光、进入、提交三个阶段是否都带了 `experiment_id`。',
      610,
    ),
    makeChatMessage('chat_session_2', 'user', '带了，不过老版本客户端没有上报 `variant` 字段。', 590),
    makeChatMessage('chat_session_2', 'assistant', '那需要在查询侧做兼容：缺失 `variant` 时归入 `control`。', 580),
    makeChatMessage('chat_session_2', 'user', '这样会影响灰度结论吗？', 520),
    makeChatMessage('chat_session_2', 'assistant', '本轮回复中断：agent runtime 超时，未能完成数据校验。', 510, {
      failure_reason: 'timeout',
      elapsed_ms: 90_000,
    }),
    makeChatMessage('chat_session_2', 'user', '重试一次，重点看 12 月 1 日之后的数据。', 440),
    makeChatMessage(
      'chat_session_2',
      'assistant',
      '已经重跑：12 月 1 日之后两组的转化率差异在 0.4% 以内，可以认为无显著影响。',
      430,
    ),
    makeChatMessage('chat_session_2', 'user', '把结论整理成一段可以贴到周报里的文字。', 350),
    makeChatMessage('chat_session_2', 'assistant', '给你两个可选下一步：', 340, {
      quick_actions: [
        { label: '查看数据明细', prompt: '展开最近七天的实验数据明细', primary: true },
        { label: '生成周报段落', prompt: '把结论整理成周报段落' },
      ],
    }),
    makeChatMessage('chat_session_2', 'user', '顺便加一条对比图。', 90),
    makeChatMessage('chat_session_2', 'assistant', '对比图已生成：\n\n![实验对比](' + MOCK_IMAGE + ')', 30),
  ],
  chat_session_3: [
    makeChatMessage('chat_session_3', 'user', '下季度技术债清单帮我先列个草稿。', 1_600),
    makeChatMessage('chat_session_3', 'assistant', '草稿按「体验、稳定性、工程效率」三块整理。', 1_590),
    makeChatMessage('chat_session_3', 'user', '稳定性优先级放最高。', 1_500),
    makeChatMessage('chat_session_3', 'assistant', '已调整优先级，接下来可以：', 1_490, {
      quick_actions: [
        { label: '展开稳定性清单', prompt: '展开稳定性相关的技术债条目', primary: true },
        { label: '只看移动端', prompt: '筛出移动端相关的技术债' },
      ],
    }),
    makeChatMessage('chat_session_3', 'user', '移动端相关单独标出来。', 1_400),
    makeChatMessage('chat_session_3', 'assistant', '已用 `[移动端]` 前缀标记了 6 项。', 1_390),
    makeChatMessage('chat_session_3', 'user', '再补一下每项的预估成本。', 1_250),
    makeChatMessage('chat_session_3', 'assistant', '粗估已完成，最重的一项是首页冷启动优化，约 5 人日。', 1_240),
    makeChatMessage('chat_session_3', 'assistant', '本轮回复中断：agent runtime 未返回结果，请稍后重试。', 1_180, {
      failure_reason: 'timeout',
      elapsed_ms: 60_000,
    }),
  ],
}

const CHAT_SESSIONS: ChatSession[] = [
  {
    id: 'chat_session_1',
    workspace_id: WORKSPACE.id,
    agent_id: 'agent_astro',
    creator_id: MOCK_USER.id,
    project_id: 'proj_mobile',
    title: '首页白屏排查',
    status: 'active',
    has_unread: true,
    unread_count: 1,
    pinned: true,
    created_at: at(400),
    updated_at: at(15),
  },
  {
    id: 'chat_session_2',
    workspace_id: WORKSPACE.id,
    agent_id: 'agent_boat',
    creator_id: MOCK_USER.id,
    project_id: 'proj_growth',
    title: '增长实验漏斗对账',
    status: 'active',
    has_unread: false,
    unread_count: 0,
    pinned: false,
    created_at: at(700),
    updated_at: at(30),
  },
  {
    id: 'chat_session_3',
    workspace_id: WORKSPACE.id,
    agent_id: 'agent_astro',
    creator_id: MOCK_USER.id,
    project_id: null,
    title: '下季度技术债清单',
    status: 'archived',
    has_unread: false,
    unread_count: 0,
    pinned: false,
    created_at: at(1_700),
    updated_at: at(1_180),
  },
]

function chatLastMessage(sessionId: string): ChatSession['last_message'] {
  const list = CHAT_MESSAGES[sessionId]
  if (!list || list.length === 0) return null
  const sorted = [...list].sort((a, b) => a.created_at.localeCompare(b.created_at))
  const last = sorted[sorted.length - 1]
  return {
    content: last.content,
    role: last.role,
    created_at: last.created_at,
    failure_reason: last.failure_reason ?? null,
    message_kind: last.message_kind,
  }
}

function chatSessionView(session: ChatSession): ChatSession {
  return { ...session, last_message: chatLastMessage(session.id) }
}

function chatMessagesPage(
  sessionId: string,
  params: Record<string, string>,
): ChatMessagesPage {
  const limit = Math.max(1, Number(params.limit || 50))
  const all = [...(CHAT_MESSAGES[sessionId] ?? [])].sort((a, b) =>
    a.created_at === b.created_at
      ? a.id.localeCompare(b.id)
      : a.created_at.localeCompare(b.created_at),
  )
  const beforeCreatedAt = params.before_created_at
  const beforeId = params.before_id
  // Everything strictly older than the cursor, still oldest → newest.
  const windowed = beforeCreatedAt
    ? all.filter(
        (message) =>
          message.created_at < beforeCreatedAt ||
          (message.created_at === beforeCreatedAt && beforeId ? message.id < beforeId : false),
      )
    : all
  // Match the real endpoint: it windows back from the newest row (`LIMIT`
  // after a newest-first scan) and then serialises the page chronologically.
  const messages = windowed.slice(-limit)
  const hasMore = windowed.length > messages.length
  const oldest = messages[0]
  return {
    messages,
    limit,
    has_more: hasMore,
    next_cursor: hasMore && oldest ? { created_at: oldest.created_at, id: oldest.id } : null,
  }
}

// Pending turn per session, plus the timer that will append the mock reply.
const CHAT_PENDING: Record<string, ChatPendingTask> = {}
const CHAT_REPLY_TIMERS: Record<string, ReturnType<typeof setTimeout>> = {}

function sendMockChatMessage(
  sessionId: string,
  content: string,
  attachmentIds?: string[],
): SendChatMessageResponse {
  const createdAt = new Date().toISOString()
  chatMessageSeq += 1
  // Resolve ids like the real read path does; without this a refetch after the
  // reply would drop the uploaded image from the bubble.
  const attachments = (attachmentIds ?? [])
    .map((id) => MOCK_ATTACHMENTS[id])
    .filter((item): item is Attachment => Boolean(item))
  const message: ChatMessage = {
    id: `cmsg_${chatMessageSeq}`,
    chat_session_id: sessionId,
    role: 'user',
    content,
    task_id: null,
    created_at: createdAt,
    message_kind: 'message',
    ...(attachments.length > 0 ? { attachments } : {}),
  }
  if (!CHAT_MESSAGES[sessionId]) CHAT_MESSAGES[sessionId] = []
  CHAT_MESSAGES[sessionId].push(message)

  const session = CHAT_SESSIONS.find((item) => item.id === sessionId)
  if (session) {
    session.updated_at = createdAt
    session.has_unread = false
    session.unread_count = 0
  }

  const taskId = `task_chat_${Date.now().toString(36)}`
  CHAT_PENDING[sessionId] = {
    task_id: taskId,
    status: 'running',
    created_at: createdAt,
    supports_queue: true,
  }
  CHAT_REPLY_TIMERS[taskId] = setTimeout(() => {
    delete CHAT_REPLY_TIMERS[taskId]
    delete CHAT_PENDING[sessionId]
    chatMessageSeq += 1
    const repliedAt = new Date().toISOString()
    CHAT_MESSAGES[sessionId].push({
      id: `cmsg_${chatMessageSeq}`,
      chat_session_id: sessionId,
      role: 'assistant',
      content: '已收到你的消息，这是本地 mock 回复。',
      task_id: taskId,
      created_at: repliedAt,
      message_kind: 'message',
    })
    if (session) session.updated_at = repliedAt
  }, 3_000)

  return {
    message_id: message.id,
    task_id: taskId,
    created_at: createdAt,
    supports_queue: true,
  }
}

function cancelMockChatTask(taskId: string): void {
  const timer = CHAT_REPLY_TIMERS[taskId]
  if (timer) clearTimeout(timer)
  delete CHAT_REPLY_TIMERS[taskId]
  for (const sessionId of Object.keys(CHAT_PENDING)) {
    if (CHAT_PENDING[sessionId]?.task_id === taskId) delete CHAT_PENDING[sessionId]
  }
}

function parseQuery(query: string): Record<string, string> {
  const out: Record<string, string> = {}
  if (!query) return out
  for (const part of query.split('&')) {
    if (!part) continue
    const idx = part.indexOf('=')
    const key = decodeURIComponent(idx >= 0 ? part.slice(0, idx) : part)
    const value = decodeURIComponent(idx >= 0 ? part.slice(idx + 1) : '')
    out[key] = value
  }
  return out
}

function filterIssues(params: Record<string, string>): Issue[] {
  let result = [...ISSUES]
  const q = params.q?.trim().toLowerCase()
  if (q) {
    result = result.filter(
      (issue) =>
        issue.title.toLowerCase().includes(q) ||
        issue.identifier.toLowerCase().includes(q),
    )
  }
  const statuses = (params.statuses || params.status || '')
    .split(',')
    .filter(Boolean)
  if (statuses.length > 0) result = result.filter((issue) => statuses.includes(issue.status))
  const priorities = (params.priorities || params.priority || '')
    .split(',')
    .filter(Boolean)
  if (priorities.length > 0) {
    result = result.filter((issue) => priorities.includes(String(issue.priority)))
  }
  const assigneeIds = (params.assignee_ids || params.assignee_id || '')
    .split(',')
    .filter(Boolean)
  if (assigneeIds.length > 0) {
    result = result.filter((issue) => issue.assignee_id && assigneeIds.includes(issue.assignee_id))
  }
  const projectIds = (params.project_ids || params.project_id || '')
    .split(',')
    .filter(Boolean)
  if (projectIds.length > 0) {
    result = result.filter((issue) => issue.project_id && projectIds.includes(issue.project_id))
  }
  if (params.open_only === 'true') {
    result = result.filter((issue) => issue.status !== 'done' && issue.status !== 'cancelled')
  }
  return result
}

function makeComment(issueId: string, content: string, parentId?: string | null): Comment {
  const id = `c_${Date.now().toString(36)}`
  const created = new Date().toISOString()
  const entry: TimelineEntry = {
    type: 'comment',
    id,
    actor_type: 'member',
    actor_id: MOCK_USER.id,
    actor_name: MOCK_USER.name,
    created_at: created,
    content,
    parent_id: parentId ?? null,
  }
  timelineFor(issueId).push(entry)
  return {
    id,
    issue_id: issueId,
    author_type: 'member',
    author_id: MOCK_USER.id,
    content,
    type: 'comment',
    parent_id: parentId ?? null,
    created_at: created,
    updated_at: created,
  }
}

function makeRerunReply(issueId: string): void {
  const created = new Date().toISOString()
  timelineFor(issueId).push({
    type: 'comment',
    id: `c_${Date.now().toString(36)}_rerun`,
    actor_type: 'agent',
    actor_id: 'agent_astro',
    actor_name: '小星',
    created_at: created,
    source_task_id: `task_${Date.now().toString(36)}`,
    content: '已开启新一轮处理，正在根据最新上下文继续。',
  })
}

/** Synchronous dispatcher that mimics the API surface used by the app. */
export function mockFetch<T>(path: string, init?: RequestInit): T {
  const method = (init?.method || 'GET').toUpperCase()
  const [pathname, query = ''] = path.split('?')
  const params = parseQuery(query)
  const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined

  // Auth
  if (pathname === '/api/me' && method === 'GET') return MOCK_USER as T
  if (pathname === '/api/me' && method === 'PATCH') return { ...MOCK_USER, ...body } as T
  if (pathname === '/api/config') return CONFIG as T
  if (pathname === '/auth/send-code' || pathname === '/auth/logout') return undefined as T
  if (pathname === '/api/auth/refresh') return { token: 'mock-token' } as T
  if (pathname === '/auth/verify-code') {
    return { token: 'mock-token', user: MOCK_USER } as T
  }

  // Workspace / people
  if (pathname === '/api/workspaces') return [WORKSPACE] as T
  if (/^\/api\/workspaces\/[^/]+\/members$/.test(pathname)) return MEMBERS as T
  if (pathname === '/api/projects') {
    return { projects: PROJECTS, total: PROJECTS.length } as T
  }
  if (/^\/api\/projects\/[^/]+$/.test(pathname)) {
    const id = pathname.split('/').pop()
    return (PROJECTS.find((p) => p.id === id) ?? PROJECTS[0]) as T
  }
  if (pathname === '/api/agents') return AGENTS as T
  if (pathname === '/api/squads') return SQUADS as T

  // Issues
  if (pathname === '/api/issues' && method === 'GET') {
    const filtered = filterIssues(params)
    const offset = Number(params.offset || 0)
    const limit = Number(params.limit || filtered.length)
    return { issues: filtered.slice(offset, offset + limit), total: filtered.length } as T
  }
  if (pathname === '/api/issues' && method === 'POST') {
    const issue = makeIssue({
      title: String(body?.title ?? '新任务'),
      description: (body?.description as string) ?? null,
      status: (body?.status as string) ?? 'todo',
      priority: (body?.priority as string) ?? 'medium',
      assignee_type: (body?.assignee_type as Issue['assignee_type']) ?? null,
      assignee_id: (body?.assignee_id as string) ?? null,
      project_id: (body?.project_id as string) ?? null,
    })
    ISSUES.unshift(issue)
    return issue as T
  }
  if (pathname === '/api/issues/search') {
    const q = (params.q || '').toLowerCase()
    const found = ISSUES.filter((issue) => issue.title.toLowerCase().includes(q)).map((issue) => ({
      ...issue,
      match_source: 'title',
    }))
    return { issues: found } as T
  }
  if (pathname === '/api/issues/child-progress') return { progress: [] } as T
  if (pathname === '/api/issues/quick-create' && method === 'POST') {
    const issue = makeIssue({ title: String(body?.prompt ?? '快速创建的任务') })
    ISSUES.unshift(issue)
    return { task_id: `task_${Date.now().toString(36)}` } as T
  }
  if (pathname === '/api/issues/batch-update' && method === 'POST') {
    const ids = (body?.issue_ids as string[]) ?? []
    const updates = (body?.updates as Partial<Issue>) ?? {}
    for (const issue of ISSUES) if (ids.includes(issue.id)) Object.assign(issue, updates)
    return { updated: ids.length } as T
  }
  if (/^\/api\/issues\/[^/]+\/timeline$/.test(pathname)) {
    const id = pathname.split('/')[3]!
    return [...timelineFor(id)] as T
  }
  if (/^\/api\/issues\/[^/]+\/comments$/.test(pathname)) {
    const id = pathname.split('/')[3]!
    if (method === 'POST') {
      return makeComment(
        id,
        String(body?.content ?? ''),
        (body?.parent_id as string) ?? null,
      ) as T
    }
    const comments = timelineFor(id)
      .filter((entry) => entry.type === 'comment')
      .map((entry) => ({
        id: entry.id,
        issue_id: id,
        author_type: entry.actor_type,
        author_id: entry.actor_id,
        content: entry.content ?? '',
        type: 'comment',
        parent_id: entry.parent_id ?? null,
        created_at: entry.created_at,
        updated_at: entry.created_at,
      }))
    return comments as T
  }
  if (/^\/api\/issues\/[^/]+\/children$/.test(pathname)) return { issues: [] } as T
  if (/^\/api\/issues\/[^/]+\/rerun$/.test(pathname)) {
    const id = pathname.split('/')[3]!
    makeRerunReply(id)
    return { ok: true } as T
  }
  if (/^\/api\/issues\/[^/]+$/.test(pathname)) {
    const id = pathname.split('/').pop()!
    if (method === 'GET') return (ISSUES.find((issue) => issue.id === id) ?? ISSUES[0]) as T
    if (method === 'PUT' || method === 'PATCH') {
      const issue = ISSUES.find((item) => item.id === id)
      if (issue) Object.assign(issue, body)
      return (issue ?? ISSUES[0]) as T
    }
    if (method === 'DELETE') return undefined as T
  }

  // Chat
  if (pathname === '/api/chat/sessions' && method === 'GET') {
    const status = params.status || 'all'
    const sessions = CHAT_SESSIONS.filter(
      (session) => status === 'all' || session.status === status,
    )
      .sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1
        return b.updated_at.localeCompare(a.updated_at)
      })
      .map(chatSessionView)
    return sessions as T
  }
  if (pathname === '/api/chat/sessions' && method === 'POST') {
    const createdAt = new Date().toISOString()
    const session: ChatSession = {
      id: `chat_session_${Date.now().toString(36)}`,
      workspace_id: WORKSPACE.id,
      agent_id: String(body?.agent_id ?? 'agent_astro'),
      creator_id: MOCK_USER.id,
      project_id: (body?.project_id as string) ?? null,
      title: String(body?.title ?? '新的对话'),
      status: 'active',
      has_unread: false,
      unread_count: 0,
      pinned: false,
      created_at: createdAt,
      updated_at: createdAt,
    }
    CHAT_SESSIONS.unshift(session)
    CHAT_MESSAGES[session.id] = []
    return chatSessionView(session) as T
  }
  const chatMessagesPageMatch = pathname.match(
    /^\/api\/chat\/sessions\/([^/]+)\/messages\/page$/,
  )
  if (chatMessagesPageMatch && method === 'GET') {
    return chatMessagesPage(chatMessagesPageMatch[1]!, params) as T
  }
  const chatMessagesMatch = pathname.match(/^\/api\/chat\/sessions\/([^/]+)\/messages$/)
  if (chatMessagesMatch && method === 'POST') {
    return sendMockChatMessage(
      chatMessagesMatch[1]!,
      String(body?.content ?? ''),
      body?.attachment_ids as string[] | undefined,
    ) as T
  }
  const chatPendingMatch = pathname.match(/^\/api\/chat\/sessions\/([^/]+)\/pending-task$/)
  if (chatPendingMatch && method === 'GET') {
    return (CHAT_PENDING[chatPendingMatch[1]!] ?? {}) as T
  }
  const chatReadMatch = pathname.match(/^\/api\/chat\/sessions\/([^/]+)\/read$/)
  if (chatReadMatch && method === 'POST') {
    const session = CHAT_SESSIONS.find((item) => item.id === chatReadMatch[1])
    if (session) {
      session.has_unread = false
      session.unread_count = 0
    }
    return undefined as T
  }
  const chatFlagMatch = pathname.match(/^\/api\/chat\/sessions\/([^/]+)\/(pin|archive)$/)
  if (chatFlagMatch && method === 'PATCH') {
    const session = CHAT_SESSIONS.find((item) => item.id === chatFlagMatch[1])
    if (session) {
      if (chatFlagMatch[2] === 'pin') session.pinned = Boolean(body?.pinned)
      if (chatFlagMatch[2] === 'archive') {
        session.status = body?.archived ? 'archived' : 'active'
      }
      session.updated_at = new Date().toISOString()
    }
    return (session ? chatSessionView(session) : undefined) as T
  }
  const chatSessionMatch = pathname.match(/^\/api\/chat\/sessions\/([^/]+)$/)
  if (chatSessionMatch) {
    const sessionId = chatSessionMatch[1]!
    const session = CHAT_SESSIONS.find((item) => item.id === sessionId)
    if (method === 'GET') {
      return (session ? chatSessionView(session) : undefined) as T
    }
    if (method === 'PATCH') {
      const nextTitle = body?.title
      if (session && typeof nextTitle === 'string') {
        session.title = nextTitle
        session.updated_at = new Date().toISOString()
      }
      return (session ? chatSessionView(session) : undefined) as T
    }
    if (method === 'DELETE') {
      const index = CHAT_SESSIONS.findIndex((item) => item.id === sessionId)
      if (index >= 0) CHAT_SESSIONS.splice(index, 1)
      delete CHAT_MESSAGES[sessionId]
      delete CHAT_PENDING[sessionId]
      return undefined as T
    }
  }
  const cancelTaskMatch = pathname.match(/^\/api\/tasks\/([^/]+)\/cancel$/)
  if (cancelTaskMatch && method === 'POST') {
    cancelMockChatTask(cancelTaskMatch[1]!)
    return undefined as T
  }

  // Inbox
  if (pathname === '/api/inbox') return INBOX.filter((item) => !item.archived) as T
  if (pathname === '/api/inbox/archived') return INBOX.filter((item) => item.archived) as T
  if (pathname === '/api/inbox/unread-count') {
    return { count: INBOX.filter((item) => !item.read && !item.archived).length } as T
  }
  if (pathname === '/api/inbox/unread-summary') {
    return [{ workspace_id: WORKSPACE.id, count: INBOX.filter((i) => !i.read).length }] as T
  }
  if (pathname === '/api/inbox/mark-all-read') {
    for (const item of INBOX) item.read = true
    return { count: INBOX.length } as T
  }
  if (pathname === '/api/inbox/archive-all' || pathname === '/api/inbox/archive-all-read') {
    for (const item of INBOX) item.archived = true
    return { count: INBOX.length } as T
  }
  if (pathname === '/api/inbox/archive-completed') {
    return { count: 0 } as T
  }
  const inboxAction = pathname.match(/^\/api\/inbox\/([^/]+)\/(read|unread|archive|unarchive)$/)
  if (inboxAction) {
    const item = INBOX.find((entry) => entry.id === inboxAction[1])
    const action = inboxAction[2]
    if (item) {
      if (action === 'read') item.read = true
      if (action === 'unread') item.read = false
      if (action === 'archive') item.archived = true
      if (action === 'unarchive') item.archived = false
    }
    return (item ?? INBOX[0]) as T
  }

  // Fallback: keep the app usable instead of surfacing 404s during development.
  return undefined as T
}
