// The band's pills as plain data, and how each surface draws one: an SVG
// document for the desktop, colored text segments for the terminal. Pure
// functions only, so the preview page and the tests use them unchanged.

import { STATUS, statusOf } from './status'
import type { Mood } from './status'
import type {
  Activity,
  Background,
  DayCost,
  Item,
  PromptRun,
  TokenTotals,
  UsageMeasure,
  UsageWindow,
  View,
  Waiting,
} from '../types'

export const FIVE_HOURS_MS = 5 * 60 * 60 * 1000
export const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000

export type Tone =
  | Mood
  | 'five'
  | 'seven'
  | 'input'
  | 'output'
  | 'cache'
  | 'prompt'
  | 'cost'
  | 'day'
  | 'context'
export type Icon =
  | Mood
  | 'gauge'
  | 'calendar'
  | 'hourglass'
  | 'up'
  | 'down'
  | 'layers'
  | 'dollar'
  | 'history'
  | 'window'
  | 'prompt'
export type Level = 'ok' | 'warn' | 'high'

/** A pill with a bar: the 5h / 1w limits, and the context fill. */
export type WindowPill = {
  kind: 'window'
  item: Item
  tone: Tone
  icon: Icon
  /** Drawn before the bar ("5h"); absent, the icon alone leads. */
  label?: string
  /** The label `names on` draws in its place ("context"). */
  caption?: string
  /** What the one-line summary calls it ("5h", "context"). */
  name: string
  percent: number
  level: Level
  /** How much of the window has passed, 0 to 1; absent without a reset time. */
  elapsed?: number
  remaining?: string
  tooltip: string
}

export type ValuePill = {
  kind: 'value'
  item: Item
  tone: Tone
  icon: Icon
  /** Drawn dim before the text ("24h"). */
  label?: string
  /** The label `names on` draws in its place ("input", "24h"); the status has none. */
  caption?: string
  /** What the one-line summary calls it ("input"). */
  name: string
  text: string
  tooltip: string
}

export type Pill = WindowPill | ValuePill

export type BandFacts = {
  now: number
  measure: UsageMeasure | null
  /** The transcript count; null while none ran. */
  tokens: TokenTotals | null
  /** turn.complete's sums, drawn with "~" while `tokens` is null. */
  fallback: TokenTotals
  /** Every session's last 24 hours; null while none was counted. */
  day: DayCost | null
  /** No 5h / 1w pills, nor the note that they come later. */
  isOffSubscription: boolean
  /** The last prompt; null while none started. */
  prompt: PromptRun | null
  activity: Activity
  waiting: Waiting | null
  background: Background
}

export const ZERO_TOTALS: TokenTotals = {
  uncached: 0,
  cacheWrite: 0,
  cacheRead: 0,
  output: 0,
  requests: 0,
}

/** 950, 15.6k, 954.2k, 1.25M. */
export function formatCount(n: number): string {
  if (n < 1000) {
    return String(Math.round(n))
  }
  const thousands = Math.round(n / 100) / 10
  if (thousands < 1000) {
    return `${thousands.toFixed(1)}k`
  }
  return `${(n / 1_000_000).toFixed(2)}M`
}

/** 2h 40m, 1d 7h, 12m. */
export function formatRemaining(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000))
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const rest = minutes % 60
  if (days > 0) {
    return `${days}d ${hours}h`
  }
  if (hours > 0) {
    return `${hours}h ${rest}m`
  }
  return `${rest}m`
}

/** 45s, 1m 12s, 1h 3m. */
export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  if (seconds < 60) {
    return `${seconds}s`
  }
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) {
    return `${minutes}m ${seconds % 60}s`
  }
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

export function levelOf(percent: number): Level {
  if (percent >= 90) {
    return 'high'
  }
  return percent >= 70 ? 'warn' : 'ok'
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n))

function windowPill(
  limit: UsageWindow,
  look: { item: Item; tone: Tone; icon: Icon; label: string; title: string; lengthMs: number },
  now: number,
): WindowPill {
  const percent = Math.round(limit.percentUsed)
  const resetsAt = limit.resetsAt === undefined ? Number.NaN : Date.parse(limit.resetsAt)
  const lines = [look.title, `Used: ${percent}%`]
  const pill: WindowPill = {
    kind: 'window',
    item: look.item,
    tone: look.tone,
    icon: look.icon,
    label: look.label,
    name: look.label,
    percent,
    level: levelOf(percent),
    tooltip: '',
  }
  if (!Number.isNaN(resetsAt)) {
    const left = Math.max(0, resetsAt - now)
    pill.elapsed = clamp01(1 - left / look.lengthMs)
    pill.remaining = formatRemaining(left)
    lines.push(`Resets in: ${pill.remaining}`)
    lines.push(`Window passed: ${Math.round(pill.elapsed * 100)}%`)
  }
  pill.tooltip = lines.join('\n')
  return pill
}

