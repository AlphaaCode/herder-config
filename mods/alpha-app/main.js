// A normal Windows program (MobaXterm) in the dock: herdr-dockapp.exe keeps its real window on top of this block.
// props: { id, title, program, class }. `class` is the window class of the program's main window.
// Hiding the dock only hides the window, so SSH sessions keep running.
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { appHome, checking, exec, layout, props, theme, window } from "herdr";
import * as fs from "fs/promises";

const win = p => p.replace(/\//g, "\\");
const find = (node, id) => node?.id === id ? node : (node?.children ?? []).reduce((hit, c) => hit ?? find(c, id), null);

export default class Program extends View {
  init(_props, cx) {
    this.p = props() ?? {};
    this.dir = `${appHome()}/data/app-${this.p.id}`;
    this.bounds = this.size = null;
    this.last = "";
    this.launch = 0;
    this.was = false;
    this.status = {};
    this.problem = null;
    if (checking()) return;
    if (window()?.platform !== "windows") { this.problem = "Programs in the dock work on Windows only."; return; }
    if (!this.p.program) { this.problem = `${this.p.title} was not found on this PC. Put its path in alpha-desk.json, then run the installer again.`; return; }
    cx.timer.every(250, cx => this.publish(cx));
    cx.timer.every(1000, cx => this.readStatus(cx));
  }

  shown() {
    const root = layout();
    return window()?.visible !== false && find(root, "dock")?.hidden !== true && find(root, "dock-stack")?.active === this.p.id;
  }

  async start(cx) {
    await fs.mkdir(this.dir, { recursive: true }).catch(() => {});
    const r = await exec(win(`${appHome()}/mods/alpha-app/bin/herdr-dockapp.exe`), ["start", win(this.dir)], { timeout: 15000 })
      .catch(e => ({ code: 1, stderr: String(e) }));
    this.problem = r.code === 0 ? null : "The helper is not installed. Run install.ps1 again.";
    cx.notify();
  }

  publish(cx) {
    const shown = this.shown(), b = this.bounds, s = this.size;
    if (cx) { // the timer notices opening and closing; size and pointer events only update the place
      if (shown && !this.was) {
        this.launch = Date.now(); // each opening may start the program again if it was closed
        cx.spawn(cx => this.start(cx)); // does nothing when the helper is already there
      }
      this.was = shown;
    }
    if (!this.launch) return; // never opened
    // A resize moves the block too: until the pointer moves and says where, keep the window hidden.
    const fresh = Boolean(b && s && Math.abs(b.width - s.width) < 1 && Math.abs(b.height - s.height) < 1);
    const text = JSON.stringify({ visible: shown && fresh, x: Math.round(b?.x ?? 0), y: Math.round(b?.y ?? 0),
      width: Math.round(s?.width ?? 0), height: Math.round(s?.height ?? 0),
      program: win(this.p.program ?? ""), class: this.p.class ?? "", launch: this.launch });
    if (text === this.last) return;
    this.last = text;
    fs.writeFile(`${this.dir}/view.json`, text).catch(() => { this.last = ""; });
  }

  readStatus(cx) {
    if (!this.was) return;
    cx.spawn(async cx => {
      try {
        const status = JSON.parse(await fs.readFile(`${this.dir}/status.json`, "utf8"));
        if (status.state === this.status.state) return;
        this.status = status;
        cx.notify();
      } catch {}
    });
  }

  async close() {
    if (this.last) await fs.writeFile(`${this.dir}/view.json`, JSON.stringify({ ...JSON.parse(this.last), visible: false })).catch(() => {});
  }

  render() {
    const t = theme(), title = this.p.title ?? "", { state, error } = this.status;
    const bad = this.problem ?? (state === "failed" ? `${title} did not start: ${error}` : null);
    const stopped = !this.problem && (state === "closed" || state === "failed");
    return v_flex().id("app").size_full().min_h(0)
      .child(h_flex().h(42).pl(16).pr(8).flex_none().items_center()
        .child(div().text_size(13).font_semibold().text_color(t.foreground).child(title)))
      .child(div().flex_1().min_h(0).px(8).pb(8).flex().child(v_flex().id("app-area").size_full().min_h(0).rounded(8).bg("#00000066").items_center().justify_center().gap(10).px(24)
        .on_size_change(size => { this.size = size; this.publish(); })
        .on_window_mouse_move(e => {
          const b = e.bounds, o = this.bounds;
          if (!b || (o && b.x === o.x && b.y === o.y && b.width === o.width && b.height === o.height)) return;
          this.bounds = { x: b.x, y: b.y, width: b.width, height: b.height };
          this.publish();
        })
        .child(div().text_size(12.5).line_height("18px").text_color(bad ? t.blocked : t.dim)
          .child(bad ?? (stopped ? `${title} is closed.` : `Opening ${title}. If it does not show, move the mouse.`)))
        .when(stopped, e => e.child(div().id("app-open").px(12).py(6).rounded(8).cursor_pointer().bg("#ffffff29").text_size(12.5)
          .text_color(t.foreground).hover(s => s.bg(t.hover)).on_click(() => { this.launch = Date.now(); this.publish(); }).child(`Open ${title}`)))));
  }
}
