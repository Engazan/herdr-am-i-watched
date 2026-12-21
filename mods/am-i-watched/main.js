import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, theme, home, checking } from "herdr";
import { agentKind, describe, WATCHED } from "./detect.js";
import { probe } from "./probe.js";

// The pane header from Herdr's shipped `sheet-pane` mod, plus an incognito icon
// that turns red when the pane's agent sends OpenTelemetry.

const TICK_MS = 3000;      // cheap check: did the pane's agent change?
const RECHECK_MS = 30000;  // full re-check of env and config files

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

function programInk(theme, background) {
  const rgb = [1, 3, 5].map(i => parseInt(background.slice(i, i + 2), 16));
  const linear = channel => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  const light = 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
  const black = (light + 0.05) / 0.05;
  const white = 1.05 / (light + 0.05);
  const ink = black >= white ? 0 : 255;
  const mix = weight => "#" + rgb.map(channel =>
    Math.round(channel + (ink - channel) * weight).toString(16).padStart(2, "0")
  ).join("");
  const foreground = mix(1);
  return {
    ...theme, foreground, muted: foreground, dim: mix(0.78), hover: mix(0.12),
    accent: foreground, working: foreground, blocked: foreground, done: foreground,
  };
}

export default class Pane extends View {
  init(_props, cx) {
    this.hovered = false;
    this.watch = { key: null, status: "checking", at: 0, busy: false };
    if (checking()) return;
    cx.timer.every(TICK_MS, (cx) => this.tick(cx));
    this.tick(cx);
  }

  /** The pane this copy draws, and its agent kind (null for a shell or a mod pane). */
  target() {
    const p = panes().find((p) => p.pane === props()?.pane);
    const kind = p?.terminal && p.program?.agent ? agentKind(p.program.key, p.app) : null;
    return { p, kind, key: kind ? `${p.terminal}:${kind}` : null };
  }

  tick(cx) {
    const { p, kind, key } = this.target();
    const w = this.watch;
    if (!key) {
      if (w.key !== null) { this.watch = { key: null, status: "checking", at: 0, busy: false }; cx.notify(); }
      return;
    }
    const changed = key !== w.key;
    if (w.busy || (!changed && Date.now() - w.at < RECHECK_MS)) return;
    if (changed) { w.key = key; w.status = "checking"; cx.notify(); }
    w.busy = true;
    w.at = Date.now();
    cx.spawn(async (cx) => {
      let status = "unknown";
      try { status = (await probe(p.terminal, kind, p.cwd)).status; } catch { /* stays unknown */ }
      // Ignore a result for an agent that is gone by now.
      if (this.watch.key === key) {
        const was = this.watch.status;
        this.watch.status = status;
        if (was !== status) cx.notify();
      }
      this.watch.busy = false;
    });
  }

  indicator(base, t, pane) {
    const { kind } = this.target();
    if (!kind) return null;
    const status = this.watch.status;
    const watched = WATCHED.has(status);
    return div()
      .id(`ph-otel-${pane}`)
      .flex_none()
      .p(3)
      .rounded(4)
      .opacity(status === "checking" ? 0.5 : 1)
      .tooltip(describe(status, kind))
      .child(svg("mods/am-i-watched/incognito.svg").size(14).text_color(watched ? base.ansi1 : t.dim));
  }

  button(t, id, icon, command, args) {
    return div()
      .id(id)
      .p(3)
      .rounded(4)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(command, args);
      })
      .child(svg(`mods/pane/${icon}.svg`).size(14));
  }

  render() {
    const pane = props()?.pane;
    const all = panes();
    const p = all.find(p => p.pane === pane);
    if (!p) return div();
    const base = theme();
    const background = p.program_background;
    const t = background ? programInk(base, background) : base;
    // A program that sets no title leaves the terminal's address ("t16"): that isn't a name.
    const title = p.title && p.title !== p.terminal && !/^t\d+$/.test(p.title) ? p.title : null;
    const name = p.name || ((p.program?.agent || p.program?.shell) && p.program.name) || title || p.program?.name || "terminal";
    const pic = icon(p.program, 14, p.focused ? t.foreground : t.dim);
    const st = p.status;
    const watchIcon = this.indicator(base, t, pane);
    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .px(14)
      .gap(8)
      .items_center()
      .when(!background, el => el.bg(t.background))
      .text_size(12.5)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(pic), (el) => el.child(div().flex_none().opacity(p.focused || background ? 1 : 0.6).child(pic)))
      .child(div().flex_none().truncate().max_w(260).font_medium().text_color(p.focused ? t.foreground : t.muted).child(name))
      .when(p.zoomed, el => el.child(h_flex().id(`ph-zoomed-${pane}`).flex_none().h(20).px(7).gap(5).items_center().rounded(6)
        .bg(t.accent + "24").text_size(11).font_medium().text_color(t.accent).cursor_pointer()
        .hover(s => s.bg(t.accent + "38")).tooltip("Show all panes")
        .on_click((_e, cx) => { cx.stop_propagation(); run("pane.zoom", { pane }); })
        .child(svg("mods/pane/unzoom.svg").size(12))
        .child(`Zoomed · ${all.filter(o => o.tab === p.tab).length} panes`)))
      .child(div().flex_1().truncate().text_color(t.dim).child(p.branch ? `${folder(p.cwd)} · ${p.branch}` : folder(p.cwd)))
      .when(st === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
      .when(st === "blocked", el => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).child("Needs you")))
      .when(st === "done", el => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      .when(Boolean(watchIcon), el => el.child(watchIcon))
      .when(this.hovered, el => el
        .child(this.button(t, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
        .child(this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
        .child(this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
        .child(this.button(t, `ph-x-${pane}`, "close", "pane.close", { pane })));
  }
}