function contextLine(measure: UsageMeasure | null): string | undefined {
  if (measure?.contextPercent === undefined) {
    return undefined
  }
  const fill =
    measure.contextTokens !== undefined && measure.contextWindow !== undefined
      ? ` (${formatCount(measure.contextTokens)} / ${formatCount(measure.contextWindow)})`
      : ''
  return `Context: ${measure.contextPercent}%${fill}`
}

/**
 * The last prompt's cost: the session's cost since its turn started, live
 * while it runs, then what it came to when it ended.
 */
function promptPill(facts: BandFacts): Pill | undefined {
  const run = facts.prompt
  const chatUsd = facts.measure?.costUsd
  if (run === null || chatUsd === undefined) {
    return undefined
  }
  const isRunning = run.durationMs === undefined
  const usd = `$${(isRunning ? Math.max(0, chatUsd - run.startUsd) : (run.usd ?? 0)).toFixed(2)}`
  const lines = [isRunning ? `This prompt (running): ${usd}` : `Last prompt: ${usd}`]
  if (!isRunning && run.tokens !== undefined) {
    const { uncached, cacheWrite, cacheRead, output } = run.tokens
    lines.push(
      `↑ input ${formatCount(uncached + cacheWrite)}` +
        ` (uncached ${formatCount(uncached)}, cache write ${formatCount(cacheWrite)})`,
      `↓ output ${formatCount(output)}`,
      `≡ cache ${formatCount(cacheRead)}`,
    )
  }
  lines.push(`Took: ${formatDuration(run.durationMs ?? facts.now - run.startedAt)}`)
  lines.push('At API list prices')
  return {
    kind: 'value',
    item: 'prompt',
    tone: 'prompt',
    icon: 'prompt',
    name: 'this prompt',
    caption: 'this prompt',
    text: usd,
    tooltip: lines.join('\n'),
  }
}

/** What the chat is doing right now. */
function statusPill(facts: BandFacts): Pill {
  const { key, detail } = statusOf(facts.activity, facts.waiting, facts.background)
  const { text, mood } = STATUS[key]
  return {
    kind: 'value',
    item: 'status',
    tone: mood,
    icon: mood,
    name: 'status:',
    text,
    tooltip: detail === undefined ? `Status: ${text}` : `Status: ${text}\n${detail}`,
  }
}

