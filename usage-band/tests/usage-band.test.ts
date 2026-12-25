import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import { commandStatus, toolStatus } from '../hooks/status'

const SID = 'sid-1'
const NOW = Date.parse('2026-10-03T12:00:00Z')
const MINUTE = 60_000
const PYTHON = '/opt/homebrew/bin/python3'

const USAGE = {
  startedAt: NOW - MINUTE,
  context: { tokens: 84_000, window: 200_000, percent: 42 },
  rateLimits: [
    {
      kind: 'five_hour',
      percentUsed: 20,
      resetsAt: new Date(NOW + 160 * MINUTE + 30_000).toISOString(),
    },
    {
      kind: 'seven_day',
      percentUsed: 58,
      resetsAt: new Date(NOW + 31 * 60 * MINUTE + 30_000).toISOString(),
    },
  ],
  cost: { usd: 4.32 },
}

const COUNT = {
  session: { uncached: 1_200, cacheWrite: 14_400, cacheRead: 954_200, output: 3_000, requests: 37 },
  day: { costUsd: 18.1, requests: 412, unknown: 0 },
}

/** /usage-bands as the person types it. */
const usageBands = (args: string) =>
  ({
    command: 'usage-bands',
    args,
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 160 },
  }) as const

const BAND = {
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 6,
    bodyColumns: 160,
    scroll: { offset: 0, bodyRows: 6 },
    view: {},
  },
} as const

