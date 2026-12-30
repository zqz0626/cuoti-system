export interface AccountInfo {
  id?: string
  accountId?: number
  displayName?: string
  name?: string
  role?: string
  email?: string
  [key: string]: unknown
}

export interface TopicCount {
  name: string
  count: number
}

export interface TrendPoint {
  label: string
  start?: string
  count: number
}

export interface BankCard {
  relPath?: string
  date?: string
  ts?: number
  student?: string
  studentName?: string
  grade?: string
  studentGrade?: string
  currentGrade?: string
  group?: string
  topic?: string
  point?: string
  cause?: string
  difficulty?: string
  status?: string
  reviewCount?: number
  source?: string
  tags?: string[]
  type?: string
  kind?: string
  question?: string
  answer?: string
  analysis?: string
  similarity?: string
  [key: string]: unknown
}

export interface StudentSummary {
  name: string
  grade: string
  group?: string
  count: number
  unanalyzed: number
  reviewTotal: number
  topics?: TopicCount[]
  lastDate?: string
  cards: BankCard[]
  similarCount?: number
  similar?: BankCard[]
}

export interface DashboardData {
  configured?: boolean
  root?: string | null
  generatedAt?: string
  totals: {
    students: number
    cards: number
    thisWeek: number
    unanalyzed: number
    reviewTotal?: number
    similar?: number
  }
  topics: TopicCount[]
  causes: TopicCount[]
  trend: TrendPoint[]
  students: StudentSummary[]
  similarQuestions?: BankCard[]
  recent: BankCard[]
}

export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'

export interface JobResult {
  filename: string
  contentType: string
  size: number
  meta?: Record<string, unknown>
  downloadUrl: string
}

export interface Job {
  id: string
  type: string
  status: JobStatus
  progress: number
  error?: string
  attempts?: number
  createdAt?: string | null
  queuedAt?: string | null
  startedAt?: string | null
  finishedAt?: string | null
  expiresAt?: string | null
  result?: JobResult | null
}

export interface ExportCatalogStudent {
  id: string
  name: string
  grade?: string
  group?: string
  cardCount?: number
  wrongCardCount?: number
  similarCardCount?: number
  paperCount?: number
  reportCount?: number
  profileCount?: number
}

export interface ExportCatalog {
  students: ExportCatalogStudent[]
  cards?: unknown[]
  papers?: unknown[]
  reports?: unknown[]
  profiles?: unknown[]
}

export interface AiConfigItem {
  id: string
  name: string
  baseUrl: string
  model: string
  hasKey: boolean
  source?: string
  editable?: boolean
  active?: boolean
}

export interface PromptStandard {
  id: string
  scenario: string
  name: string
  value: string
  default?: string
  customized?: boolean
  isDefault: boolean
}

export interface PromptTemplate {
  id: string
  name: string
  prompt: string
  isDefault?: boolean
}

export interface PromptScenario {
  id: string
  label: string
  description?: string
  requiresImages?: boolean
  temperature?: number
  prompt: string
  defaultPrompt?: string
  templates: PromptTemplate[]
}

export interface PromptSettings {
  standards: PromptStandard[]
  scenarioDefaults: Record<string, string>
  scenarios: Record<string, PromptScenario>
}

export interface AiSettingsData {
  baseUrl?: string
  model?: string
  enabled?: boolean
  source?: string
  hasKey?: boolean
  activeConfigId?: string
  configs: AiConfigItem[]
  prompts: PromptSettings
}