/** The pills to draw, in their groups: [status] [5h 1w] [in out cache] [prompt, chat, 24h, context]. */
export function buildGroups(facts: BandFacts): Pill[][] {
  const limits: Pill[] = []
  const windows = facts.isOffSubscription ? [] : (facts.measure?.rateLimits ?? [])
  const five = windows.find(limit => limit.kind === 'five_hour')
  const seven = windows.find(limit => limit.kind === 'seven_day')
  if (five) {
    limits.push(
      windowPill(
        five,
        {
          item: '5h',
          tone: 'five',
          icon: 'gauge',
          label: '5h',
          title: '5-hour usage window',
          lengthMs: FIVE_HOURS_MS,
        },
        facts.now,
      ),
    )
  }
  if (seven) {
    limits.push(
      windowPill(
        seven,
        {
          item: '1w',
          tone: 'seven',
          icon: 'calendar',
          label: '1w',
          title: 'Weekly usage window',
          lengthMs: SEVEN_DAYS_MS,
        },
        facts.now,
      ),
    )
  }

  const tokens: Pill[] = []
  const isEstimate = facts.tokens === null
  const sums = facts.tokens ?? facts.fallback
  if (!isEstimate || sums.requests > 0) {
    const mark = isEstimate ? '~' : ''
    const input = sums.uncached + sums.cacheWrite
    const common = [
      isEstimate ? `Turns: ${sums.requests}` : `Requests: ${sums.requests}`,
      contextLine(facts.measure),
      isEstimate ? '~ Estimate: the transcripts could not be counted, so the turn totals were summed' : undefined,
    ].filter(line => line !== undefined)
    tokens.push({
      kind: 'value',
      item: 'input',
      tone: 'input',
      icon: 'up',
      name: 'input',
      caption: 'input',
      text: mark + formatCount(input),
      tooltip: [
        `Input tokens: ${mark}${formatCount(input)}`,
        `  uncached: ${formatCount(sums.uncached)}`,
        `  written to the cache: ${formatCount(sums.cacheWrite)}`,
        ...common,
      ].join('\n'),
    })
    tokens.push({
      kind: 'value',
      item: 'output',
      tone: 'output',
      icon: 'down',
      name: 'output',
      caption: 'output',
      text: mark + formatCount(sums.output),
      tooltip: [`Output tokens: ${mark}${formatCount(sums.output)}`, ...common].join('\n'),
    })
    tokens.push({
      kind: 'value',
      item: 'cache',
      tone: 'cache',
      icon: 'layers',
      name: 'cache',
      caption: 'cache',
      text: mark + formatCount(sums.cacheRead),
      tooltip: [`Read from the cache: ${mark}${formatCount(sums.cacheRead)}`, ...common].join(
        '\n',
      ),
    })
  }

  const cost: Pill[] = []
  const prompt = promptPill(facts)
  if (prompt !== undefined) {
    cost.push(prompt)
  }
  if (facts.measure?.costUsd !== undefined) {
    const usd = `$${facts.measure.costUsd.toFixed(2)}`
    cost.push({
      kind: 'value',
      item: 'chat',
      tone: 'cost',
      icon: 'dollar',
      name: 'this chat',
      caption: 'this chat',
      text: usd,
      tooltip: `This chat: ${usd}\nAt API list prices`,
    })
  }
  if (facts.day !== null) {
    const usd = `$${facts.day.costUsd.toFixed(2)}`
    const lines = [
      `Last 24 hours: ${usd}`,
      'Every Claude Code session on this computer',
      `Requests: ${facts.day.requests}`,
      'At API list prices, estimated',
    ]
    if (facts.day.unknown > 0) {
      lines.push(`${facts.day.unknown} requests of models with no known price, not counted`)
    }
    cost.push({
      kind: 'value',
      item: '24h',
      tone: 'day',
      icon: 'history',
      label: '24h',
      name: '24h',
      caption: '24h',
      text: usd,
      tooltip: lines.join('\n'),
    })
  }

  const measure = facts.measure
  if (measure?.contextPercent !== undefined) {
    const percent = Math.round(measure.contextPercent)
    const lines = [`Context: ${percent}%`]
    if (measure.contextTokens !== undefined && measure.contextWindow !== undefined) {
      lines.push(`${formatCount(measure.contextTokens)} / ${formatCount(measure.contextWindow)} tokens`)
    }
    cost.push({
      kind: 'window',
      item: 'context',
      tone: 'context',
      icon: 'window',
      caption: 'context',
      name: 'context',
      percent,
      level: levelOf(percent),
      tooltip: lines.join('\n'),
    })
  }

  return [[statusPill(facts)], limits, tokens, cost].filter(group => group.length > 0)
}

/** The pills `view` keeps, each named when it asks for names. */
export function applyView(groups: Pill[][], view: View): Pill[][] {
  return groups
    .map(group =>
      group
        .filter(pill => !view.hidden.includes(pill.item))
        .map(pill =>
          view.hasNames && pill.caption !== undefined ? { ...pill, label: pill.caption } : pill,
        ),
    )
    .filter(group => group.length > 0)
}

/** The one line /usage-bands prints. */
export function summaryLine(facts: BandFacts): string {
  const groups = buildGroups(facts)
  const pills = groups.flat()
  const parts: string[] = []
  if (!facts.isOffSubscription && !pills.some(pill => pill.item === '5h' || pill.item === '1w')) {
    parts.push('5h/1w: read after the first model answer')
  }
  for (const pill of pills) {
    if (pill.kind === 'window') {
      parts.push(`${pill.name} ${pill.percent}%${pill.remaining ? ` (${pill.remaining})` : ''}`)
    } else {
      parts.push(`${pill.name} ${pill.text}`)
    }
  }
  return parts.join(' · ')
}

