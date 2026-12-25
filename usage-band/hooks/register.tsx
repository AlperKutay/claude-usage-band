import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionUsage } from 'claude-code'

import type {
  Activity,
  Background,
  DayCost,
  Item,
  PromptRun,
  StatusKey,
  TokenTotals,
  UsageMeasure,
  View,
  Waiting,
} from '../types'
import { ZERO_TOTALS, applyView, buildGroups, summaryLine, svgPill, terminalPill } from './pills'
import type { BandFacts, TermSegment } from './pills'
import { commandStatus, toolStatus } from './status'

const measure = atom({ plugin: 'usage-band', key: 'measure' } as const, null)
const tokens = atom({ plugin: 'usage-band', key: 'tokens' } as const, null)
const fallback = atom({ plugin: 'usage-band', key: 'fallback' } as const, ZERO_TOTALS)
const day = atom({ plugin: 'usage-band', key: 'day' } as const, null)
const isOffSubscription = atom({ plugin: 'usage-band', key: 'isOffSubscription' } as const, false)
const now = atom({ plugin: 'usage-band', key: 'now' } as const, 0)
const isHidden = atom({ plugin: 'usage-band', key: 'isHidden' } as const, false)
const prompt = atom({ plugin: 'usage-band', key: 'prompt' } as const, null as PromptRun | null)
const READY: Activity = { key: 'ready', isRunning: false }
const activity = atom({ plugin: 'usage-band', key: 'activity' } as const, READY)
const waiting = atom({ plugin: 'usage-band', key: 'waiting' } as const, null as Waiting | null)
const NO_BACKGROUND: Background = { hasAgents: false, tasks: [] }
const background = atom({ plugin: 'usage-band', key: 'background' } as const, NO_BACKGROUND)
// A fresh install: the status, the costs and the context, named; the rest is a `show` away.
const DEFAULT_VIEW: View = { hidden: ['5h', '1w', 'input', 'output', 'cache'], hasNames: true }
const view = atom({ plugin: 'usage-band', key: 'view' } as const, DEFAULT_VIEW)

const REFRESH_MS = 30_000
// macOS and Linux first; then Windows, where python.org installs `python` and `py`.
const PYTHONS = ['python3', '/opt/homebrew/bin/python3', '/usr/bin/python3', 'python', 'py'] as const

type Count = { session: TokenTotals; day: DayCost }

const ITEMS: readonly Item[] = [
  'status',
  '5h',
  '1w',
  'input',
  'output',
  'cache',
  'prompt',
  'chat',
  '24h',
  'context',
]

/** The groups, in the band's order: what `describe` folds back into one word. */
const GROUPS: readonly (readonly [string, readonly Item[]])[] = [
  ['status', ['status']],
  ['limits', ['5h', '1w']],
  ['tokens', ['input', 'output', 'cache']],
  ['usage', ['prompt', 'chat', '24h']],
  ['context', ['context']],
]

const LIMIT_ITEMS: readonly Item[] = ['5h', '1w']

/** Every word `show` / `hide` takes: a pill's name, another spelling, or a group. */
const WORDS: Record<string, readonly Item[]> = {
  ...Object.fromEntries(ITEMS.map(item => [item, [item]])),
  ...Object.fromEntries(GROUPS.map(([group, items]) => [group, items])),
  all: ITEMS,
  state: ['status'],
  limit: LIMIT_ITEMS,
  token: ['input', 'output', 'cache'],
  cost: ['prompt', 'chat', '24h'],
  '7d': ['1w'],
  week: ['1w'],
  day: ['24h'],
  ctx: ['context'],
}

const HELP =
  'Usage: /usage-bands [on | off | show <name…> | hide <name…> | names on | names off]' +
  ' · names: status 5h 1w input output cache prompt chat 24h context' +
  ' · groups: limits tokens usage all'

const LIMITS_NOTE = 'The limits (5h / 1w) show only on a subscription.'

/** The pills a `show` / `hide` line names, or undefined when a word names none. */
function itemsOf(words: readonly string[]): Item[] | undefined {
  const named = new Set<Item>()
  for (const word of words) {
    const items = WORDS[word]
    if (items === undefined) {
      return undefined
    }
    items.forEach(item => named.add(item))
  }
  return named.size === 0 ? undefined : ITEMS.filter(item => named.has(item))
}

/** "Band: limits, usage, context on; tokens off.", a whole group by its name. */
function describe(held: View): string {
  const on: string[] = []
  const off: string[] = []
  for (const [group, items] of GROUPS) {
    const shown = items.filter(item => !held.hidden.includes(item))
    if (shown.length === items.length) {
      on.push(group)
    } else if (shown.length === 0) {
      off.push(group)
    } else {
      on.push(...shown)
      off.push(...items.filter(item => held.hidden.includes(item)))
    }
  }
  if (off.length === 0) {
    return 'Band: every pill on.'
  }
  if (on.length === 0) {
    return 'Band: every pill off; turn them on with /usage-bands show all'
  }
  return `Band: ${on.join(', ')} on; ${off.join(', ')} off.`
}

