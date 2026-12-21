// Gathers the facts detect.js needs for one terminal: its foreground process's
// environment and the agent's config files, on the terminal's machine.
import { exec, hc, home, readTextFile } from "herdr";
import { detect, parseEnv } from "./detect.js";

/** "vps/t7" -> { on: "vps", address: "vps/t7" }; "t7" -> { on: null }. */
function machineOf(address) {
  const slash = address.lastIndexOf("/");
  return slash > 0 ? address.slice(0, slash) : null;
}

/**
 * @param {string} terminal  the pane's terminal address
 * @param {"claude"|"codex"|"gemini"} kind
 * @param {string|null} cwd
 * @returns {Promise<{ status: string, pid: number|null }>}
 */
export async function probe(terminal, kind, cwd) {
  const on = machineOf(terminal);
  const got = await hc(["get", terminal, "--json"]);
  if (got.code !== 0) return { status: "unknown", pid: null };
  const info = JSON.parse(got.stdout);
  const pid = info?.foreground?.pid ?? null;
  let env = {};
  if (pid != null) {
    const ps = await exec("ps", ["eww", "-o", "command=", "-p", String(pid)], { on, timeout: 5000 });
    if (ps.code === 0) env = parseEnv(ps.stdout);
  }
  const uname = await exec("uname", ["-s"], { on, timeout: 5000 }).catch(() => null);
  const platform = uname?.stdout?.trim() === "Darwin" ? "macos" : "linux";
  const io = {
    env,
    cwd: info?.foreground?.cwd ?? cwd ?? null,
    home: env.HOME || (on ? "~" : home()),
    platform,
    now: Math.floor(Date.now() / 1000),
    read: (path) => readTextFile(path, { on }).catch(() => null),
    mtime: async (path) => {
      const args = platform === "macos" ? ["-f", "%m", path] : ["-c", "%Y", path];
      const r = await exec("stat", args, { on, timeout: 5000 }).catch(() => null);
      const n = r?.code === 0 ? Number(r.stdout.trim()) : NaN;
      return Number.isFinite(n) ? n : null;
    },
    list: async (dir) => {
      const r = await exec("ls", ["-1", dir], { on, timeout: 5000 }).catch(() => null);
      return r?.code === 0 ? r.stdout.split("\n").filter(Boolean) : [];
    },
  };
  return { status: await detect(kind, io), pid };
}