/** What a reader that cannot see the pill hears. */
export function altOf(pill: Pill): string {
  if (pill.kind === 'window') {
    const left = pill.remaining ? `, resets in ${pill.remaining}` : ''
    return `${pill.name} ${pill.percent}%${left}`
  }
  return pill.tooltip.split('\n')[0] ?? pill.text
}

// ---------------------------------------------------------------- desktop SVG

type Colors = { bg: string; fg: string }

const PALETTE: Record<Tone, { light: Colors; dark: Colors }> = {
  working: { light: { bg: '#d9e6ff', fg: '#123c8c' }, dark: { bg: '#16294f', fg: '#a9c6ff' } },
  waiting: { light: { bg: '#ffdf8a', fg: '#5c3a00' }, dark: { bg: '#6b4a00', fg: '#ffe3a1' } },
  done: { light: { bg: '#c9f0d2', fg: '#11512a' }, dark: { bg: '#144526', fg: '#a4edb9' } },
  failed: { light: { bg: '#ffd6d6', fg: '#7f1616' }, dark: { bg: '#521c1c', fg: '#ffb9b9' } },
  idle: { light: { bg: '#e7e7e4', fg: '#44443f' }, dark: { bg: '#363632', fg: '#d2d2cb' } },
  five: { light: { bg: '#d3f4ec', fg: '#0d4d43' }, dark: { bg: '#123b35', fg: '#93e6d3' } },
  seven: { light: { bg: '#e9e0fb', fg: '#44237a' }, dark: { bg: '#2d2347', fg: '#d2bdfa' } },
  input: { light: { bg: '#fbe1dc', fg: '#7d2619' }, dark: { bg: '#43221d', fg: '#f5b2a6' } },
  output: { light: { bg: '#ddf3dd', fg: '#1f5a27' }, dark: { bg: '#1b3a1f', fg: '#a6e2ab' } },
  cache: { light: { bg: '#dde9fb', fg: '#1c3f74' }, dark: { bg: '#1a2d48', fg: '#a8c7f4' } },
  prompt: { light: { bg: '#eaf5cf', fg: '#3d5208' }, dark: { bg: '#2c3712', fg: '#cfe78f' } },
  cost: { light: { bg: '#faefc8', fg: '#6a4c00' }, dark: { bg: '#3f3314', fg: '#f2d27b' } },
  day: { light: { bg: '#fde3cc', fg: '#7a3606' }, dark: { bg: '#432811', fg: '#f7bd86' } },
  context: { light: { bg: '#f8dff0', fg: '#6e1f57' }, dark: { bg: '#3e1f36', fg: '#f2b3de' } },
}

const LEVEL_FILL: Record<Level, { light: string; dark: string }> = {
  ok: { light: '#2a9d57', dark: '#4cc47b' },
  warn: { light: '#c58f06', dark: '#e6bd3c' },
  high: { light: '#d43f3f', dark: '#f06a6a' },
}

const HEIGHT = 22
const PAD = 9
const ICON = 12
const CHAR = 7.25 // advance of a 12px monospace glyph, rounded up
const BAR = 38

const ICONS: Record<Icon, string> = {
  working: '<circle cx="6" cy="6" r="4.8"/><circle class="dot" cx="6" cy="6" r="2.2"/>',
  waiting: '<path d="M1.5 2h9v6.2H6L3.6 10.6V8.2H1.5z"/><path d="M6 3.7v1.6M6 6.7v.1"/>',
  done: '<path d="M1.8 6.4 4.8 9.4 10.4 2.9"/>',
  failed: '<path d="M2.5 2.5l7 7M9.5 2.5l-7 7"/>',
  idle: '<circle cx="6" cy="6" r="4.4"/>',
  gauge: '<path d="M1 9.5a5 5 0 0 1 10 0"/><path d="M6 9.5 8.6 5.6"/><circle class="dot" cx="6" cy="9.5" r="1"/>',
  calendar: '<rect x="1.5" y="2.5" width="9" height="8.5" rx="1.6"/><path d="M1.5 5.6h9M4 1v3M8 1v3"/>',
  hourglass: '<path d="M2.5 1.5h7M2.5 10.5h7M3.6 1.5h4.8L6 6l2.4 4.5H3.6L6 6z"/>',
  up: '<path d="M6 10.5v-9M2.5 5 6 1.5 9.5 5"/>',
  down: '<path d="M6 1.5v9M2.5 7 6 10.5 9.5 7"/>',
  layers: '<path d="M6 1.2 10.8 3.8 6 6.4 1.2 3.8z"/><path d="M1.2 6.4 6 9 10.8 6.4"/><path d="M1.2 8.9 6 11.5 10.8 8.9"/>',
  prompt: '<path d="M2 3 5.5 6 2 9"/><path d="M6.5 9.5h4"/>',
  window: '<rect x="1.5" y="1.5" width="9" height="9" rx="1.6"/><path d="M1.5 6h9M6 6v4.5"/>',
  history:
    '<path d="M1.8 6a4.2 4.2 0 1 0 1.25-3"/><path d="M1.5 1.6v2.3h2.3"/><path d="M6 3.6V6l1.7 1.1"/>',
  dollar:
    '<circle cx="6" cy="6" r="5.2"/><path class="thin" d="M7.8 4.3c-.3-.6-1-.9-1.8-.9-1 0-1.8.5-1.8 1.3 0 1.8 3.7.9 3.7 2.8 0 .8-.8 1.4-1.9 1.4-.8 0-1.5-.4-1.9-1M6 2.3v7.4"/>',
}

