# usage-band for Claude Code

See what Claude is doing, and your limits, tokens and costs, right above the
Claude Code prompt. A row of small pills shows:

- **what the chat is doing right now**: `Developing`, `Waiting for test results`,
  `Waiting for your approval`, `All done, your turn`, …
- how much of your **5-hour and weekly limits** is used, and when they reset
- what **this prompt**, **this chat** and **the last 24 hours** cost
- how full the **context window** is
- this chat's **input, output and cache tokens**

It works in the terminal and in the desktop app, and every pill can be turned on
or off by itself. The status changes at once; the figures refresh every 30
seconds. Nothing leaves your computer.

![Dark theme](preview-dark.png)

<details>
<summary>Light theme</summary>

![Light theme](preview-light.png)

</details>

## Install

You need two things first:

| | Check it with | If it is missing |
|---|---|---|
| **Claude Code**, a recent version (tested on 2.1.358) | `claude --version` | `claude update` |
| **Python 3.8 or newer** | `python3 --version` (Windows: `python --version`) | <https://www.python.org/downloads/>; on Windows tick "Add python.exe to PATH" |

**1.** Start Claude Code in a terminal and type:

```
/plugin install usage-band --marketplace AlperKutay/claude-usage-band
```

**2.** Answer `y` to add the marketplace, then press Enter to install it for
your user.

**3.** Type `/usage-bands`. It prints a one-line summary, and the band sits
above the prompt. Done.

<details>
<summary>Other ways to install: shell, desktop app, or without the plugin system</summary>

**From a shell**

```
claude plugin install usage-band --marketplace AlperKutay/claude-usage-band
```

**In the desktop app:** click **+** next to the prompt box, then **Plugins**,
**Add marketplace** with `AlperKutay/claude-usage-band`, then **Add plugin**.

**With the setup script**

```
git clone https://github.com/AlperKutay/claude-usage-band.git
cd claude-usage-band
```

Then run `sh setup.sh` on macOS / Linux, or `setup.cmd` on Windows (a
double-click works too), and start a new session. The script copies the mod to
`~/.claude/mods/usage-band` and adds `CLAUDE_CODE_PLUGIN_DIRS` and
`CLAUDE_CODE_ENABLE_FUNCTION_HOOKS` to the `env` block of
`~/.claude/settings.json`, after writing a backup next to it. Nothing else in
that file changes.

Use the plugin **or** the script, not both: remove one before you install the
other.

</details>

## First steps

A fresh install shows the status, the costs and the context:

```
● Developing   › this prompt $0.11   this chat $37.25   ↺ 24h $23.36   ◫ context █████░░░░░ 47%
```

The limits and the tokens start turned off. Try these:

| Type | To |
|------|----|
| `/usage-bands show all` | see every pill |
| `/usage-bands show limits` | add the 5-hour and weekly limits |
| `/usage-bands names off` | make it shorter: icons only |
| `/usage-bands off` | hide the band for this session; `on` brings it back |

Your choice of pills is remembered for later sessions.

## What the chat is doing

The first pill says it in plain words, and its color tells you whether you are
needed:

| Color | Status | Means |
|-------|--------|-------|
| **yellow: your turn to act** | `Waiting for your approval` | Claude asks for a permission, or for a yes to its plan |
| | `Waiting for your answer` | Claude asked you a question |
| **blue: at work** | `Thinking` | reading what came back, or writing the answer |
| | `Planning` | making a plan or a to-do list |
| | `Reading files` | opening or searching files |
| | `Developing` | writing or changing files |
| | `Waiting for test results` | tests run, also when they run in the background |
| | `Checking the code` | a linter or a type check runs |
| | `Building` / `Installing packages` | a build or an install runs |
| | `Working with Git` | a `git` or `gh` command runs |
| | `Running a command` | any other command runs |
| | `Searching the web` / `Using the browser` | looking something up online |
| | `Using a connected tool` | a tool of an MCP server runs |
| | `Subagents working` | other agents work for this chat, also after its own turn ended |
| | `Background task running` | the turn ended, but a command it started still runs, such as a dev server |
| **green: finished** | `All done, your turn` | the turn ended and nothing runs behind it; read the answer |
| **red: stopped** | `Stopped` / `Stopped by an error` / `Request declined` | you pressed Esc, something failed, or the model declined |
| **gray** | `Ready` | nothing was asked yet |

