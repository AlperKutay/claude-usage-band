/**
 * One rate-limit window as the band keeps it (`five_hour`, `seven_day`).
 */
export type UsageWindow = {
  kind: string
  percentUsed: number
  resetsAt?: string
}

/**
 * What `$.session.usage()` and `session.measure` last reported.
 */
export type UsageMeasure = {
  rateLimits: UsageWindow[]
  contextTokens?: number
  contextWindow?: number
  contextPercent?: number
  costUsd?: number
}

/**
 * Token sums over a session's API requests: `uncached` and `cacheWrite`
 * together are the input side; `requests` counts the requests (or the turns,
 * for the fallback sums).
 */
export type TokenTotals = {
  uncached: number
  cacheWrite: number
  cacheRead: number
  output: number
  requests: number
}

/**
 * What every Claude Code session on this machine cost over the last 24 hours,
 * at API list prices; `unknown` counts the requests of unpriced models.
 */
export type DayCost = {
  costUsd: number
  requests: number
  unknown: number
}

/**
 * The band's pills, each turned on and off by `/usage-bands show | hide`; the
 * words `limits`, `tokens`, `usage` and `all` name several at once.
 */
export type Item = 'status' | '5h' | '1w' | 'input' | 'output' | 'cache' | 'prompt' | 'chat' | '24h' | 'context'

/**
 * Which pills are turned off, and whether each carries its name
 * (`/usage-bands names on | off`). Every pill not listed is drawn.
 */
export type View = {
  hidden: Item[]
  hasNames: boolean
}

/**
 * The prompt the band counts: the session's cost when its turn started, and
 * once the turn ended, what it cost, how long it took and what it used.
 */
export type PromptRun = {
  startUsd: number
  startedAt: number
  /** Set when the turn ended; absent while it runs. */
  durationMs?: number
  usd?: number
  tokens?: Omit<TokenTotals, 'requests'>
}

/** What the chat can be doing; the texts are in hooks/status.ts. */
export type StatusKey =
  | 'ready'
  | 'thinking'
  | 'planning'
  | 'reading'
  | 'developing'
  | 'testing'
  | 'checking'
  | 'building'
  | 'installing'
  | 'git'
  | 'command'
  | 'web'
  | 'browser'
  | 'tool'
  | 'agents'
  | 'background'
  | 'approval'
  | 'answer'
  | 'done'
  | 'stopped'
  | 'failed'
  | 'declined'

/** What the main loop does, or how its last turn ended. */
export type Activity = {
  key: StatusKey
  /** The file or the command's own description, for the tooltip. */
  detail?: string
  isRunning: boolean
}

/** What the engine says the session waits on ("permission prompt"). */
export type Waiting = string

/** What goes on behind the main loop, and can outlive its turn. */
export type Background = {
  hasAgents: boolean
  /** Shell commands and monitors, by their background task's id. */
  tasks: { id: string; isTest: boolean }[]
}

declare module 'claude-code' {
  interface PluginState {
    'usage-band': {
      measure: UsageMeasure | null
      /** This session's count by scripts/usage.py; null until one ran. */
      tokens: TokenTotals | null
      /** Sums of turn.complete's usage, shown with "~" while no count ran. */
      fallback: TokenTotals
      /** The last 24 hours by scripts/usage.py; null until one ran. */
      day: DayCost | null
      /** True when an API key, a proxy or a cloud provider bills the session. */
      isOffSubscription: boolean
      /** The last prompt of the main loop; null until one started. */
      prompt: PromptRun | null
      /** The view, kept across sessions in `$.store` under `view`. */
      view: View
      /** The clock the countdowns are drawn against, moved every 30 s. */
      now: number
      isHidden: boolean
      activity: Activity
      /** Null while the session waits on nobody. */
      waiting: Waiting | null
      background: Background
    }
  }
}
