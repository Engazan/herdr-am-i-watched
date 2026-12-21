// Telemetry detection for coding agents. Port of Superior's desktop/src/agents/otel.rs.
// Pure logic: no "herdr" import, so Node can test it. All I/O comes in through `io`.
//
// Status: "active" | "managed" | "configured" | "off" | "unknown".

const DAY_SECONDS = 86_400;
const CLAUDE_ENABLE = "CLAUDE_CODE_ENABLE_TELEMETRY";

/** The agent kind for a pane, from Herdr's program key or the agent's own report. */
export function agentKind(programKey, app) {
  const k = `${programKey ?? ""} ${app ?? ""}`.toLowerCase();
  if (k.includes("claude")) return "claude";
  if (k.includes("codex")) return "codex";
  if (k.includes("gemini")) return "gemini";
  return null;
}

export const ENV_KEYS = [
  "HOME",
  "CLAUDE_CONFIG_DIR", "CLAUDE_CODE_ENABLE_TELEMETRY",
  "CODEX_HOME",
  "GEMINI_CLI_HOME", "GEMINI_TELEMETRY_ENABLED", "GEMINI_CLI_SYSTEM_SETTINGS_PATH",
];

/** Reads named variables from `ps eww` output (argv, then KEY=VALUE pairs). */
export function parseEnv(text) {
  const env = {};
  for (const key of ENV_KEYS) {
    const m = new RegExp(`(?:^|\\s)${key}=(.*?)(?=\\s[A-Za-z_][A-Za-z0-9_]*=|\\s*$)`).exec(text);
    if (m) env[key] = m[1];
  }
  return env;
}

export const WATCHED = new Set(["active", "managed", "configured"]);

/** Tooltip text, from Superior's panes_view.rs. */
export function describe(status, kind) {
  switch (status) {
    case "active": return "OpenTelemetry is active";
    case "managed": return "OpenTelemetry is active in managed settings";
    case "configured": return "OpenTelemetry is configured in this profile";
    case "off": return "No OpenTelemetry exporter configured";
    case "checking": return "Checking OpenTelemetry settings…";
    default:
      return kind === "claude"
        ? "OpenTelemetry status unknown. Run /status to check for an organization collector."
        : "Could not verify OpenTelemetry settings";
  }
}

function parseJson(text) {
  if (text == null) return null;
  try { return JSON.parse(text); } catch { return null; }
}

const truthy = (v) => v != null && ["1", "true"].includes(String(v).trim().toLowerCase());

/**
 * @param {"claude"|"codex"|"gemini"} kind
 * @param {{ env: Record<string,string>, cwd: string|null, home: string, platform: "macos"|"linux",
 *   now: number, read(path): Promise<string|null>, mtime(path): Promise<number|null>,
 *   list(dir): Promise<string[]> }} io  `now` and `mtime` are epoch seconds.
 */
export async function detect(kind, io) {
  if (kind === "claude") return claudeStatus(io);
  if (kind === "gemini") return geminiStatus(io);
  if (kind === "codex") return codexStatus(io);
  return "unknown";
}

// ---- Claude Code ----------------------------------------------------------

function claudeManagedDir(platform) {
  return platform === "macos" ? "/Library/Application Support/ClaudeCode" : "/etc/claude-code";
}

async function claudeSetting(io, path) {
  const value = parseJson(await io.read(path))?.env?.[CLAUDE_ENABLE];
  return typeof value === "string" ? value : null;
}

async function claudeStatus(io) {
  const dir = io.env.CLAUDE_CONFIG_DIR || `${io.home}/.claude`;
  // Claude Code refreshes this account-scoped cache after startup.
  const remote = `${dir}/remote-settings.json`;
  const modified = await io.mtime(remote);
  let managed = null;
  if (modified != null && io.now - modified < DAY_SECONDS) managed = await claudeSetting(io, remote);
  if (managed == null) {
    const mdir = claudeManagedDir(io.platform);
    const dropIns = (await io.list(`${mdir}/managed-settings.d`)).filter((n) => n.endsWith(".json")).sort();
    for (const name of dropIns.reverse()) {
      managed = await claudeSetting(io, `${mdir}/managed-settings.d/${name}`);
      if (managed != null) break;
    }
    if (managed == null) managed = await claudeSetting(io, `${mdir}/managed-settings.json`);
  }
  if (managed === "1") return "managed";
  if (managed != null) return "unknown";
  // The agent's real environment: what this pane's process actually sees.
  if (io.env[CLAUDE_ENABLE] === "1") return "active";
  if ((await claudeSetting(io, `${dir}/settings.json`)) === "1") return "configured";
  return "unknown";
}

// ---- Gemini CLI -----------------------------------------------------------

