# Am I watched

A telemetry indicator for agent panes. Each agent pane header shows an incognito
icon at its right end. The icon is red when the agent in that pane sends
telemetry through OpenTelemetry (OTel). It is gray when no exporter is found or
the status is unknown. A plain shell pane shows no icon. It covers Claude Code,
Codex and Gemini CLI.

![Am I watched](preview.png)

## What you see

- The pane header, 32px high, is the shipped `sheet-pane` header, unchanged:
  program icon, name, folder and branch, the agent status (spinner, "Needs you",
  done dot), and the split, zoom and close buttons on hover.
- After the status and before the hover buttons: a 14px incognito glyph
  (`incognito.svg`, a hat over glasses) in a box with 3px padding and 4px corners.
- Colors come from the theme: `theme().ansi1` (red) when watched, the header's
  `dim` text color when not. While the first check runs, the icon is at 50% opacity.
- Hover the icon for half a second to see a tooltip:
  - "OpenTelemetry is active": the agent's process has telemetry turned on.
  - "OpenTelemetry is active in managed settings": the organization's managed settings turn it on.
  - "OpenTelemetry is configured in this profile": the agent's own config turns it on.
  - "No OpenTelemetry exporter configured": nothing found (Codex, Gemini).
  - "OpenTelemetry status unknown. Run /status to check for an organization collector." (Claude Code)
  - "Could not verify OpenTelemetry settings" (other failures).
  - "Checking OpenTelemetry settings…" before the first result.

## How it behaves

- The icon shows only for agents Herdr knows as Claude Code, Codex or Gemini CLI
  (from `program.key` or the agent's reported `app`). Other agents, shells and
  mod panes show the plain header.
- Every 3 seconds the header checks whether its pane's agent changed. A new
  agent is checked at once. The same agent is checked again every 30 seconds,
  so a config change shows within half a minute.
- Agent status (working, blocked, done, idle) does not change the icon; the
  header shows status as `sheet-pane` does.
- The icon has no click action.

## Built from

- `mods/am-i-watched/main.js`: a `View` copied from the shipped `sheet-pane`
  header, plus `indicator()`. Uses `panes()`, `props().pane`, `theme()`, `run()`,
  `checking()`. Timer: `cx.timer.every(3000, …)`; checks run in `cx.spawn`.
- `mods/am-i-watched/probe.js`: for one terminal, on its machine:
  `hc get <terminal> --json` for `foreground.pid` and `foreground.cwd`;
  `exec("ps", ["eww", "-o", "command=", "-p", pid])` for the process environment;
  `exec("uname", ["-s"])`; `exec("stat", …)` for a file's modified time;
  `exec("ls", ["-1", dir])`; `readTextFile(path, { on })`.
- `mods/am-i-watched/detect.js`: pure rules, no `herdr` import. A port of
  Superior's `desktop/src/agents/otel.rs`:
  - Claude Code: config dir is `CLAUDE_CONFIG_DIR` or `~/.claude`.
    `env.CLAUDE_CODE_ENABLE_TELEMETRY` is read from `<dir>/remote-settings.json`
    (only if changed in the last 24 h), else the last `managed-settings.d/*.json`
    that sets it, else `managed-settings.json` (macOS:
    `/Library/Application Support/ClaudeCode`, Linux: `/etc/claude-code`).
    `"1"` → managed; any other value → unknown. Then the process env `"1"` → active.
    Then `<dir>/settings.json` `"1"` → configured. Else unknown.
  - Gemini CLI: system settings (`GEMINI_CLI_SYSTEM_SETTINGS_PATH`, or
    `/Library/Application Support/GeminiCli/settings.json`, `/etc/gemini-cli/settings.json`)
    `telemetry.enabled: true` → managed; env `GEMINI_TELEMETRY_ENABLED` 1/true → active;
    `<cwd>/.gemini/settings.json`, else `<GEMINI_CLI_HOME or ~>/.gemini/settings.json`
    `true` → configured; else off.
  - Codex: `<CODEX_HOME or ~/.codex>/config.toml`, with `<cwd>/.codex/config.toml`
    on top. `otel.exporter`, `otel.trace_exporter` or `otel.metrics_exporter` with
    `otlp-http`/`otlp-grpc` and a non-empty `endpoint` → configured;
    `metrics_exporter = "statsig"` unless `analytics.enabled = false` → configured; else off.
    A small TOML reader in the same file handles tables, dotted and quoted keys,
    strings, booleans, numbers and inline tables.
- `mods/am-i-watched/incognito.svg`: 24×24, `stroke="currentColor"`, drawn with `svg()` so it takes the color.
- The layout: the tab block's `pane.header.content.mod` is `am-i-watched`
  in place of `sheet-pane` (`"height": 32, "program_background": true` unchanged).

## Watch out

- **The mod alone shows nothing.** It is a pane header. Set it in the layout:
  clone a shipped layout first (`layout.clone {name: "main", as: "main-watched"}`),
  then change its `"mod": "sheet-pane"` header to `"mod": "am-i-watched"`.
  Shipped layouts are reset on start, so do not edit them in place.
- **What it touches on your machine.** It runs programs (`hc`, `ps`, `stat`,
  `ls`, `uname`) and reads files outside its folder: `~/.claude`, `~/.codex`,
  `~/.gemini`, the project's `.codex` and `.gemini` folders, and the managed
  settings folders above. It reads only the environment variables it needs from
  `ps` output. It does not use the network and writes no files.
- The header copies `sheet-pane` from Herdr 0.1.21. Later changes to the shipped
  header do not reach this copy.
- `exec` has no stdin, so Codex's effective config (`codex app-server`) is not
  read; profiles and `-c` overrides on the command line are missed.
- A collector that the organization sets on the server for Claude Code cannot
  be seen locally; that case stays gray with the `/status` hint.
- `ps eww` output splits on spaces: a variable whose value contains ` NAME=` is
  cut there.
- Remote panes (`machine/t7`) run the checks on that machine through `on`.
- Guard side effects with `checking()`: `herdr-app check` runs `init()` for real.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/am-i-watched` passes.
- A plain shell pane has no icon.
- `claude` in a pane with no telemetry settings shows a gray icon with the `/status` tooltip.
- `env CLAUDE_CODE_ENABLE_TELEMETRY=1 claude` in a new pane shows a red icon within a few seconds,
  tooltip "OpenTelemetry is active".
- A Codex config with `[otel.exporter."otlp-http"]` and `endpoint = "https://…"` shows red.
- `node --test tests/*.test.mjs` passes (rules in `detect.js`).
