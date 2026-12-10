import { getApiClient } from '../index'
import type {
  Agent,
  AgentRuntime,
  ListProjectsResponse,
  Member,
  Project,
  Squad,
  UpdateAgentRequest,
  Workspace,
} from '../types'

export function listWorkspaces(): Promise<Workspace[]> {
  return getApiClient().get<Workspace[]>('/api/workspaces')
}

export function listMembers(workspaceId: string): Promise<Member[]> {
  return getApiClient().get<Member[]>(`/api/workspaces/${workspaceId}/members`)
}

export function listProjects(): Promise<ListProjectsResponse> {
  return getApiClient().get<ListProjectsResponse>('/api/projects')
}

export function getProject(id: string): Promise<Project> {
  return getApiClient().get<Project>(`/api/projects/${id}`)
}

export function listAgents(params?: { include_archived?: boolean }): Promise<Agent[]> {
  const client = getApiClient()
  return client.get<Agent[]>('/api/agents', {
    include_archived: params?.include_archived ? 'true' : undefined,
  })
}

export function getAgent(id: string): Promise<Agent> {
  return getApiClient().get<Agent>(`/api/agents/${id}`)
}

export function updateAgent(id: string, data: UpdateAgentRequest): Promise<Agent> {
  return getApiClient().put<Agent>(`/api/agents/${id}`, data)
}

export function archiveAgent(id: string): Promise<Agent> {
  return getApiClient().post<Agent>(`/api/agents/${id}/archive`)
}

export function listSquads(): Promise<Squad[]> {
  return getApiClient().get<Squad[]>('/api/squads')
}

export function listRuntimes(params?: { owner?: 'me' }): Promise<AgentRuntime[]> {
  const client = getApiClient()
  return client.get<AgentRuntime[]>('/api/runtimes', {
    owner: params?.owner,
  })
}