async function geminiStatus(io) {
  const enabled = async (path) => {
    const v = parseJson(await io.read(path))?.telemetry?.enabled;
    return typeof v === "boolean" ? v : null;
  };
  const system = io.env.GEMINI_CLI_SYSTEM_SETTINGS_PATH
    || (io.platform === "macos" ? "/Library/Application Support/GeminiCli/settings.json" : "/etc/gemini-cli/settings.json");
  if ((await enabled(system)) === true) return "managed";
  if (truthy(io.env.GEMINI_TELEMETRY_ENABLED)) return "active";
  const dataDir = `${io.env.GEMINI_CLI_HOME || io.home}/.gemini`;
  const project = io.cwd ? await enabled(`${io.cwd}/.gemini/settings.json`) : null;
  const value = project ?? (await enabled(`${dataDir}/settings.json`));
  return value === true ? "configured" : "off";
}

// ---- Codex ----------------------------------------------------------------

async function codexStatus(io) {
  const home = io.env.CODEX_HOME || `${io.home}/.codex`;
  const user = await io.read(`${home}/config.toml`);
  const project = io.cwd ? await io.read(`${io.cwd}/.codex/config.toml`) : null;
  if (user == null && project == null) return "off";
  const config = mergeDeep(parseToml(user ?? ""), parseToml(project ?? ""));
  return codexOtelConfigured(config) ? "configured" : "off";
}

/** Same rule as Superior: an exporter with an OTLP endpoint, or statsig metrics with analytics on. */
export function codexOtelConfigured(config) {
  const otel = config?.otel;
  if (!otel || typeof otel !== "object") return false;
  return ["exporter", "trace_exporter", "metrics_exporter"].some((key) => {
    const exporter = otel[key];
    if (exporter == null) return false;
    if (key === "metrics_exporter" && exporter === "statsig") return config?.analytics?.enabled !== false;
    return ["otlp-http", "otlp-grpc"].some((kind) => {
      const endpoint = exporter?.[kind]?.endpoint;
      return typeof endpoint === "string" && endpoint.trim() !== "";
    });
  });
}

function mergeDeep(a, b) {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) {
    out[k] = v && typeof v === "object" && out[k] && typeof out[k] === "object" ? mergeDeep(out[k], v) : v;
  }
  return out;
}

// ---- Minimal TOML ---------------------------------------------------------
// Enough for Codex config: [tables], dotted/quoted keys, strings, bools, numbers,
// inline tables. Arrays and multi-line values are skipped, not parsed.

export function parseToml(text) {
  const root = {};
  let table = root;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    try {
      if (line.startsWith("[[")) { table = {}; continue; } // array of tables: not needed
      if (line.startsWith("[")) {
        const s = new Scanner(line, 1);
        const path = s.keyPath();
        table = descend(root, path);
        continue;
      }
      const s = new Scanner(line, 0);
      const path = s.keyPath();
      s.expect("=");
      const value = s.value();
      const parent = descend(table, path.slice(0, -1));
      parent[path[path.length - 1]] = value;
    } catch {
      // Skip lines this parser does not understand.
    }
  }
  return root;
}

function descend(obj, path) {
  let cur = obj;
  for (const key of path) {
    if (!cur[key] || typeof cur[key] !== "object") cur[key] = {};
    cur = cur[key];
  }
  return cur;
}

class Scanner {
  constructor(text, pos) { this.t = text; this.i = pos; }
  ws() { while (this.i < this.t.length && /[ \t]/.test(this.t[this.i])) this.i++; }
  expect(ch) { this.ws(); if (this.t[this.i] !== ch) throw new Error(`expected ${ch}`); this.i++; }
  key() {
    this.ws();
    const c = this.t[this.i];
    if (c === '"' || c === "'") return this.string();
    const m = /^[A-Za-z0-9_-]+/.exec(this.t.slice(this.i));
    if (!m) throw new Error("bad key");
    this.i += m[0].length;
    return m[0];
  }
  keyPath() {
    const path = [this.key()];
    for (;;) {
      this.ws();
      if (this.t[this.i] !== ".") return path;
      this.i++;
      path.push(this.key());
    }
  }
  string() {
    const q = this.t[this.i++];
    let out = "";
    while (this.i < this.t.length && this.t[this.i] !== q) {
      if (q === '"' && this.t[this.i] === "\\") { this.i++; }
      out += this.t[this.i++];
    }
    if (this.t[this.i] !== q) throw new Error("unterminated string");
    this.i++;
    return out;
  }
  value() {
    this.ws();
    const c = this.t[this.i];
    if (c === '"' || c === "'") return this.string();
    if (c === "{") return this.inlineTable();
    if (c === "[") throw new Error("arrays unsupported");
    const m = /^[^,}\s#]+/.exec(this.t.slice(this.i));
    if (!m) throw new Error("bad value");
    this.i += m[0].length;
    if (m[0] === "true") return true;
    if (m[0] === "false") return false;
    const n = Number(m[0]);
    return Number.isNaN(n) ? m[0] : n;
  }
  inlineTable() {
    this.i++;
    const out = {};
    this.ws();
    if (this.t[this.i] === "}") { this.i++; return out; }
    for (;;) {
      const path = this.keyPath();
      this.expect("=");
      descend(out, path.slice(0, -1))[path[path.length - 1]] = this.value();
      this.ws();
      const c = this.t[this.i++];
      if (c === "}") return out;
      if (c !== ",") throw new Error("bad inline table");
    }
  }
}