/**
 * A view kept by an earlier session. 0.3 kept whole groups in `hidden`; the
 * first release kept `show`, whose "usage" keeps the limits and the context.
 */
function viewOf(saved: unknown): View {
  if (saved === undefined || saved === null) {
    return DEFAULT_VIEW
  }
  const held = saved as { hidden?: unknown; show?: unknown; hasNames?: unknown }
  const hasNames = held.hasNames === true
  const words = Array.isArray(held.hidden)
    ? held.hidden.filter(word => typeof word === 'string')
    : held.show === 'usage'
      ? ['tokens']
      : held.show === 'tokens'
        ? ['limits', 'usage', 'context']
        : []
  return { hidden: itemsOf(words.filter(word => word !== 'all')) ?? [], hasNames }
}

// Module state: a reload starts these over, which only costs one more run.
let python: string | undefined
let isScriptBroken = false
let isCounting = false

function toMeasure(usage: Pick<SessionUsage, 'rateLimits' | 'context' | 'cost'>): UsageMeasure {
  const kept: UsageMeasure = {
    rateLimits: usage.rateLimits.map(({ kind, percentUsed, resetsAt }) =>
      resetsAt === undefined ? { kind, percentUsed } : { kind, percentUsed, resetsAt },
    ),
    contextWindow: usage.context.window,
  }
  if (usage.context.tokens !== undefined) {
    kept.contextTokens = usage.context.tokens
  }
  if (usage.context.percent !== undefined) {
    kept.contextPercent = usage.context.percent
  }
  if (usage.cost !== undefined) {
    kept.costUsd = usage.cost.usd
  }
  return kept
}

function parseCount(stdout: string): Count | undefined {
  try {
    const parsed = JSON.parse(stdout) as Partial<Count>
    return parsed.session && parsed.day ? { session: parsed.session, day: parsed.day } : undefined
  } catch {
    return undefined
  }
}

async function runScript($: EngineInterface, id: string): Promise<Count | undefined> {
  const script = `${$.plugin.root}/scripts/usage.py`
  for (const candidate of python === undefined ? PYTHONS : [python]) {
    try {
      const ran = await $.process.run([candidate, script, id], { timeoutMs: 60_000 })
      const count = ran.exitCode === 0 ? parseCount(ran.stdout) : undefined
      if (count) {
        python = candidate
        return count
      }
    } catch {
      // This one is not installed; try the next.
    }
  }
  python = undefined
  return undefined
}

/**
 * Runs scripts/usage.py: this session's tokens and the last 24 hours' cost.
 * Its cache reads only what the transcripts gained, so every tick runs it.
 */
async function refreshCounts($: EngineInterface, isForced = false): Promise<void> {
  if (isCounting || (isScriptBroken && !isForced)) {
    return
  }
  isCounting = true
  try {
    const count = await runScript($, await $.session.id())
    isScriptBroken = count === undefined
    if (count === undefined) {
      return
    }
    await update($, tokens, () => count.session)
    await update($, day, () => count.day)
  } finally {
    isCounting = false
  }
}

/** An API key, a proxy or a cloud provider: no subscription windows here. */
async function readsOffSubscription($: EngineInterface): Promise<boolean> {
  const set = [
    await $.env.get('ANTHROPIC_API_KEY'),
    await $.env.get('ANTHROPIC_AUTH_TOKEN'),
    await $.env.get('ANTHROPIC_BASE_URL'),
    await $.env.get('CLAUDE_CODE_USE_BEDROCK'),
    await $.env.get('CLAUDE_CODE_USE_VERTEX'),
    await $.env.get('CLAUDE_CODE_USE_FOUNDRY'),
  ]
  return set.some(value => value !== undefined && value !== '' && value !== '0')
}

async function refreshUsage($: EngineInterface): Promise<void> {
  const usage = await $.session.usage()
  const at = await $.clock.now()
  await update($, measure, () => toMeasure(usage))
  await update($, now, () => at)
}

async function refreshAll($: EngineInterface, isForced = false): Promise<void> {
  await refreshUsage($)
  await refreshCounts($, isForced)
}

async function factsOf($: EngineInterface): Promise<BandFacts> {
  const at = await read($, now)
  return {
    now: at > 0 ? at : await $.clock.now(),
    measure: await read($, measure),
    tokens: await read($, tokens),
    fallback: await read($, fallback),
    day: await read($, day),
    isOffSubscription: await read($, isOffSubscription),
    prompt: await read($, prompt),
    activity: await read($, activity),
    waiting: await read($, waiting),
    background: await read($, background),
  }
}