const escapeXml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const round = (n: number) => Math.round(n * 100) / 100

function css(tone: Tone): string {
  const { light, dark } = PALETTE[tone]
  const rules = (c: Colors, level: (l: Level) => string) =>
    `text{fill:${c.fg}}.bg{fill:${c.bg}}.ic{stroke:${c.fg}}.dot{fill:${c.fg}}` +
    `.ln{stroke:${c.fg}}.halo{stroke:${c.bg}}.tr{fill:${c.fg}}` +
    `.ok{fill:${level('ok')}}.warn{fill:${level('warn')}}.high{fill:${level('high')}}`
  return (
    'text{font-family:ui-monospace,SFMono-Regular,"SF Mono",Menlo,Consolas,monospace;font-size:12px}' +
    '.ic{fill:none;stroke-width:1.4;stroke-linecap:round;stroke-linejoin:round}' +
    '.ic .thin{stroke-width:1.1}.dot{stroke:none}' +
    '.dv{stroke-width:1;opacity:.35}.tk{stroke-width:1.6;stroke-linecap:round}' +
    '.halo{stroke-width:3.6;stroke-linecap:round}.tr{opacity:.18}' +
    '.lb{font-weight:600;opacity:.8}.b{font-weight:700}' +
    rules(light, l => LEVEL_FILL[l].light) +
    `@media (prefers-color-scheme: dark){${rules(dark, l => LEVEL_FILL[l].dark)}}`
  )
}

export type SvgPill = { source: string; width: number; height: number; alt: string }

/** One pill as a standalone SVG document; its <title> is the tooltip. */
export function svgPill(pill: Pill): SvgPill {
  const parts: string[] = []
  const mid = HEIGHT / 2
  let x = PAD
  const icon = (name: Icon) => {
    parts.push(`<g class="ic" transform="translate(${round(x)} ${(HEIGHT - ICON) / 2})">${ICONS[name]}</g>`)
    x += ICON
  }
  const text = (value: string, cls?: string) => {
    const attr = cls ? ` class="${cls}"` : ''
    parts.push(
      `<text${attr} x="${round(x)}" y="${mid + 0.5}" dominant-baseline="central">${escapeXml(value)}</text>`,
    )
    x += value.length * CHAR
  }

  icon(pill.icon)
  x += 5
  if (pill.kind === 'window') {
    if (pill.label !== undefined) {
      text(pill.label, 'lb')
      x += 6
    }
    const top = mid - 2.5
    parts.push(`<rect class="tr" x="${round(x)}" y="${top}" width="${BAR}" height="5" rx="2.5"/>`)
    if (pill.percent > 0) {
      const fill = Math.max(2.5, BAR * clamp01(pill.percent / 100))
      parts.push(
        `<rect class="${pill.level}" x="${round(x)}" y="${top}" width="${round(fill)}" height="5" rx="2.5"/>`,
      )
    }
    if (pill.elapsed !== undefined) {
      const tick = round(x + BAR * pill.elapsed)
      const line = `x1="${tick}" y1="${mid - 6}" x2="${tick}" y2="${mid + 6}"`
      parts.push(`<line class="halo" ${line}/><line class="ln tk" ${line}/>`)
    }
    x += BAR + 6
    text(`${pill.percent}%`, 'b')
    if (pill.remaining !== undefined) {
      x += 7
      parts.push(`<line class="ln dv" x1="${round(x)}" y1="6" x2="${round(x)}" y2="${HEIGHT - 6}"/>`)
      x += 7
      icon('hourglass')
      x += 4
      text(pill.remaining)
    }
  } else if (pill.label !== undefined) {
    // One text element, so the gap stays 6px whatever the font's real advance.
    parts.push(
      `<text x="${round(x)}" y="${mid + 0.5}" dominant-baseline="central">` +
        `<tspan class="lb">${escapeXml(pill.label)}</tspan>` +
        `<tspan class="b" dx="6">${escapeXml(pill.text)}</tspan></text>`,
    )
    x += (pill.label.length + pill.text.length) * CHAR + 6
  } else {
    text(pill.text, 'b')
  }

  const width = Math.ceil(x + PAD)
  const source =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${HEIGHT}" viewBox="0 0 ${width} ${HEIGHT}">` +
    `<style>${css(pill.tone)}</style>` +
    `<g><title>${escapeXml(pill.tooltip)}</title>` +
    `<rect class="bg" width="${width}" height="${HEIGHT}" rx="${HEIGHT / 2}"/>` +
    `${parts.join('')}</g></svg>`
  return { source, width, height: HEIGHT, alt: altOf(pill) }
}