In the desktop app, hover the pill to see the file or the command it is about.
Commands are told apart by their names (`pytest`, `npm test`, …), so an unusual
test script may read as `Running a command`. Turn the pill off with
`/usage-bands hide status`.

## Reading the band

The pills come in five groups, from left to right. Each pill has a name, used
to turn it on and off (see Commands):

| Group | Name | Pill | Shows |
|-------|------|------|-------|
| `status` | `status` | `●` | What the chat is doing, see [above](#what-the-chat-is-doing) |
| `limits` | `5h` | `5h` | 5-hour limit used and the time until it resets. The line on the bar is how much of the 5 hours has passed: a bar ahead of the line means you are using it faster than it refills |
| `limits` | `1w` | `1w` | The same for the weekly limit |
| `tokens` | `input` | `↑` | This chat's input tokens (uncached + written to the cache) |
| `tokens` | `output` | `↓` | This chat's output tokens |
| `tokens` | `cache` | `≡` | This chat's tokens read from the cache |
| `usage` | `prompt` | `>_` | What the last prompt cost: it counts up while the prompt runs and holds its total once it is done, until the next prompt |
| `usage` | `chat` | `$` | This chat's cost |
| `usage` | `24h` | `↺ 24h` | What every Claude Code session on this computer cost in the last 24 hours |
| `context` | `context` | `◫` | How full this chat's context window is |

- **Colors of the bars:** green under 70 %, yellow from 70 %, red from 90 %.
- **Details:** in the desktop app, hover a pill: the input split, the request
  count, the context in tokens (`84.0k / 200.0k`), the last prompt's tokens and
  how long it took ("running" while it still runs), and so on. The terminal has
  no hover; `/usage-bands` prints the same figures in one line.
- **The `5h` / `1w` pills need a Claude subscription** (Pro, Max, Team). With an
  API key, a proxy or a cloud provider (Bedrock, Vertex) they stay hidden.
- **`5h` / `1w` and the context appear after the first model answer** of a
  session; before that there is nothing to show yet.

## Commands

Everything goes through one command, `/usage-bands`:

| Command | Does |
|---------|------|
| `/usage-bands` | refreshes the band now and prints a one-line summary |
| `/usage-bands show <name…>` | turns those pills on; the others stay as they are |
| `/usage-bands hide <name…>` | turns those pills off; the others stay as they are |
| `/usage-bands names on` | writes a name on every pill (the default): `input 15.6k`, `this prompt $0.42`, `this chat $4.32`, `24h $18.10`, `context 42%` |
| `/usage-bands names off` | icons only |
| `/usage-bands off` | hides the whole band for this session |
| `/usage-bands on` | brings it back |

`show` and `hide` take the pills' names (`status`, `5h`, `1w`, `input`, `output`,
`cache`, `prompt`, `chat`, `24h`, `context`) and the group names, which stand
for all their pills: `limits` (5h, 1w), `tokens` (input, output, cache),
`usage` (prompt, chat, 24h), and `all`. Names and groups mix freely on one
line, separated by spaces or commas. Other spellings work too: `7d` or `week`
for 1w, `day` for 24h, `ctx` for context, `cost` for usage.

`show`, `hide` and `names` are remembered for later sessions; `off` lasts for
the session only.

A word the command does not know (`hide tokes`) changes nothing and prints the
list of options, so a typo is harmless.

### Examples

These start from every pill turned on (`/usage-bands show all`).

| I want… | Type |
|---------|------|
| everything | `/usage-bands show all` |
| no token pills | `/usage-bands hide tokens` |
| no weekly limit, no cache, no chat cost | `/usage-bands hide 1w cache chat` |
| only the status | `/usage-bands hide all` then `/usage-bands show status` |
| only the costs | `/usage-bands hide all` then `/usage-bands show usage` |
| only what each prompt costs | `/usage-bands hide all` then `/usage-bands show prompt` |
| costs, context and limits, but no tokens | `/usage-bands hide tokens` (or `/usage-bands show usage context limits` after `hide all`) |
| only the limits and the context | `/usage-bands hide status tokens usage` |
| the 5-hour limit and this prompt's cost | `/usage-bands hide all` then `/usage-bands show 5h prompt` |
| the names written out | `/usage-bands names on` |
| the band out of the way for a while | `/usage-bands off`, later `/usage-bands on` |

