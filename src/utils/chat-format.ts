/**
 * Pure formatting helpers for chat surfaces.
 *
 * Mirrors `apps/mobile/lib/format-elapsed.ts` and the `failure_reason` /
 * `sessions.new_chat` copy from `apps/mobile/locales/zh-Hans/chat.json`.
 *
 * This module is intentionally dependency-free at runtime: UI code imports it
 * for formatting, so it must not pull in the API client (and through it, Taro).
 */

/** Format elapsed seconds, e.g. `38s`, `2m 5s`, or `2m`. */
export function formatElapsedSecs(secs: number): string {
  if (secs < 60) return `${secs}s`
  const m = Math.floor(secs / 60)
  const s = secs % 60
  return s ? `${m}m ${s}s` : `${m}m`
}

/** Same formatting, but the input is milliseconds (server `elapsed_ms`). */
export function formatElapsedMs(ms: number): string {
  return formatElapsedSecs(Math.max(0, Math.round(ms / 1000)))
}

/**
 * Human labels for a task's `failure_reason`. Refined wire reasons use dots
 * (`agent_error.provider_network`); the bundle stores them as flat snake_case
 * keys, so lookups normalise `.` to `_`.
 */
export const FAILURE_REASON_LABELS: Record<string, string> = {
  default: '运行失败',
  queued_expired: '排队已过期',
  runtime_offline: '守护进程离线',
  runtime_reconnect_timeout: '守护进程未及时重新连接',
  runtime_recovery: '守护进程已重启',
  timeout: '运行超时',
  iteration_limit: '达到迭代次数上限',
  agent_blocked: '等待人工输入',
  api_invalid_request: '模型 API 拒绝了请求',
  skill_bundle_unavailable: '无法下载智能体的技能包',
  runtime_cli_timeout: '本地运行时 CLI 超时',
  environment_prepare_failed: '无法准备执行环境',
  runtime_access_denied: '无法访问该智能体的私有运行时，暂时无法回复。请将该运行时设为公开，或将智能体绑定到可用的运行时。',
  runtime_access_revoked: '运行时访问权限已被撤销。再次运行前，请为智能体绑定可用的运行时。',
  invalid_task_identity: '运行身份不匹配',
  agent_error_provider_auth_or_access: '提供方认证失败',
  agent_error_provider_quota_limit: '提供方额度已用尽',
  agent_error_provider_capacity_or_rate_limit: '受到提供方速率限制',
  agent_error_provider_server_error: '提供方服务端出错',
  agent_error_provider_network: '连接提供方时网络出错',
  agent_error_process_failure: '智能体进程崩溃',
  agent_error_empty_or_unparseable_output: '智能体未返回可用输出',
  agent_error_agent_timeout: '智能体运行超时',
  agent_error_context_overflow: '上下文窗口已超限',
  agent_error_missing_config: '缺少 API 密钥或配置',
  agent_error_model_not_found_or_unavailable: '模型不可用',
  agent_error_runtime_version_unsupported: '智能体 CLI 版本不受支持',
  agent_error_runtime_missing_executable: '未安装智能体 CLI',
  agent_error_unknown: '智能体执行出错',
  agent_fallback_message: '智能体未能生成有效回复',
  codex_resume_oversized: '会话过大，无法恢复',
  idle_watchdog: '智能体长时间无活动，运行已停止',
  local_directory_error: '本地目录出错',
  local_directory_missing: '项目的本地文件夹已不存在',
  cancelled: '系统已取消',
  agent_error: '智能体执行出错',
  codex_semantic_inactivity: 'Codex 长时间无实质进展，已超时',
  manual: '用户取消',
  user_cancelled: '用户取消',
}

/** Resolve a failure reason to its label; unknown or empty → "运行失败". */
export function failureReasonLabel(reason: string | null | undefined): string {
  if (!reason) return FAILURE_REASON_LABELS.default
  const key = reason.replace(/\./g, '_')
  return FAILURE_REASON_LABELS[key] ?? FAILURE_REASON_LABELS.default
}

/** Display title for a chat session; empty titles fall back to "新聊天". */
export function chatSessionTitle(title: string | null | undefined): string {
  return title || '新聊天'
}

/**
 * Localized copy for the stable `reason_code` values the dispatch gate returns
 * with a 403/409 on a chat send (`server/internal/dispatch/reason.go`). The
 * server's `error` string is an English fallback for old clients and must never
 * reach the user.
 */
const CHAT_REASON_LABELS: Record<string, string> = {
  invocation_not_allowed: '你没有使用该智能体的权限',
  target_unavailable: '该智能体当前不可用，暂时无法回复',
  runtime_offline: '该智能体的运行时离线，暂时无法回复',
  runtime_unusable: '该智能体的运行时无法启动，暂时无法回复',
  runtime_access_denied: '无法访问该智能体的运行时，暂时无法回复',
  runtime_profile_missing: '该智能体的运行时缺少必要配置，暂时无法回复',
  agent_runtime_required: '该智能体未绑定运行时，绑定后才能回复',
  attribution_blocked: '无法确认本次操作的发起人，暂时无法发送',
  already_active: '已有进行中的回复，请等它结束后再试',
  self_trigger_suppressed: '该消息不会触发新的回复',
  issue_in_triage: '任务还在待分诊状态，暂时无法执行',
  project_access_blocked: '没有该项目的访问权限',
}

/**
 * Localize a chat request failure.
 *
 * `ApiError` from `@/api/client` carries `status` / `body` / `message`; those
 * fields are read structurally here so this module never imports the API layer.
 * Anything this mapping does not recognize falls back to the error text.
 */
export function chatErrorMessage(err: unknown): string {
  const record =
    err && typeof err === 'object' ? (err as Record<string, unknown>) : null
  const status = typeof record?.status === 'number' ? record.status : undefined
  const body = record?.body
  const reasonCode =
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>).reason_code
      : undefined
  if (typeof reasonCode === 'string' && CHAT_REASON_LABELS[reasonCode]) {
    return CHAT_REASON_LABELS[reasonCode]
  }

  const message = err instanceof Error ? err.message : ''
  const raw = message.toLowerCase()
  if (raw.includes('agent has no runtime') || raw.includes('no runtime')) {
    return '该智能体未绑定可用的运行时，暂时无法回复'
  }
  if (raw.includes('agent is archived')) return '该智能体已归档，暂时无法回复'
  if (raw.includes('archived')) return '该对话已归档，取消归档后可继续发送'
  if (status === 403) return '没有权限执行该操作'
  if (status === 409) return '操作冲突，请稍后重试'
  if (status === 0) return '网络连接失败'
  return message || '操作失败，请稍后重试'
}

const MARKDOWN_IMAGE_PATTERN = /!\[([^\]]*)\]\(([^)]*)\)/g

/**
 * User turns render as plain text, so a markdown image would be shown as its
 * raw URL. Inline images (especially base64 data URIs) would then stretch the
 * bubble into an unreadable wall of text. Collapse them to a short label;
 * assistant turns still render markdown through `MarkdownBody`.
 */
export function formatUserContent(content: string): string {
  return content.replace(MARKDOWN_IMAGE_PATTERN, (_match, alt: string) =>
    alt ? `[图片：${alt}]` : '[图片]',
  )
}
