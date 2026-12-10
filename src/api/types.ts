/**
 * Wire types for the Multica API.
 *
 * These mirror `packages/core/types` in the Multica monorepo. Status keys and
 * priorities are open strings on the server (workspaces can define custom
 * statuses), so the client always has a fallback label rather than assuming
 * the seven built-ins.
 */

export type IssueStatus = string
export type IssuePriority = 'none' | 'low' | 'medium' | 'high' | 'urgent'
export type IssueAssigneeType = 'member' | 'agent' | 'squad'
export type IssueStatusCategory = 'unstarted' | 'started' | 'done' | 'closed'

export interface User {
  id: string
  name: string
  email: string
  avatar_url: string | null
  onboarded_at?: string | null
  language?: string | null
  profile_description?: string
  timezone?: string | null
  created_at?: string
  updated_at?: string
}

export interface Workspace {
  id: string
  name: string
  slug: string
  description: string | null
  issue_prefix: string
  avatar_url: string | null
  created_at: string
  updated_at: string
}

export interface Member {
  id: string
  workspace_id: string
  user_id: string
  role: 'owner' | 'admin' | 'member'
  created_at: string
  name: string
  email: string
  avatar_url: string | null
}

export interface Project {
  id: string
  workspace_id: string
  title: string
  description: string | null
  icon: string | null
  status: 'planned' | 'in_progress' | 'paused' | 'completed' | 'cancelled' | string
  priority: 'urgent' | 'high' | 'medium' | 'low' | 'none' | string
  lead_type: 'member' | 'agent' | null
  lead_id: string | null
  start_date: string | null
  due_date: string | null
  created_at: string
  updated_at: string
  issue_count: number
  done_count: number
  resource_count: number
}

export interface Agent {
  id: string
  workspace_id: string
  runtime_id: string
  runtime_bound?: boolean
  runtime_availability?: 'online' | 'unstable' | 'offline'
  name: string
  description: string
  /** Set for product-defined agents; absent for user-created agents. */
  system_key?: string
  avatar_url: string | null
  visibility?: string
  owner_id?: string | null
  permission_mode?: 'private' | 'public_to'
  invocation_targets?: { target_type: 'workspace' | 'member' | 'team'; target_id: string | null }[]
  status?: 'idle' | 'working' | 'blocked' | 'error' | 'offline'
  archived_at?: string | null
  /** Model override — null/undefined means "use runtime default". */
  model?: string | null
  /** Thinking/reasoning level override. Empty string clears the override. */
  thinking_level?: string | null
  /** Service tier override (Codex). Empty string clears the override. */
  service_tier?: string | null
  /** Agent identity instructions (full system prompt for the AI tool). */
  instructions?: string
  /** Override runtime provider config as a JSON blob. */
  runtime_config?: Record<string, unknown> | null
  max_concurrent_tasks?: number | null
  custom_args?: string[]
  conversation_starters?: { label: string; prompt: string }[]
  created_at: string
  updated_at: string
}

export interface UpdateAgentRequest {
  name?: string
  description?: string
  instructions?: string
  conversation_starters?: { label: string; prompt: string }[]
  avatar_url?: string
  runtime_id?: string
  runtime_config?: Record<string, unknown> | null
  custom_args?: string[]
  visibility?: string
  permission_mode?: 'private' | 'public_to'
  invocation_targets?: { target_type: 'workspace' | 'member' | 'team'; target_id: string | null }[]
  status?: string
  max_concurrent_tasks?: number
  model?: string
  thinking_level?: string
  service_tier?: string
}

export interface RuntimeModelThinkingLevel {
  value: string
  label: string
  description?: string
}

export interface RuntimeModelThinking {
  supported_levels: RuntimeModelThinkingLevel[]
  default_level?: string
}

export interface RuntimeModelServiceTier {
  value: string
  label: string
}

export interface RuntimeModel {
  id: string
  label: string
  provider?: string
  default?: boolean
  thinking?: RuntimeModelThinking
  service_tiers?: RuntimeModelServiceTier[]
  supports_explicit_standard_service_tier?: boolean
}

export interface AgentRuntime {
  id: string
  workspace_id: string
  daemon_id: string | null
  name: string
  custom_name?: string | null
  runtime_mode: 'local' | 'cloud'
  provider: string
  launch_header?: string
  status: 'online' | 'offline'
  device_info?: string
  metadata?: Record<string, unknown>
  owner_id: string | null
  visibility: 'private' | 'public'
  shared_with?: string[]
  profile_id?: string | null
  max_concurrent_tasks?: number | null
  last_seen_at?: string | null
  created_at: string
  updated_at: string
  /** Known models this runtime can run. Only populated by certain endpoints. */
  models?: RuntimeModel[]
}