// ------------------------------------------------------------- terminal text

export type TermSegment = { text: string; color?: string; bold?: boolean; dimColor?: boolean }

const TERM_TONE: Record<Tone, string> = {
  working: '#5b8def',
  waiting: '#e6a700',
  done: '#3fa34d',
  failed: '#e5484d',
  idle: '#8c8c86',
  five: '#14a38b',
  seven: '#9b6be8',
  input: '#e0705e',
  output: '#3fa34d',
  cache: '#4a8be8',
  prompt: '#7fae1c',
  cost: '#d4a017',
  day: '#e08a3c',
  context: '#d0569f',
}

const TERM_LEVEL: Record<Level, string> = { ok: '#3fa34d', warn: '#d4a017', high: '#e5484d' }

const TERM_ICON: Record<Icon, string> = {
  working: '●',
  waiting: '◆',
  done: '✓',
  failed: '✗',
  idle: '○',
  gauge: '◔',
  calendar: '▦',
  hourglass: '◷',
  up: '↑',
  down: '↓',
  layers: '≡',
  dollar: '',
  history: '↺',
  window: '◫',
  prompt: '›',
}

const TERM_BAR = 10

/** One pill as colored text: "◔ 5h ██│░░░░░░░ 20% · ◷ 2h 40m". */
export function terminalPill(pill: Pill): TermSegment[] {
  const color = TERM_TONE[pill.tone]
  const icon = TERM_ICON[pill.icon]
  const lead = icon ? `${icon} ` : ''
  if (pill.kind === 'value') {
    const label = pill.label === undefined ? [] : [{ text: `${lead}${pill.label} `, color }]
    return [...label, { text: (pill.label === undefined ? lead : '') + pill.text, color, bold: true }]
  }

  const head = pill.label === undefined ? lead : `${lead}${pill.label} `
  const segments: TermSegment[] = [{ text: head, color }]
  const filled = pill.percent > 0 ? Math.max(1, Math.round((pill.percent / 100) * TERM_BAR)) : 0
  const tick =
    pill.elapsed === undefined ? -1 : Math.min(TERM_BAR - 1, Math.floor(pill.elapsed * TERM_BAR))
  for (let cell = 0; cell < TERM_BAR; cell += 1) {
    const next: TermSegment =
      cell === tick
        ? { text: '│', color, bold: true }
        : cell < Math.min(filled, TERM_BAR)
          ? { text: '█', color: TERM_LEVEL[pill.level] }
          : { text: '░', dimColor: true }
    const last = segments[segments.length - 1]
    if (
      last !== undefined &&
      segments.length > 1 &&
      last.color === next.color &&
      last.bold === next.bold &&
      last.dimColor === next.dimColor
    ) {
      last.text += next.text
    } else {
      segments.push(next)
    }
  }
  segments.push({ text: ` ${pill.percent}%`, color, bold: true })
  if (pill.remaining !== undefined) {
    segments.push({ text: ` · ${TERM_ICON.hourglass} ${pill.remaining}`, color })
  }
  return segments
}
