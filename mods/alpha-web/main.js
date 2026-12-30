// One web page in the dock (Instagram, Discord, Claude Duet), drawn by Microsoft Edge WebView2 on top of this block.
// Based on the "webview" mod by Alexander Sacharov (MIT, see LICENSE), changed to live in a layout block instead of a pane.
// props: { id, title, url, sleep }. After `sleep` minutes out of sight the page is unloaded to free memory; sign-ins stay.
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { appHome, checking, exec, layout, props, shared, theme, window } from "herdr";
import * as fs from "fs/promises";

const stateDir = () => `${appHome()}/data/webview`;
const win = p => p.replace(/\//g, "\\");
const find = (node, id) => node?.id === id ? node : (node?.children ?? []).reduce((hit, c) => hit ?? find(c, id), null);

async function write(name, value) {
  await fs.mkdir(stateDir(), { recursive: true }).catch(() => {});
  await fs.writeFile(`${stateDir()}/${name}.json`, JSON.stringify(value));
}

export default class Web extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.id = `alpha-${p.id}`;
    this.name = p.id;
    this.url = p.url ?? "about:blank";
    this.sleep = (p.sleep ?? 10) * 60000;
    this.bounds = this.size = null;
    this.last = "";
    this.seq = 0;
    this.info = { url: this.url, title: "" };
    this.loaded = false;
    this.seenAt = Date.now();
    this.problem = null;
    if (checking()) return;
    if (window()?.platform !== "windows") { this.problem = "Web pages in the dock work on Windows only."; return; }
    cx.spawn(async cx => {
      const r = await exec(win(`${appHome()}/mods/alpha-web/bin/herdr-webview.exe`), ["start", win(stateDir())], { timeout: 15000 })
        .catch(e => ({ code: 1, stderr: String(e) }));
      if (r.code !== 0) this.problem = "The browser part is not installed. Run install.ps1 again.";
      cx.notify();
    });
    cx.timer.every(250, () => this.publish());
    cx.timer.every(1000, cx => this.readInfo(cx));
  }

  shown() {
    const root = layout();
    return window()?.visible !== false && find(root, "dock")?.hidden !== true && find(root, "dock-stack")?.active === this.name;
  }

  publish() {
    if (this.problem) return;
    const now = Date.now(), shown = this.shown(), b = this.bounds, s = this.size;
    if (shown) this.seenAt = now;
    if (!shown && !this.loaded) return; // never opened, or asleep
    let state;
    if (!shown && (now - this.seenAt > this.sleep || (shared("alpha.web.unload") ?? 0) > this.seenAt)) {
      state = { id: this.id, closed: true };
      this.loaded = false;
      this.url = this.info.url || this.url; // wake up where you left off
    } else {
      // A resize moves the page too: until the pointer moves and says where, keep it hidden.
      const fresh = Boolean(b && s && Math.abs(b.width - s.width) < 1 && Math.abs(b.height - s.height) < 1);
      state = { id: this.id, pane: this.id, visible: shown && fresh, x: Math.round(b?.x ?? 0), y: Math.round(b?.y ?? 0),
        width: Math.round(s?.width ?? 0), height: Math.round(s?.height ?? 0), url: this.url };
      this.loaded = true;
    }
    const text = JSON.stringify(state);
    if (text === this.last) return;
    this.last = text;
    write(`view-${this.id}`, state).catch(() => { this.last = ""; });
  }

  command(action, url) {
    write(`cmd-${this.id}`, { seq: `${Date.now()}-${++this.seq}`, action, url: url ?? null }).catch(() => {});
  }

  readInfo(cx) {
    if (!this.loaded || !this.shown()) return;
    cx.spawn(async cx => {
      try {
        const info = JSON.parse(await fs.readFile(`${stateDir()}/info-${this.id}.json`, "utf8"));
        if (info.url === this.info.url && info.title === this.info.title) return;
        this.info = info;
        cx.notify();
      } catch {}
    });
  }

  async close() { if (this.loaded) await write(`view-${this.id}`, { id: this.id, closed: true }).catch(() => {}); }

  render() {
    const t = theme(), p = props() ?? {};
    const where = (this.info.url || this.url).replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, "").replace(/\/$/, "");
    const act = (id, label, action) => div().id(id).px(7).py(4).rounded(6).cursor_pointer().text_size(12).text_color(t.muted)
      .hover(s => s.bg(t.hover).text_color(t.foreground)).on_click(action).child(label);
    return v_flex().id("web").size_full().min_h(0)
      .child(h_flex().h(42).pl(16).pr(8).gap(6).flex_none().items_center()
        .child(div().text_size(13).font_semibold().text_color(t.foreground).child(p.title ?? ""))
        .child(div().flex_1().min_w(0).ml(6).truncate().text_size(12).text_color(t.dim).child(where))
        .child(act("back", "Back", () => this.command("back")))
        .child(act("reload", "Reload", () => this.command("reload")))
        .child(act("home", "Home", () => this.command("go", p.url))))
      .child(div().flex_1().min_h(0).px(8).pb(8).flex().child(v_flex().id("web-area").size_full().min_h(0).rounded(8).bg("#00000066").items_center().justify_center().gap(6).px(24)
        .on_size_change((size) => { this.size = size; this.publish(); })
        .on_window_mouse_move(e => {
          const b = e.bounds, o = this.bounds;
          if (!b || (o && b.x === o.x && b.y === o.y && b.width === o.width && b.height === o.height)) return;
          this.bounds = { x: b.x, y: b.y, width: b.width, height: b.height };
          this.publish();
        })
        .child(div().text_size(12.5).line_height("18px").text_color(this.problem ? t.blocked : t.dim)
          .child(this.problem ?? "Loading. If the page does not show, move the mouse."))));
  }
}