export interface Squad {
  id: string
  workspace_id: string
  name: string
  description: string
  avatar_url: string | null
  leader_id: string
  member_count?: number
  created_at: string
  updated_at: string
  archived_at?: string | null
}

export interface Label {
  id: string
  workspace_id?: string
  name: string
  color: string
}

export interface Issue {
  id: string
  workspace_id: string
  number: number
  identifier: string
  title: string
  description: string | null
  status: IssueStatus
  status_category?: IssueStatusCategory | string
  status_name?: string
  priority: IssuePriority | string
  assignee_type: IssueAssigneeType | null
  assignee_id: string | null
  creator_type: string
  creator_id: string
  parent_issue_id: string | null
  project_id: string | null
  position: number
  stage: number | null
  start_date: string | null
  due_date: string | null
  metadata: Record<string, string | number | boolean>
  properties?: Record<string, unknown>
  labels?: Label[]
  created_at: string
  updated_at: string
  revision?: number
  last_activity_at?: string | null
}

export interface Comment {
  id: string
  issue_id: string
  author_type: 'member' | 'agent' | 'system' | string
  author_id: string
  content: string
  type: 'comment' | 'status_change' | 'progress_update' | 'system' | string
  parent_id: string | null
  reactions?: { id: string; emoji: string; actor_type: string; actor_id: string }[]
  attachments?: Attachment[]
  created_at: string
  updated_at: string
  revision?: number
  deleted_at?: string | null
  resolved_at?: string | null
}

export interface Attachment {
  id: string
  filename?: string
  content_type?: string
  size_bytes?: number
  url?: string
  download_url?: string
  /** Durable URL safe to embed in content / render as an image. */
  markdown_url?: string
}

/** One row of `GET /api/issues/:id/timeline` (oldest first). */
export interface TimelineEntry {
  type: 'activity' | 'comment'
  id: string
  actor_type: string
  actor_id: string
  created_at: string
  actor_name?: string
  actor_avatar_url?: string
  action?: string
  details?: Record<string, unknown>
  content?: string
  parent_id?: string | null
  /** Agent task/run that produced this comment; ties a round's replies together. */
  source_task_id?: string | null
  updated_at?: string
  revision?: number
  comment_type?: string
  deleted_at?: string | null
  reactions?: { id: string; emoji: string; actor_type: string; actor_id: string }[]
  attachments?: Attachment[]
}

export type InboxItemType =
  | 'issue_assigned'
  | 'issue_subscribed'
  | 'unassigned'
  | 'assignee_changed'
  | 'status_changed'
  | 'priority_changed'
  | 'start_date_changed'
  | 'due_date_changed'
  | 'new_comment'
  | 'mentioned'
  | 'review_requested'
  | 'task_completed'
  | 'task_failed'
  | 'agent_blocked'
  | 'agent_completed'
  | 'reaction_added'
  | 'quick_create_done'
  | 'quick_create_failed'
  | 'quick_create_unconfirmed'
  | 'autopilot_paused'
  | 'autopilot_quota_exceeded'
  | 'children_done'
  | (string & {})

export type InboxSeverity = 'action_required' | 'attention' | 'info'

export interface InboxItem {
  id: string
  workspace_id: string
  recipient_type: 'member' | 'agent' | string
  recipient_id: string
  actor_type: 'member' | 'agent' | 'system' | null
  actor_id: string | null
  type: InboxItemType
  severity: InboxSeverity
  issue_id: string | null
  title: string
  body: string | null
  issue_status: IssueStatus | null
  issue_priority: IssuePriority | null
  read: boolean
  archived: boolean
  created_at: string
  details: Record<string, string> | null
}

export interface InboxWorkspaceUnread {
  workspace_id: string
  count: number
}

export interface ListIssuesResponse {
  issues: Issue[]
  total: number
}

export interface SearchIssueResult extends Issue {
  match_source: 'title' | 'description' | 'comment' | string
  matched_snippet?: string
  matched_description_snippet?: string
  matched_comment_snippet?: string
}

export interface SearchIssuesResponse {
  issues: SearchIssueResult[]
}

export interface ListProjectsResponse {
  projects: Project[]
  total: number
}

export interface ListIssuesParams {
  limit?: number
  offset?: number
  q?: string
  status?: IssueStatus
  statuses?: IssueStatus[]
  priority?: IssuePriority
  priorities?: IssuePriority[]
  assignee_id?: string
  assignee_ids?: string[]
  assignee_types?: IssueAssigneeType[]
  creator_id?: string
  project_id?: string
  project_ids?: string[]
  label_ids?: string[]
  open_only?: boolean
  top_level_only?: boolean
  sort_by?: 'position' | 'status' | 'priority' | 'title' | 'created_at' | 'updated_at' | 'last_activity' | 'due_date'
  sort_direction?: 'asc' | 'desc'
}

