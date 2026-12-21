// Ported from Superior's otel.rs tests, plus process-env cases.
import { test } from "node:test";
import assert from "node:assert/strict";
import { detect, agentKind, codexOtelConfigured, parseToml } from "../mods/am-i-watched/detect.js";

const ON_CLAUDE = '{"env":{"CLAUDE_CODE_ENABLE_TELEMETRY":"1"}}';
const OFF_CLAUDE = '{"env":{"CLAUDE_CODE_ENABLE_TELEMETRY":"0"}}';
const NOW = 2_000_000_000;

/** An in-memory machine: files { path: text }, mtimes { path: seconds }. */
function io({ files = {}, mtimes = {}, env = {}, cwd = "/proj", platform = "macos" } = {}) {
  return {
    env, cwd, platform, home: "/home/u", now: NOW,
    read: async (p) => files[p] ?? null,
    mtime: async (p) => mtimes[p] ?? (p in files ? NOW - 10 : null),
    list: async (dir) => Object.keys(files).filter((p) => p.startsWith(dir + "/")).map((p) => p.slice(dir.length + 1)),
  };
}

const M = "/Library/Application Support/ClaudeCode";

test("agentKind maps program keys and agent reports", () => {
  assert.equal(agentKind("claude", "claude-code"), "claude");
  assert.equal(agentKind("agent", "codex"), "codex");
  assert.equal(agentKind("gemini", null), "gemini");
  assert.equal(agentKind("shell", null), null);
});

test("claude: profile cache and managed file precedence", async () => {
  const files = { "/home/u/.claude/settings.json": OFF_CLAUDE };
  assert.equal(await detect("claude", io({ files })), "unknown");
  files[`${M}/managed-settings.json`] = ON_CLAUDE;
  assert.equal(await detect("claude", io({ files })), "managed");
  files[`${M}/managed-settings.d/10-otel.json`] = OFF_CLAUDE;
  assert.equal(await detect("claude", io({ files })), "unknown");
  files["/home/u/.claude/remote-settings.json"] = ON_CLAUDE;
  assert.equal(await detect("claude", io({ files })), "managed");
});

test("claude: a stale remote cache is ignored", async () => {
  const remote = "/home/u/.claude/remote-settings.json";
  const files = { [remote]: ON_CLAUDE };
  assert.equal(await detect("claude", io({ files, mtimes: { [remote]: NOW - 90_000 } })), "unknown");
});

test("claude: process env and profile settings", async () => {
  assert.equal(await detect("claude", io({ env: { CLAUDE_CODE_ENABLE_TELEMETRY: "1" } })), "active");
  const files = { "/x/cfg/settings.json": ON_CLAUDE };
  assert.equal(await detect("claude", io({ files, env: { CLAUDE_CONFIG_DIR: "/x/cfg" } })), "configured");
  assert.equal(await detect("claude", io({ files })), "unknown");
});

test("gemini: system, env, project and user settings", async () => {
  const on = '{"telemetry":{"enabled":true}}';
  const off = '{"telemetry":{"enabled":false}}';
  const files = {};
  assert.equal(await detect("gemini", io({ files })), "off");
  files["/home/u/.gemini/settings.json"] = on;
  assert.equal(await detect("gemini", io({ files })), "configured");
  files["/proj/.gemini/settings.json"] = off;
  assert.equal(await detect("gemini", io({ files })), "off");
  assert.equal(await detect("gemini", io({ files, env: { GEMINI_TELEMETRY_ENABLED: "true" } })), "active");
  files["/Library/Application Support/GeminiCli/settings.json"] = on;
  assert.equal(await detect("gemini", io({ files, env: { GEMINI_TELEMETRY_ENABLED: "0" } })), "managed");
});

test("codex: an exporter needs an OTLP endpoint", () => {
  assert.equal(codexOtelConfigured({}), false);
  assert.equal(codexOtelConfigured({ otel: { exporter: "none" } }), false);
  assert.equal(codexOtelConfigured({ otel: { trace_exporter: { "otlp-grpc": { endpoint: "http://localhost:4317" } } } }), true);
  assert.equal(codexOtelConfigured({ otel: { metrics_exporter: "statsig" }, analytics: { enabled: false } }), false);
  assert.equal(codexOtelConfigured({ otel: { metrics_exporter: "statsig" } }), true);
});

test("codex: TOML table and inline-table forms", async () => {
  const table = '[otel.exporter."otlp-http"]\nendpoint = "https://c.example/v1/logs"\n';
  assert.equal(await detect("codex", io({ files: { "/home/u/.codex/config.toml": table } })), "configured");
  const inline = '# comment\nmodel = "x"\n[otel]\nexporter = { otlp-grpc = { endpoint = "http://h:4317", headers = { a = "b" } } }\n';
  assert.equal(await detect("codex", io({ files: { "/c/config.toml": inline }, env: { CODEX_HOME: "/c" } })), "configured");
  const none = '[otel]\nexporter = "none"\nlog_user_prompt = false\n';
  assert.equal(await detect("codex", io({ files: { "/home/u/.codex/config.toml": none } })), "off");
  assert.equal(await detect("codex", io()), "off");
});

test("parseToml skips what it cannot parse", () => {
  const t = parseToml('a = [1, 2]\n[b]\nc = true\nd = \'lit\'\n');
  assert.deepEqual(t, { b: { c: true, d: "lit" } });
});

test("parseEnv reads named variables from ps eww output", async () => {
  const { parseEnv } = await import("../mods/am-i-watched/detect.js");
  const out = "claude --resume COLORTERM=truecolor CLAUDE_CONFIG_DIR=/Users/me/My Claude HOME=/Users/me CLAUDE_CODE_ENABLE_TELEMETRY=1 OLDHOME=/x\n";
  assert.deepEqual(parseEnv(out), { HOME: "/Users/me", CLAUDE_CONFIG_DIR: "/Users/me/My Claude", CLAUDE_CODE_ENABLE_TELEMETRY: "1" });
});
