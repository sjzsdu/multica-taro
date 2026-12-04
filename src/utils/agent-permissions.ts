/**
 * Pure client-side mirror of the backend agent invocation gate.
 *
 * Mirrors `packages/core/permissions/rules.ts` (`canAssignAgentToIssue`):
 *   - owner: always
 *   - private: only the owner
 *   - public_to + workspace target: any workspace member
 *   - public_to + member target: only the matching user
 *   - team target: reserved / inert in v1 (never grants)
 */
import type { Agent } from '@/api/types'

export interface AgentInvokeContext {
  userId: string | null
  /** `owner` / `admin` / `member`, or null when not a workspace member. */
  role: string | null
}

export interface AgentInvokeDecision {
  allowed: boolean
  reason?: string
}

/** Only the fields the invocation gate reads; all optional on the wire. */
export type InvokableAgent = Pick<
  Agent,
  'owner_id' | 'permission_mode' | 'invocation_targets' | 'visibility'
>

export function canInvokeAgent(agent: InvokableAgent, ctx: AgentInvokeContext): AgentInvokeDecision {
  if (!ctx.userId) {
    return { allowed: false, reason: 'not_authenticated' }
  }

  // The owner may always invoke their own agent, regardless of mode.
  if (agent.owner_id != null && agent.owner_id === ctx.userId) {
    return { allowed: true }
  }

  // Backends that predate the permission model send neither field. Fall back
  // to the legacy `visibility` flag so workspace agents stay invokable instead
  // of disappearing from the picker.
  if (agent.permission_mode == null && agent.invocation_targets == null) {
    if (agent.visibility === 'workspace') {
      return ctx.role
        ? { allowed: true }
        : { allowed: false, reason: 'not_member' }
    }
    return { allowed: false, reason: 'private_visibility' }
  }

  if (agent.permission_mode === 'private') {
    return { allowed: false, reason: 'private_visibility' }
  }

  const targets = agent.invocation_targets ?? []

  // A workspace grant opens invocation to any workspace member.
  if (targets.some((target) => target.target_type === 'workspace')) {
    if (!ctx.role) {
      return { allowed: false, reason: 'not_member' }
    }
    return { allowed: true }
  }

  // A member grant opens invocation to exactly the targeted user. Team
  // targets are reserved and inert in v1 — they never grant.
  if (targets.some((target) => target.target_type === 'member' && target.target_id === ctx.userId)) {
    return { allowed: true }
  }

  return { allowed: false, reason: 'private_visibility' }
}