`names on` also works as `name on`, `show names on` or `show name on`.
With an API key, `/usage-bands show limits` (or `show 5h`, `show 1w`) only says
that the limits need a subscription.

## Troubleshooting

| What you see | What to do |
|--------------|------------|
| `/usage-bands` is an unknown command | Start a new session. Still unknown: run `claude update`, then check that `claude plugin list` shows `usage-band` as enabled |
| No `5h` / `1w` pills | They start turned off: `/usage-bands show limits`. They appear after the first answer, and only on a subscription: with an API key, a proxy or a cloud provider they never show |
| Token pills start with `~`, and there is no `24h` pill | Python was not found. Install Python 3 (see [Install](#install)), then start a new session |
| The `24h` cost looks too low | A model newer than the price table is not counted; hover the `24h` pill to see how many requests were left out. [Update](#update), or [add its price](#customize) |
| Another pill is missing | It is turned off: `/usage-bands show all`. The `this prompt` pill appears with the first prompt of a session |
| The whole band is gone | `/usage-bands on` |

## Update

```
claude plugin marketplace update claude-usage-band
claude plugin update usage-band@claude-usage-band
```

Then start a new session. With the setup script: `git pull`, and run it again.

## Uninstall

```
claude plugin uninstall usage-band@claude-usage-band
```

With the setup script: `sh setup.sh --uninstall` (macOS / Linux) or
`setup.cmd -Uninstall` (Windows). It leaves
`CLAUDE_CODE_ENABLE_FUNCTION_HOOKS` in `settings.json`, since other mods may
use it.

## Customize

Fork or clone the repository, change what you like, and try it without
installing:

```
claude --plugin-dir ./usage-band
```

| To change | Edit |
|-----------|------|
| model prices, or add a new model | `PRICES` in `usage-band/scripts/usage.py` |
| the pills a fresh install shows | `DEFAULT_VIEW` in `usage-band/hooks/register.tsx` |
| how often it refreshes | `REFRESH_MS` in `usage-band/hooks/register.tsx` |
| the status texts, for example to translate them | `STATUS` in `usage-band/hooks/status.ts` |
| which commands count as tests, builds, … | `COMMANDS` in `usage-band/hooks/status.ts` |
| colors | `PALETTE` (desktop) and `TERM_TONE` (terminal) in `usage-band/hooks/pills.ts` |
| when a bar turns yellow or red | `levelOf` in `usage-band/hooks/pills.ts` |

Run the checks before you open a pull request (on Windows, `python` instead of
`python3`):

```
claude plugin validate ./usage-band
claude plugin test ./usage-band
python3 -m unittest discover -s usage-band/tests
```

## Good to know

- **Costs are estimates at Anthropic's API list prices**, as of 25 December
  2026. On a subscription they show what the same work would cost on the API,
  not what you pay. Cloud providers and proxies may bill differently.
- **The 24 h figure tends to read a little low.** It is counted from the
  transcripts, which leave out small side requests (titles, summaries). It does
  not add the surcharges for fast mode or US-only inference.
- **Your data stays with you.** The mod reads Claude Code's own transcripts
  under `~/.claude/projects` and keeps a small cache of token counts in
  `~/.cache/usage-band.json`. It sends nothing anywhere.
- **Tested on** macOS and Windows 11. Linux should work, but was not tried.

## What is inside

| Path | What it is |
|------|------------|
| `usage-band/` | the mod: `hooks/` (the band), `scripts/usage.py` (token and cost counts), `types/`, `tests/` |
| `.claude-plugin/marketplace.json` | lets `/plugin install` find the mod |
| `setup.sh`, `setup.cmd`, `setup.ps1`, `install.py` | the setup script |

## License

[MIT](LICENSE). This is a community project, not made or endorsed by Anthropic.
