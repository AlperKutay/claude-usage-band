// What the chat is doing, in a few plain words: which status a tool call, a
// shell command or the end of a turn stands for. Pure functions only.

import type { Activity, Background, StatusKey, Waiting } from '../types'

/** How a status looks: at work, waiting for the person, finished, stopped, or idle. */
export type Mood = 'working' | 'waiting' | 'done' | 'failed' | 'idle'

/** Every status the pill can show. Change or translate the texts here. */
export const STATUS: Record<StatusKey, { text: string; mood: Mood }> = {
  ready: { text: 'Ready', mood: 'idle' },
  thinking: { text: 'Thinking', mood: 'working' },
  planning: { text: 'Planning', mood: 'working' },
  reading: { text: 'Reading files', mood: 'working' },
  developing: { text: 'Developing', mood: 'working' },
  testing: { text: 'Waiting for test results', mood: 'working' },
  checking: { text: 'Checking the code', mood: 'working' },
  building: { text: 'Building', mood: 'working' },
  installing: { text: 'Installing packages', mood: 'working' },
  git: { text: 'Working with Git', mood: 'working' },
  command: { text: 'Running a command', mood: 'working' },
  web: { text: 'Searching the web', mood: 'working' },
  browser: { text: 'Using the browser', mood: 'working' },
  tool: { text: 'Using a connected tool', mood: 'working' },
  agents: { text: 'Subagents working', mood: 'working' },
  background: { text: 'Background task running', mood: 'working' },
  approval: { text: 'Waiting for your approval', mood: 'waiting' },
  answer: { text: 'Waiting for your answer', mood: 'waiting' },
  done: { text: 'All done, your turn', mood: 'done' },
  stopped: { text: 'Stopped', mood: 'failed' },
  failed: { text: 'Stopped by an error', mood: 'failed' },
  declined: { text: 'Request declined', mood: 'failed' },
}

const TOOLS: Record<string, StatusKey> = {
  Edit: 'developing',
  Write: 'developing',
  NotebookEdit: 'developing',
  Read: 'reading',
  Glob: 'reading',
  Grep: 'reading',
  LSP: 'reading',
  Monitor: 'background',
  WebSearch: 'web',
  WebFetch: 'web',
  Agent: 'agents',
  Workflow: 'agents',
  EnterPlanMode: 'planning',
  TodoWrite: 'planning',
  TaskCreate: 'planning',
  TaskUpdate: 'planning',
  AskUserQuestion: 'answer',
  ExitPlanMode: 'approval',
}

// What may stand in front of the program that a command really runs.
const LEAD =
  /^(?:(?:[A-Za-z_]\w*=\S*|sudo|time|env|npx|bunx|uvx|timeout \S+|(?:poetry|uv|pipenv) run|pnpm exec|bundle exec|(?:\S*\/)?(?:python[\d.]*|py)(?: -[\d.]+)? -m|&)\s+)+/

/** The first that matches names a command; the order is also their rank in a chain. */
const COMMANDS: readonly (readonly [StatusKey, RegExp])[] = [
  [
    'installing',
    /^(?:npm|pnpm|yarn|bun) (?:i|install|ci|add)\b|^(?:pip3?|uv|uv pip|poetry|cargo|go|gem|composer|brew|apt|apt-get|winget|choco) (?:install|add|sync|get)\b/,
  ],
  [
    'testing',
    /^(?:pytest|jest|vitest|mocha|ava|unittest|tox|nox|ctest|phpunit|rspec|playwright test|cypress run)\b|^(?:npm|pnpm|yarn|bun|deno|go|cargo|dotnet|mix|swift|flutter|rails|make|mvn|gradle|\.\/gradlew|\.\/mvnw|xcodebuild|claude plugin)(?: \S+)*? (?:test|nextest)(?=[\s:]|$)/,
  ],
  [
    'checking',
    /^(?:tsc|eslint|prettier|biome|ruff|mypy|pyright|flake8|cargo (?:check|clippy)|go vet|claude plugin validate)\b|^(?:npm|pnpm|yarn|bun) (?:run )?(?:lint|typecheck|type-check|check)\b/,
  ],
  [
    'building',
    /^(?:make|cmake|ninja|webpack|mvn|gradle|\.\/gradlew|xcodebuild)\b|^(?:cargo|go|dotnet|docker|docker compose|vite|next|swift|flutter) build\b|^(?:npm|pnpm|yarn|bun) (?:run )?(?:build|compile)\b/,
  ],
  ['git', /^(?:git|gh)\b/],
  ['command', /^(?!(?:ls|cat|head|tail|grep|rg|find|sed -n|wc|tree|stat|diff|sort|Get-ChildItem|Get-Content|Select-String)\b)/],
  ['reading', /^/],
]

const NEUTRAL = /^(?:cd|echo|sleep|true|export|set|pwd|wait|Set-Location|Write-Output)\b|^[#(){}]|^$/

/** What a shell command is for: "cd app && npm test" is `testing`. */
export function commandStatus(command: string): StatusKey {
  const steps = command
    // The text a command carries is not a command: here-documents and quotes.
    .replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2(?=\n|$)/g, '')
    .replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, 'x')
    .split(/&&|\|\||[;|\n]/)
    .map(step => step.trim().replace(/^\(\s*/, '').replace(LEAD, '').replace(/\s+/g, ' '))
    .filter(step => !NEUTRAL.test(step))
  let best = COMMANDS.length
  for (const step of steps) {
    const rank = COMMANDS.findIndex(([, pattern]) => pattern.test(step))
    best = Math.min(best, rank)
  }
  return COMMANDS[best]?.[0] ?? 'command'
}

const fileName = (path: unknown) =>
  typeof path === 'string' ? path.split(/[\\/]/).pop() || undefined : undefined

/** What a tool call stands for; undefined for one that says nothing by itself. */
export function toolStatus(
  name: string,
  input: Record<string, unknown>,
): { key: StatusKey; detail?: string } | undefined {
  const isShell = name === 'Bash' || name === 'PowerShell'
  const key = isShell
    ? commandStatus(String(input.command ?? ''))
    : name.startsWith('mcp__')
      ? /chrome|browser|playwright/i.test(name)
        ? 'browser'
        : 'tool'
      : TOOLS[name]
  if (key === undefined) {
    return undefined
  }
  const detail = fileName(input.file_path ?? input.notebook_path) ?? input.description
  return typeof detail === 'string' && detail !== '' ? { key, detail } : { key }
}

/** The one status to show, from what runs, what waits and what goes on behind. */
export function statusOf(
  activity: Activity,
  waiting: Waiting | null,
  background: Background,
): { key: StatusKey; detail?: string } {
  const isAsking = activity.key === 'answer' || activity.key === 'approval'
  if (waiting === null) {
    // The person answered: Claude reads it until its next step says more.
    if (activity.isRunning && isAsking) {
      return { key: 'thinking' }
    }
  } else {
    if (activity.isRunning && isAsking) {
      return activity
    }
    if (/permission|request|proposal/.test(waiting)) {
      return { key: 'approval' }
    }
    // A dialog the person opened between turns is not Claude waiting for them.
    if (activity.isRunning) {
      return { key: 'answer' }
    }
  }
  // "All done" only when nothing goes on behind the finished turn.
  if (activity.key === 'done') {
    if (background.tasks.some(task => task.isTest)) {
      return { key: 'testing' }
    }
    if (background.hasAgents) {
      return { key: 'agents' }
    }
    if (background.tasks.length > 0) {
      return { key: 'background' }
    }
  }
  return activity
}