/** How a turn ended, as a status. */
const ENDINGS: Record<string, StatusKey> = {
  answer: 'done',
  aborted: 'stopped',
  refusal: 'declined',
  error: 'failed',
}

/** Whether subagents still run; asked when a turn ends, the main loop's or theirs. */
async function refreshAgents($: EngineInterface): Promise<void> {
  const hasAgents = (await $.agent.list()).some(agent => agent.status === 'running')
  await update($, background, held => ({ ...held, hasAgents }))
}

/** A background task ended, or was stopped. */
async function dropTask($: EngineInterface, id: unknown): Promise<void> {
  await update($, background, held => ({
    ...held,
    tasks: held.tasks.filter(task => task.id !== id),
  }))
}

const textProps = ({ color, bold, dimColor }: TermSegment) => ({
  ...(color === undefined ? {} : { color }),
  ...(bold === undefined ? {} : { bold }),
  ...(dimColor === undefined ? {} : { dimColor }),
})

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'usage-bands',
      description: 'Refreshes the usage band and prints a one-line summary; on / off, show / hide pills',
      argumentHint: '[on | off | show <name…> | hide <name…> | names on|off]',
    })
    const kept = viewOf(await $.store.get('view'))
    await update($, view, () => kept)
    const isMetered = await readsOffSubscription($)
    await update($, isOffSubscription, () => isMetered)
    $.clock.after(1, () => void refreshAll($))
    $.clock.every(REFRESH_MS, () => void refreshAll($))

    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    const at = await $.clock.now()
    await update($, measure, () => toMeasure(e))
    await update($, now, () => at)

    return next(e)
  })

  // A main-loop turn is one prompt: its cost is the session's since it started.
  on('turn.start', async ($, e, next) => {
    if (e.agentId !== undefined) {
      return next(e)
    }
    await update($, activity, () => ({ key: 'thinking' as const, isRunning: true }))
    const usage = await $.session.usage()
    const at = await $.clock.now()
    await update($, prompt, () => ({ startUsd: usage.cost?.usd ?? 0, startedAt: at }))

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    const usage = e.usage
    await refreshAgents($)
    if (e.agentId === undefined) {
      await update($, activity, () => ({ key: ENDINGS[e.reason] ?? 'done', isRunning: false }))
      await refreshUsage($)
      const chatUsd = (await read($, measure))?.costUsd
      await update($, prompt, run =>
        run === null || run.durationMs !== undefined
          ? run
          : {
              ...run,
              durationMs: e.durationMs,
              usd: Math.max(0, (chatUsd ?? run.startUsd) - run.startUsd),
              ...(usage === undefined
                ? {}
                : {
                    tokens: {
                      uncached: usage.input_tokens,
                      cacheWrite: usage.cache_creation_input_tokens,
                      cacheRead: usage.cache_read_input_tokens,
                      output: usage.output_tokens,
                    },
                  }),
            },
      )
    }
    if (usage !== undefined) {
      await update($, fallback, sums => ({
        uncached: sums.uncached + usage.input_tokens,
        cacheWrite: sums.cacheWrite + usage.cache_creation_input_tokens,
        cacheRead: sums.cacheRead + usage.cache_read_input_tokens,
        output: sums.output + usage.output_tokens,
        requests: sums.requests + 1,
      }))
    }
    $.clock.after(250, () => void refreshCounts($))

    return done
  })

  // The status follows the rows of the main conversation: a tool call in the
  // model's response, and the queue's note that a background task ended. Only
  // these two doors are hooked, so no tool's result passes through here.
  on('session.append', { door: ['response', 'queue'] }, async ($, e, next) => {
    if (e.agentId !== undefined) {
      return next(e)
    }
    for (const block of e.message.content) {
      if (e.door === 'queue') {
        // A note without a status is a line of a monitor that goes on.
        const ended = /<task-id>([^<]+)<\/task-id>[\s\S]*<status>/.exec(String(block.text ?? ''))
        if (ended !== null) {
          await dropTask($, ended[1])
        }
      } else if (block.type === 'tool_use') {
        if (block.name === 'TaskStop') {
          await dropTask($, (block.input as { task_id?: unknown } | undefined)?.task_id)
        }
        const status = toolStatus(String(block.name), (block.input ?? {}) as Record<string, unknown>)
        if (status !== undefined) {
          await update($, activity, held => (held.isRunning ? { ...status, isRunning: true } : held))
        }
      } else {
        // It thinks or writes again: what the last tool did is over.
        await update($, activity, held =>
          held.isRunning ? { key: 'thinking' as const, isRunning: true } : held,
        )
      }
    }

    return next(e)
  })

  // Shell commands are what runs long: this hears when one ends, and whether it
  // went on in the background. The call and its result pass through unchanged.
  on('tool.call', { tool: ['Bash', 'PowerShell', 'Monitor'] }, async ($, e, next) => {
    const ran = await next(e)
    if (e.agentId === undefined && ran.deny === undefined && ran.isError !== true) {
      const made = ran.result as { backgroundTaskId?: string; taskId?: string } | undefined
      const id = e.tool === 'Monitor' ? made?.taskId : made?.backgroundTaskId
      if (id !== undefined) {
        const isTest = e.tool !== 'Monitor' && commandStatus(e.command) === 'testing'
        await update($, background, held => ({
          ...held,
          tasks: [...held.tasks, { id, isTest }],
        }))
      }
    }
    if (e.agentId === undefined) {
      const mine = toolStatus(e.tool, e)
      await update($, activity, held =>
        held.isRunning && held.key === mine?.key && held.detail === mine.detail
          ? { key: 'thinking' as const, isRunning: true }
          : held,
      )
    }

    return ran
  })

  on('session.state', async ($, e, next) => {
    await update($, waiting, () => e.waitingFor ?? null)
    if (e.status === 'idle') {
      await update($, background, held => ({ ...held, hasAgents: false }))
    }

    return next(e)
  })

  on('command.run', { command: 'usage-bands' }, async ($, e) => {
    const words = e.args.trim().toLowerCase().split(/[\s,]+/).filter(Boolean)
    const arg = words.join(' ')

    // names on | off, with or without "show", "name" or "names".
    const naming = /^(?:show )?names? (on|off)$/.exec(arg)
    if (naming !== null) {
      const hasNames = naming[1] === 'on'
      const changed = await update($, view, held => ({ ...held, hasNames }))
      await $.store.set('view', changed)
      return { text: hasNames ? 'Pill names on.' : 'Pill names off.' }
    }

    // show | hide <name…>: each named pill on or off, the rest left as they are.
    const [verb, ...rest] = words
    if (verb === 'show' || verb === 'hide') {
      const named = itemsOf(rest)
      if (named === undefined) {
        return { text: HELP }
      }
      // Off a subscription the limits are never drawn, so showing them only says so.
      const isRefused =
        verb === 'show' &&
        named.some(item => LIMIT_ITEMS.includes(item)) &&
        (await read($, isOffSubscription))
      const changed = await update($, view, held => ({
        ...held,
        hidden: ITEMS.filter(item =>
          verb === 'show'
            ? held.hidden.includes(item) && !named.includes(item)
            : held.hidden.includes(item) || named.includes(item),
        ),
      }))
      await $.store.set('view', changed)
      if (verb === 'show') {
        await update($, isHidden, () => false)
      }
      return { text: isRefused ? `${LIMITS_NOTE} ${describe(changed)}` : describe(changed) }
    }

    if (arg === 'off') {
      await update($, isHidden, () => true)
      return { text: 'Band hidden; bring it back with /usage-bands on' }
    }
    if (arg === 'on') {
      await update($, isHidden, () => false)
      return { text: 'Band shown.' }
    }
    if (arg !== '') {
      return { text: HELP }
    }
    await refreshAll($, true)

    return { text: summaryLine(await factsOf($)) }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey || (await read($, isHidden))) {
      return next(e)
    }
    const groups = applyView(buildGroups(await factsOf($)), await read($, view))
    if (groups.length === 0) {
      return next(e)
    }

    if (e.surface === 'terminal') {
      const { Box, Text } = $.ui.resolve(e)
      return (
        <Box flexDirection="row" flexWrap="wrap" columnGap={3}>
          {groups.map(group => (
            <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
              {group.map(pill => (
                <Box flexDirection="row">
                  {terminalPill(pill).map(segment => (
                    <Text {...textProps(segment)}>{segment.text}</Text>
                  ))}
                </Box>
              ))}
            </Box>
          ))}
        </Box>
      )
    }

    const { Box, Svg } = $.ui.resolve(e)
    return (
      <Box flexDirection="row" flexWrap="wrap" alignItems="center" columnGap={3} rowGap={1}>
        {groups.map(group => (
          <Box flexDirection="row" flexWrap="wrap" alignItems="center" columnGap={1} rowGap={1}>
            {group.map(pill => {
              const svg = svgPill(pill)
              return (
                <Svg
                  source={svg.source}
                  alt={svg.alt}
                  width={svg.width}
                  height={svg.height}
                  isInteractive
                />
              )
            })}
          </Box>
        ))}
      </Box>
    )
  })
}
