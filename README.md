# am-i-watched

A Herdr mod that tells you if an agent session sends telemetry. An incognito icon at the right end of each agent pane header shows the OpenTelemetry (OTel) status of Claude Code, Codex and Gemini CLI.

![Am I watched](preview.png)

| Telemetry off | Telemetry on |
|:---:|:---:|
| <img src="docs/icon-off.png" width="56" alt="Gray incognito icon: telemetry off"> | <img src="docs/icon-on.png" width="56" alt="Red incognito icon: telemetry on"> |
| No exporter found, or the status is unknown | The agent sends OpenTelemetry |

- **Red:** the agent sends OpenTelemetry (process env, managed settings or profile config).
- **Gray:** no exporter found, or the status is unknown. Hover the icon to see why.
- **No icon:** the pane has no agent (a plain shell).

Supported agents: Claude Code, Codex, Gemini CLI. `RECIPE.md` has the full description.

## Install

Ask your agent in Herdr:

> Add the Herdr mod from https://github.com/<owner>/herdr-am-i-watched

The agent copies `mods/am-i-watched/` to `~/.config/herdr-app/mods/` and runs `herdr-app check`.

The mod is a pane header, so you must also select it in a layout:

```sh
herdr-app do layout.clone --name main --as main-watched
```

In `~/.config/herdr-app/layouts/main-watched.json`, change the pane header `"mod": "sheet-pane"` to `"mod": "am-i-watched"`.

**What the mod does on your machine:** it runs `hc`, `ps`, `stat`, `ls` and `uname`. It reads agent config files (`~/.claude`, `~/.codex`, `~/.gemini`, managed settings). It does not use the network and writes no files.

## Development

```sh
./scripts/install.sh          # copy the mod into ~/.config/herdr-app/mods and run herdr-app check
node --test tests/*.test.mjs  # rules in detect.js
```

## Files

```
mods/am-i-watched/   the mod (what Herdr installs)
RECIPE.md            the brief to build the mod from scratch
preview.png          screenshot for herdr.dev/mods
docs/                icon samples for this README
tests/, scripts/     development only
```