/** The world beneath the plugin: usage, the session id, the env, a python or none. */
function world(
  on: On,
  options: { hasPython: boolean; env?: Record<string, string>; store?: Record<string, unknown> },
) {
  const clock = mock.clock(on, { now: NOW })
  mock.env(on, options.env ?? {})
  // $.store in memory, each write kept so a test can read what was saved.
  // Unless a test says otherwise, someone who once chose every pill, unnamed.
  const store = new Map(
    Object.entries(options.store ?? { view: { hidden: [], hasNames: false } }),
  )
  const stored: { key: string; value: unknown }[] = []
  on('store.get', ($, e) => ({ value: store.get(e.key) }))
  on('store.set', ($, e) => {
    store.set(e.key, e.value)
    stored.push({ key: e.key, value: e.value })
    return { value: undefined }
  })
  const runs: string[][] = []
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('turn.start', ($, e) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('session.id', () => ({ value: SID }))
  on('session.state', ($, e) => ({ status: e.status }))
  // The subagents still at work, as a test sets them.
  const agents: { id: string; status: string }[] = []
  on('agent.list', () => ({ value: agents as never }))
  // The session's cost moves when a test says so, as the ledger does per response.
  let costUsd = USAGE.cost.usd
  const setCost = (usd: number) => {
    costUsd = usd
  }
  on('session.usage', () => ({ value: { ...USAGE, cost: { usd: costUsd } } }))
  on('command.register', ($, e) => ({ value: { command: e.name } }))
  on('process.run', ($, e) => {
    runs.push([...e.argv])
    if (!options.hasPython || e.argv[0] !== PYTHON) {
      throw new Error('ENOENT')
    }
    return {
      value: {
        exitCode: 0,
        stdout: JSON.stringify(COUNT),
        stderr: '',
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    }
  })
  on('ui.render', () => ({ type: 'Text', props: {}, children: ['engine'] }))
  return { clock, runs, stored, setCost, agents }
}

const start = ($: { session: { start: (e: never) => Promise<unknown> } }) =>
  $.session.start({ cwd: '/w', surface: 'terminal', isInteractive: true } as never)

test('draws every pill on a subscription, on the terminal and the desktop', async ($, on) => {
  const { clock, runs } = world(on, { hasPython: true })
  await start($)
  await clock.advance(1)

  // The second candidate is the one that starts, and later runs reuse it.
  expect(runs.map(argv => argv[0])).toEqual(['python3', PYTHON])
  expect(runs[1]?.[1]).toMatch(/scripts\/usage\.py$/)
  expect(runs[1]?.[2]).toBe(SID)

  const terminal = await $.ui.mount({ plugin: 'usage-band', surface: 'terminal', ...BAND })
  for (const shown of [
    '5h ',
    ' 20%',
    '2h 40m',
    '1w ',
    ' 58%',
    '1d 7h',
    '15.6k',
    '3.0k',
    '954.2k',
    '$4.32',
    '24h ',
    '$18.10',
    '◫ ',
    ' 42%',
  ]) {
    const pattern = new RegExp(shown.replace(/[$.]/g, '\\$&'))
    expect(await terminal.find({ type: 'Text', text: pattern })).toBeDefined()
  }
  expect(await terminal.find({ type: 'Text', text: /│/ })).toBeDefined()
  await terminal.unmount()

  const desktop = await $.ui.mount({ plugin: 'usage-band', surface: 'desktop', ...BAND })
  const [status, ...pills] = await desktop.findAll({ type: 'Svg' })
  expect(String(status?.props.source)).toContain('Ready')
  expect(pills).toHaveLength(8)
  const sources = pills.map(pill => String(pill.props.source))
  expect(sources[0]).toContain('20%')
  expect(sources[0]).toContain('2h 40m')
  expect(sources[0]).toContain('prefers-color-scheme: dark')
  expect(sources[1]).toContain('1w')
  expect(sources[1]).toContain('1d 7h')
  expect(sources[5]).toContain('This chat')
  expect(sources[5]).toContain('At API list prices')
  expect(sources[6]).toContain('$18.10')
  expect(sources[6]).toContain('Last 24 hours')
  expect(sources[7]).toContain('42%')
  expect(sources[7]).toContain('84.0k / 200.0k')
  expect(pills.every(pill => pill.props.isInteractive === true)).toBe(true)
  await desktop.unmount()

  const { text } = await $.command.run(usageBands(''))
  expect(text).toBe(
    'status: Ready · 5h 20% (2h 40m) · 1w 58% (1d 7h) · input 15.6k · output 3.0k · cache 954.2k' +
      ' · this chat $4.32 · 24h $18.10 · context 42%',
  )

  // The 30 s tick runs the script again: the last 24 hours move with the clock.
  const before = runs.length
  await clock.advance(30_000)
  expect(runs.length).toBe(before + 1)
})

test('hides 5h / 1w off a subscription, readings or not', async ($, on) => {
  const { clock } = world(on, { hasPython: true, env: { ANTHROPIC_AUTH_TOKEN: 'x' } })
  await start($)
  await clock.advance(1)

  const desktop = await $.ui.mount({ plugin: 'usage-band', surface: 'desktop', ...BAND })
  const sources = (await desktop.findAll({ type: 'Svg' })).map(pill => String(pill.props.source))
  expect(sources).toHaveLength(7)
  expect(sources.some(source => source.includes('usage window'))).toBe(false)
  await desktop.unmount()

  const { text } = await $.command.run(usageBands(''))
  expect(text).toBe(
    'status: Ready · input 15.6k · output 3.0k · cache 954.2k · this chat $4.32 · 24h $18.10 · context 42%',
  )
})

test('falls back to turn sums with "~" and no 24h pill when no python starts', async ($, on) => {
  const { clock } = world(on, { hasPython: false })
  await start($)
  await clock.advance(1)
  await $.turn.complete({
    answer: '',
    durationMs: 1,
    isAborted: false,
    turnId: 't1',
    reason: 'answer',
    usage: {
      model: 'm',
      input_tokens: 500,
      cache_creation_input_tokens: 1_000,
      cache_read_input_tokens: 20_000,
      output_tokens: 700,
    },
  })

  const { text } = await $.command.run(usageBands(''))
  expect(text).toContain('input ~1.5k')
  expect(text).toContain('output ~700')
  expect(text).toContain('cache ~20.0k')
  expect(text).not.toContain('24h')
})

test('yields to a survey and hides on /usage-bands off', async ($, on) => {
  const { clock } = world(on, { hasPython: true })
  await start($)
  await clock.advance(1)

  const survey = await $.ui.mount({
    plugin: 'usage-band',
    surface: 'terminal',
    ...BAND,
    props: { ...BAND.props, hasSurvey: true },
  })
  expect(await survey.find({ text: /engine/ })).toBeDefined()
  await survey.unmount()

  await $.command.run(usageBands('off'))
  const hidden = await $.ui.mount({ plugin: 'usage-band', surface: 'desktop', ...BAND })
  expect(await hidden.findAll({ type: 'Svg' })).toHaveLength(0)
  await hidden.unmount()

  await $.command.run(usageBands('on'))
  const shown = await $.ui.mount({ plugin: 'usage-band', surface: 'desktop', ...BAND })
  expect(await shown.findAll({ type: 'Svg' })).toHaveLength(9)
  await shown.unmount()
})

/** The SVG pills' visible text, one string per pill, tags and tooltip removed; the status aside. */
async function shownPills($: Engine) {
  const desktop = await $.ui.mount({ plugin: 'usage-band', surface: 'desktop', ...BAND })
  const sources = (await desktop.findAll({ type: 'Svg' })).map(pill => String(pill.props.source))
  const pills = sources.filter(source => !source.includes('<title>Status:')).map(source =>
    source
      .replace(/<title>[^<]*<\/title>/, '')
      .match(/<(?:text|tspan)[^>]*>[^<]+</g)
      ?.map(text => text.replace(/<[^>]+>|<$/g, ''))
      .join(' '),
  )
  await desktop.unmount()
  return pills
}

const ALL = [
  '5h 20% 2h 40m',
  '1w 58% 1d 7h',
  '15.6k',
  '3.0k',
  '954.2k',
  '$4.32',
  '24h $18.10',
  '42%',
]

test('/usage-bands show and hide turn groups on and off, and combine', async ($, on) => {
  const { clock, stored } = world(on, { hasPython: true })
  await start($)
  await clock.advance(1)
  expect(await shownPills($)).toEqual(ALL)

  // Hiding one group leaves the others as they are.
  await $.command.run(usageBands('hide tokens'))
  expect(await shownPills($)).toEqual(['5h 20% 2h 40m', '1w 58% 1d 7h', '$4.32', '24h $18.10', '42%'])
  expect(stored.at(-1)).toEqual({
    key: 'view',
    value: { hidden: ['input', 'output', 'cache'], hasNames: false },
  })

  // Several groups on one line, in either direction.
  await $.command.run(usageBands('hide all'))
  const { text } = await $.command.run(usageBands('show usage context limits'))
  expect(text).toContain('tokens off')
  expect(await shownPills($)).toEqual(['5h 20% 2h 40m', '1w 58% 1d 7h', '$4.32', '24h $18.10', '42%'])
  await $.command.run(usageBands('hide limits, context'))
  expect(await shownPills($)).toEqual(['$4.32', '24h $18.10'])
  await $.command.run(usageBands('show tokens'))
  expect(await shownPills($)).toEqual(['15.6k', '3.0k', '954.2k', '$4.32', '24h $18.10'])

  await $.command.run(usageBands('show all'))
  expect(await shownPills($)).toEqual(ALL)

  // A word that names no group changes nothing and lists the options.
  const wrong = await $.command.run(usageBands('show everything'))
  expect(wrong.text).toContain('show <name')
  expect(await shownPills($)).toEqual(ALL)

  // "show" also brings back a band hidden with off.
  await $.command.run(usageBands('off'))
  await $.command.run(usageBands('show context'))
  expect(await shownPills($)).toEqual(ALL)
})

test('names on and off, however they are spelled', async ($, on) => {
  const { clock } = world(on, { hasPython: true })
  await start($)
  await clock.advance(1)

  const named = [
    '5h 20% 2h 40m',
    '1w 58% 1d 7h',
    'input 15.6k',
    'output 3.0k',
    'cache 954.2k',
    'this chat $4.32',
    '24h $18.10',
    'context 42%',
  ]
  for (const spelling of ['names on', 'name on', 'show name on', 'show names on']) {
    await $.command.run(usageBands('names off'))
    const { text } = await $.command.run(usageBands(spelling))
    expect(text).toBe('Pill names on.')
    expect(await shownPills($)).toEqual(named)
  }

  // The terminal draws the same names.
  const terminal = await $.ui.mount({ plugin: 'usage-band', surface: 'terminal', ...BAND })
  for (const name of [/input/, /this chat/, /24h/, /context/]) {
    expect(await terminal.find({ type: 'Text', text: name })).toBeDefined()
  }
  await terminal.unmount()

  await $.command.run(usageBands('show name off'))
  expect(await shownPills($)).toEqual(ALL)
})

test('show limits does nothing off a subscription', async ($, on) => {
  const { clock } = world(on, { hasPython: true, env: { ANTHROPIC_API_KEY: 'k' } })
  await start($)
  await clock.advance(1)

  await $.command.run(usageBands('hide usage'))
  const alone = await $.command.run(usageBands('show limits'))
  expect(alone.text).toContain('only on a subscription')
  expect(await shownPills($)).toEqual(['15.6k', '3.0k', '954.2k', '42%'])

  // Other groups on the same line still apply.
  const both = await $.command.run(usageBands('show limits usage'))
  expect(both.text).toContain('only on a subscription')
  expect(await shownPills($)).toEqual(['15.6k', '3.0k', '954.2k', '$4.32', '24h $18.10', '42%'])
})

test('a new session opens with the kept view, an older one converted', async ($, on) => {
  const { clock } = world(on, {
    hasPython: true,
    store: { view: { show: 'usage', hasNames: true } },
  })
  await start($)
  await clock.advance(1)

  // The old "show usage" meant the costs: now limits and context stay with them.
  expect(await shownPills($)).toEqual([
    '5h 20% 2h 40m',
    '1w 58% 1d 7h',
    'this chat $4.32',
    '24h $18.10',
    'context 42%',
  ])
})

test('a kept view of the current shape comes back as it was', async ($, on) => {
  const { clock } = world(on, {
    hasPython: true,
    store: { view: { hidden: ['limits', 'usage'], hasNames: false } },
  })
  await start($)
  await clock.advance(1)

  expect(await shownPills($)).toEqual(['15.6k', '3.0k', '954.2k', '42%'])
})

/** One main-loop turn's end, with what its requests used. */
const turnEnd = (turnId: string) =>
  ({
    answer: '',
    durationMs: 72_000,
    isAborted: false,
    turnId,
    reason: 'answer',
    usage: {
      model: 'claude-opus-5-5',
      input_tokens: 1_200,
      cache_creation_input_tokens: 14_400,
      cache_read_input_tokens: 954_200,
      output_tokens: 3_000,
    },
  }) as const

/** The tooltip of the desktop pill whose text matches `shown`. */
async function tooltipOf($: Engine, shown: RegExp, start = '') {
  const desktop = await $.ui.mount({ plugin: 'usage-band', surface: 'desktop', ...BAND })
  const sources = (await desktop.findAll({ type: 'Svg' })).map(pill => String(pill.props.source))
  await desktop.unmount()
  const source = sources.find(
    one =>
      one.includes(`<title>${start}`) && shown.test(one.replace(/<title>[^<]*<\/title>/, '')),
  )
  return source?.match(/<title>([^<]*)<\/title>/)?.[1]
}

test('this prompt counts from its start, live while it runs, then holds', async ($, on) => {
  const { clock, setCost } = world(on, { hasPython: true })
  setCost(4.0)
  await start($)
  await clock.advance(1)
  // No prompt yet: no prompt pill.
  expect(await shownPills($)).toEqual(ALL.map(text => (text === '$4.32' ? '$4.00' : text)))

  await $.turn.start({ text: 'fix it', turnId: 't1' })
  setCost(4.42)
  await clock.advance(30_000)
  expect((await shownPills($)).slice(5, 8)).toEqual(['$0.42', '$4.42', '24h $18.10'])
  expect(await tooltipOf($, />\$0\.42</)).toContain('running')

  setCost(4.5)
  await $.turn.complete(turnEnd('t1'))
  await clock.advance(1)
  expect((await shownPills($)).slice(5, 7)).toEqual(['$0.50', '$4.50'])
  const done = await tooltipOf($, />\$0\.50</)
  expect(done).toContain('Last prompt: $0.50')
  expect(done).toContain('15.6k')
  expect(done).toContain('1m 12s')

  // A subagent's turn ending is not the prompt's end.
  await $.turn.start({ text: 'next', turnId: 't2' })
  setCost(4.6)
  await $.turn.complete({ ...turnEnd('sub'), agentId: 'a1' })
  await clock.advance(30_000)
  expect(await tooltipOf($, />\$0\.10</)).toContain('running')

  const { text } = await $.command.run(usageBands(''))
  expect(text).toContain('this prompt $0.10 · this chat $4.60')

  await $.command.run(usageBands('names on'))
  expect((await shownPills($)).slice(5, 7)).toEqual(['this prompt $0.10', 'this chat $4.60'])
})

test('every pill turns on and off by itself, groups and pills mixed', async ($, on) => {
  const { clock } = world(on, { hasPython: true })
  await start($)
  await clock.advance(1)
  await $.turn.start({ text: 'x', turnId: 't1' })
  await clock.advance(30_000)
  const every = [
    '5h 20% 2h 40m',
    '1w 58% 1d 7h',
    '15.6k',
    '3.0k',
    '954.2k',
    '$0.00',
    '$4.32',
    '24h $18.10',
    '42%',
  ]
  expect(await shownPills($)).toEqual(every)

  const { text } = await $.command.run(usageBands('hide 1w cache chat'))
  expect(text).toBe(
    'Band: status, 5h, input, output, prompt, 24h, context on; 1w, cache, chat off.',
  )
  expect(await shownPills($)).toEqual([
    '5h 20% 2h 40m',
    '15.6k',
    '3.0k',
    '$0.00',
    '24h $18.10',
    '42%',
  ])

  // A group word brings back its pills, and the spellings agree.
  await $.command.run(usageBands('show limits'))
  await $.command.run(usageBands('hide prompt day ctx'))
  expect(await shownPills($)).toEqual(['5h 20% 2h 40m', '1w 58% 1d 7h', '15.6k', '3.0k'])
  await $.command.run(usageBands('show day week'))
  expect(await shownPills($)).toEqual([
    '5h 20% 2h 40m',
    '1w 58% 1d 7h',
    '15.6k',
    '3.0k',
    '24h $18.10',
  ])

  const back = await $.command.run(usageBands('show all'))
  expect(back.text).toBe('Band: every pill on.')
  expect(await shownPills($)).toEqual(every)
})

test('show 5h or 1w only says so off a subscription', async ($, on) => {
  const { clock } = world(on, { hasPython: true, env: { ANTHROPIC_API_KEY: 'k' } })
  await start($)
  await clock.advance(1)

  for (const words of ['5h', '1w', '7d']) {
    const { text } = await $.command.run(usageBands(`show ${words}`))
    expect(text).toContain('only on a subscription')
  }
  const other = await $.command.run(usageBands('show chat'))
  expect(other.text).not.toContain('only on a subscription')
})

test('a view kept with group names opens with their pills off', async ($, on) => {
  const { clock } = world(on, {
    hasPython: true,
    store: { view: { hidden: ['usage', 'cache'], hasNames: false } },
  })
  await start($)
  await clock.advance(1)

  expect(await shownPills($)).toEqual(['5h 20% 2h 40m', '1w 58% 1d 7h', '15.6k', '3.0k', '42%'])
})

test('upper case reads as lower case', async ($, on) => {
  const { clock } = world(on, { hasPython: true })
  await start($)
  await clock.advance(1)

  // Lowered under the Turkish locale, "INPUT" got a dotless i and named nothing.
  const { text } = await $.command.run(usageBands('HIDE INPUT'))
  expect(text).toBe('Band: status, limits, output, cache, usage, context on; input off.')
})

test('a fresh install opens with the costs and the context, named', async ($, on) => {
  const { clock } = world(on, { hasPython: true, store: {} })
  await start($)
  await clock.advance(1)
  await $.turn.start({ text: 'x', turnId: 't1' })
  await clock.advance(30_000)

  expect(await shownPills($)).toEqual([
    'this prompt $0.00',
    'this chat $4.32',
    '24h $18.10',
    'context 42%',
  ])
  const terminal = await $.ui.mount({ plugin: 'usage-band', surface: 'terminal', ...BAND })
  expect(await terminal.find({ type: 'Text', text: /5h|input/ })).toBeUndefined()
  expect(await terminal.find({ type: 'Text', text: /this prompt/ })).toBeDefined()
  await terminal.unmount()

  // The rest is a show away, and the summary still lists everything.
  const { text } = await $.command.run(usageBands(''))
  expect(text).toContain('input 15.6k')
  await $.command.run(usageBands('show all'))
  // Thirty seconds on, the countdowns have moved a minute and an hour down.
  expect(await shownPills($)).toEqual([
    '5h 20% 2h 39m',
    '1w 58% 1d 6h',
    'input 15.6k',
    'output 3.0k',
    'cache 954.2k',
    'this prompt $0.00',
    'this chat $4.32',
    '24h $18.10',
    'context 42%',
  ])
})

/** What the status pill's tooltip says after "Status: "; undefined while it is off. */
const shownStatus = async ($: Engine) => (await tooltipOf($, /./, 'Status: '))?.slice(8)

/** One row of the conversation, as the engine appends it. */
const row = (door: 'response' | 'queue', block: Record<string, unknown>, agentId?: string) =>
  ({
    door,
    origin: door === 'response' ? { kind: 'model', model: 'm' } : { kind: 'engine' },
    uuid: 'u1',
    message: { type: door === 'response' ? 'assistant' : 'user', content: [block] },
    ...(agentId === undefined ? {} : { agentId }),
  }) as never

const toolUse = (name: string, input: Record<string, unknown> = {}, agentId?: string) =>
  row('response', { type: 'tool_use', id: 'c1', name, input }, agentId)

test('the status follows the turn: tools, waits and the end', async ($, on) => {
  const { clock, agents } = world(on, { hasPython: true })
  on('tool.call', () => ({ result: { stdout: '', stderr: '', interrupted: false } }) as never)
  await start($)
  await clock.advance(1)
  expect(await shownStatus($)).toBe('Ready')

  await $.turn.start({ text: 'x', turnId: 't1' })
  expect(await shownStatus($)).toBe('Thinking')
  await $.session.append(toolUse('Edit', { file_path: 'C:\\w\\app.ts' }))
  expect(await shownStatus($)).toBe('Developing\napp.ts')
  // A subagent's rows and turns are not the main loop's.
  await $.session.append(toolUse('WebSearch', {}, 'a1'))
  await $.turn.start({ text: 'sub', turnId: 's1', agentId: 'a1' })
  expect(await shownStatus($)).toBe('Developing\napp.ts')

  // A test run counts until it ends, then Claude reads what it said.
  await $.session.append(toolUse('Bash', { command: 'npm test' }))
  expect(await shownStatus($)).toBe('Waiting for test results')
  await $.tool.call({ tool: 'Bash', command: 'npm test' })
  expect(await shownStatus($)).toBe('Thinking')

  // Waiting on the person, then back to what it was doing.
  await $.session.append(toolUse('Bash', { command: 'git push' }))
  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
  expect(await shownStatus($)).toBe('Waiting for your approval')
  await $.session.state({ status: 'busy' })
  expect(await shownStatus($)).toBe('Working with Git')
  await $.session.append(toolUse('AskUserQuestion'))
  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
  expect(await shownStatus($)).toBe('Waiting for your answer')
  // Answered: the yellow goes at once, not with Claude's next step.
  await $.session.state({ status: 'busy' })
  expect(await shownStatus($)).toBe('Thinking')

  // The turn ends while a subagent still works: not done yet.
  agents.push({ id: 'a1', status: 'running' })
  await $.turn.complete(turnEnd('t1'))
  expect(await shownStatus($)).toBe('Subagents working')
  agents.length = 0
  await $.turn.complete({ ...turnEnd('s1'), agentId: 'a1' })
  expect(await shownStatus($)).toBe('All done, your turn')
  // A dialog the person opens between turns changes nothing.
  await $.session.state({ status: 'waiting', waitingFor: 'dialog open' })
  expect(await shownStatus($)).toBe('All done, your turn')
  await $.session.state({ status: 'idle' })

  await $.turn.start({ text: 'y', turnId: 't2' })
  await $.turn.complete({ ...turnEnd('t2'), reason: 'aborted', isAborted: true })
  expect(await shownStatus($)).toBe('Stopped')

  await $.command.run(usageBands('hide status'))
  expect(await shownStatus($)).toBeUndefined()
})

test('tests left in the background keep the chat from reading as done', async ($, on) => {
  const { clock } = world(on, { hasPython: true })
  on('tool.call', () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'b1' } }) as never)
  await start($)
  await clock.advance(1)
  await $.turn.start({ text: 'x', turnId: 't1' })
  await $.tool.call({ tool: 'Bash', command: 'pytest' })
  await $.turn.complete(turnEnd('t1'))
  expect(await shownStatus($)).toBe('Waiting for test results')

  const note = (status: string) =>
    row('queue', { type: 'text', text: `<task-notification><task-id>b1</task-id>${status}</task-notification>` })
  await $.session.append(note('<event>line</event>'))
  expect(await shownStatus($)).toBe('Waiting for test results')
  await $.session.append(note('<status>completed</status>'))
  expect(await shownStatus($)).toBe('All done, your turn')

  // One that is stopped leaves too.
  await $.turn.start({ text: 'y', turnId: 't2' })
  await $.tool.call({ tool: 'Bash', command: 'npm run dev' })
  await $.turn.complete(turnEnd('t2'))
  expect(await shownStatus($)).toBe('Background task running')
  await $.session.append(toolUse('TaskStop', { task_id: 'b1' }))
  expect(await shownStatus($)).toBe('All done, your turn')
})

test('commands and tools read as what they are for', () => {
  const commands: Record<string, string> = {
    'cd app && npm run test:unit -- --watch=false': 'testing',
    'CI=1 python3 -m pytest tests | tail -5': 'testing',
    'cargo test': 'testing',
    './gradlew test': 'testing',
    'npm install test-lib': 'installing',
    'pip install pytest': 'installing',
    'cat pytest.ini': 'reading',
    'ls -la; grep -rn "npm test" src': 'reading',
    'git commit -m "npm test && cargo test"': 'git',
    "cat > a.sh <<'E'\nnpm test\nE": 'reading',
    'npx tsc --noEmit': 'checking',
    'npm run build': 'building',
    'node server.js': 'command',
    'cd app': 'command',
  }
  for (const [command, key] of Object.entries(commands)) {
    expect(`${command} => ${commandStatus(command)}`).toBe(`${command} => ${key}`)
  }
  expect(toolStatus('mcp__claude-in-chrome__navigate', {})).toEqual({ key: 'browser' })
  expect(toolStatus('mcp__notes__add', {})).toEqual({ key: 'tool' })
  expect(toolStatus('ToolSearch', {})).toBeUndefined()
})