export interface CreateIssueRequest {
  title: string
  description?: string
  status?: IssueStatus
  priority?: IssuePriority
  assignee_type?: IssueAssigneeType
  assignee_id?: string
  parent_issue_id?: string
  project_id?: string
  start_date?: string
  due_date?: string
  label_ids?: string[]
  /** Ask the backend to create the issue through an agent instead. */
  attachment_ids?: string[]
}

export interface QuickCreateRequest {
  prompt: string
  agent_id?: string
  squad_id?: string
  priority?: IssuePriority
  due_date?: string
  project_id?: string | null
  parent_issue_id?: string | null
}

export interface UpdateIssueRequest {
  title?: string
  title_base?: string
  description?: string
  description_base?: string
  status?: IssueStatus
  priority?: IssuePriority
  assignee_type?: IssueAssigneeType | null
  assignee_id?: string | null
  project_id?: string | null
  parent_issue_id?: string | null
  start_date?: string | null
  due_date?: string | null
  expected_revision?: number
}

export interface LoginResponse {
  token: string
  user: User
}

export interface AppConfig {
  allow_signup: boolean
  server_version: string
  feature_flags?: Record<string, boolean>
}

/**
 * Kind of a chat message. The server always sends a concrete value, but an
 * older server or a future kind must fall back to "message".
 */
export type ChatMessageKind =
  | 'message'
  | 'no_response'
  | 'onboarding_kickoff'
  | 'onboarding_opening'
  | 'wakeup'

/** A concise follow-up offered by an assistant reply. */
export interface ChatQuickAction {
  label: string
  prompt: string
  primary?: boolean
}

/** Preview of a session's most recent message, for the Chat list. */
export interface ChatLastMessage {
  content: string
  role: 'user' | 'assistant'
  created_at: string
  /** Present when the last message is a failed assistant reply. */
  failure_reason?: string | null
  message_kind?: ChatMessageKind
}

export interface ChatSession {
  id: string
  workspace_id: string
  agent_id: string
  creator_id: string
  /** Durable project context for every turn in this session. */
  project_id?: string | null
  title: string
  status: 'active' | 'archived'
  /** True when the session has any unread assistant replies. List-only. */
  has_unread: boolean
  unread_count?: number
  /** Latest message in the session, or null when empty. List-only. */
  last_message?: ChatLastMessage | null
  pinned?: boolean
  created_at: string
  updated_at: string
}

export interface ChatMessage {
  id: string
  chat_session_id: string
  role: 'user' | 'assistant'
  content: string
  task_id: string | null
  created_at: string
  /** Attachments bound to this message; source of truth for downloads. */
  attachments?: Attachment[]
  /** Set on assistant failure fallbacks; maps to a user-facing label. */
  failure_reason?: string | null
  elapsed_ms?: number | null
  message_kind?: ChatMessageKind
  /** Up to three server-validated follow-ups generated with this reply. */
  quick_actions?: ChatQuickAction[]
  /** Set on a wakeup turn's input (message_kind "wakeup"). */
  wakeup_id?: string | null
}

export interface ChatMessagesPage {
  messages: ChatMessage[]
  limit: number
  has_more: boolean
  next_cursor?: { created_at: string; id: string } | null
}

export interface ChatQueuedTask {
  task_id: string
  status: string
  created_at: string
  message_id?: string
  content?: string
  /** Set when a chat wakeup started this turn; `content` is then empty. */
  wakeup_id?: string
}

export interface ChatPendingTask {
  task_id?: string
  status?: string
  created_at?: string
  /** Why a `waiting_local_directory` task is parked. */
  wait_reason?: string
  supports_queue?: boolean
  can_supplement?: boolean
  /** Ordered follow-ups behind the root task. */
  queued_tasks?: ChatQueuedTask[]
}

export interface SendChatMessageResponse {
  /** Accepted into the running reply without creating another turn. */
  steered?: boolean
  message_created_at?: string
  message_task_id?: string
  message_id: string
  task_id: string
  supports_queue?: boolean
  queued?: boolean
  created_at: string
  /** Attachment ids the server actually bound to this message. */
  attachment_ids?: string[]
}

/** One streamed task message (`task:message` event payload). */
export interface TaskMessagePayload {
  task_id: string
  /**
   * Set only for issue runs. Chat runs carry no session id in the payload —
   * `chat_session_id` lives on the event envelope, so the client must match a
   * frame to a chat turn through `task_id`.
   */
  issue_id?: string
  seq: number
  type: 'text' | 'thinking' | 'tool_use' | 'tool_result' | 'error'
  tool?: string
  content?: string
  input?: Record<string, unknown>
  output?: string
  created_at?: string
}
