// CPU, RAM and GPU in the sidebar, with a Free RAM button. Click the meters for what is using the memory.
// Free RAM unloads hidden web pages and asks Windows to take back idle memory. It never closes a program:
// closing is a separate button on each one, and asks twice.
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { appHome, checking, closeOverlay, exec, layout, notify, openOverlay, props, run, setShared, shared, spaces, theme, window } from "herdr";

const windows = () => window()?.platform === "windows";
const file = name => { const p = `${appHome()}/mods/alpha-system/${name}`; return windows() ? p.replace(/\//g, "\\") : p; };
const KEEP = /^(system.*|registry|idle|svchost|csrss|lsass|wininit|winlogon|services|smss|dwm|explorer|msmpeng|memory compression|vmmem.*|secure system|herdr.*|hc|claude|node|fontdrvhost|audiodg|nvcontainer|nvdisplay.*)(\.exe)?$/i;
const NAMES = { "opera.exe": "Opera", "chrome.exe": "Chrome", "msedge.exe": "Edge", "discord.exe": "Discord app", "figma.exe": "Figma", "claude.exe": "Claude", "unity.exe": "Unity",
  "blender.exe": "Blender", "msedgewebview2.exe": "Web pages in apps", "node.exe": "Node", "cl.exe": "C++ compiler", "vmmem": "Virtual machine", "msmpeng.exe": "Windows Defender", "code.exe": "VS Code", "explorer.exe": "Windows Explorer" };
const nice = n => NAMES[n.toLowerCase()] ?? n.replace(/\.exe$/i, "");
const gb = mb => mb >= 1000 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`;

async function freeRam() {
  setShared("alpha.web.unload", Date.now());
  if (!windows()) return null;
  const r = await exec("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", file("freeram.ps1")], { timeout: 30000 });
  return JSON.parse(r.stdout.trim());
}

export default class System extends View {
  init(_props, cx) {
    this.full = Boolean(props()?.overlay);
    this.top = null; this.sure = null; this.freeing = false; this.narrow = false;
    if (checking()) return;
    const tick = cx => { if (window()?.visible !== false) this.read(cx); };
    tick(cx);
    cx.timer.after(1500, tick);
    cx.timer.every(this.full ? 3000 : 8000, tick);
  }

  read(cx) {
    if (this.reading) return;
    this.reading = true;
    cx.spawn(async cx => {
      try {
        const r = await exec("node", [file("stats.mjs"), "now", ...(this.now ? [String(this.now.idle), String(this.now.total)] : [])], { timeout: 10000 });
        const next = JSON.parse(r.stdout);
        this.now = { ...next, cpu: next.cpu ?? this.now?.cpu ?? null };
        if (this.full) this.top = JSON.parse((await exec("node", [file("stats.mjs"), "top"], { timeout: 10000 })).stdout);
      } catch {} finally { this.reading = false; cx.notify(); }
    });
  }

  free(cx) {
    if (this.freeing) return;
    this.freeing = true;
    cx.notify();
    cx.spawn(async cx => {
      try {
        const r = await freeRam();
        const won = r ? r.after - r.before : 0;
        notify({ title: won > 50 ? `${gb(won)} of RAM is free again` : "Little to free right now",
          body: won > 50 ? "Programs take some back when you use them again." : "What is left is in use. Click the meters to see what to close.", level: won > 50 ? "success" : "info", timeout: 6000 });
      } catch (e) { notify({ title: "Could not free RAM", body: String(e.message ?? e).slice(0, 200), level: "error" }); }
      this.freeing = false;
      this.read(cx);
    });
  }

  end(name, cx) {
    if (this.sure !== name) {
      this.sure = name;
      cx.timer.after(4000, cx => { if (this.sure === name) { this.sure = null; cx.notify(); } });
      return cx.notify();
    }
    this.sure = null;
    // Without /F: the program gets the same request as its own close button, so it can ask you to save.
    cx.spawn(async cx => { await exec("taskkill", ["/IM", name], { timeout: 10000 }).catch(() => {}); await cx.sleep(1500); this.read(cx); });
    cx.notify();
  }

  meters(t, w) {
    const n = this.now, one = (label, share, text) => {
      const hot = share >= 90 ? t.blocked : share >= 75 ? t.accent : t.done;
      return h_flex().h(18).gap(8).items_center().text_size(11.5)
        .child(div().w(30).flex_none().text_color(t.dim).child(label))
        .child(div().relative().flex_1().h(5).rounded(3).bg("#ffffff1f").child(div().absolute().left(0).top(0).h(5).rounded(3).bg(hot).w(Math.max(3, Math.round(w * Math.min(100, share || 0) / 100)))))
        .child(div().w(84).flex_none().text_right().text_color(t.foreground).child(text));
    };
    return v_flex().gap(3)
      .child(one("CPU", n?.cpu ?? 0, n?.cpu == null ? "..." : `${n.cpu}%`))
      .child(one("RAM", n ? 100 * n.ram.used / n.ram.total : 0, n ? `${n.ram.used.toFixed(1)} / ${Math.round(n.ram.total)} GB` : "..."))
      .when(Boolean(n?.gpu), e => e.child(one("GPU", n.gpu.use, `${n.gpu.use}%, ${n.gpu.temp}\u00b0C`)));
  }

  freeButton(t) {
    return h_flex().id("free-ram").h(28).px(13).flex_none().items_center().justify_center().rounded(14).cursor_pointer()
      .bg("#ffffff1f").border_1().border_color("#ffffff2e").hover(s => s.bg("#ffffff33")).text_size(12).font_medium().text_color(t.foreground)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); this.free(cx); }).child(this.freeing ? "Freeing" : "Free RAM");
  }

  render() {
    const t = theme();
    if (this.full) return this.panel(t);
    const side = (layout()?.children ?? []).find(n => n.id === "sidebar")?.size?.px ?? 264;
    if (side < 160) return div().size_full();
    return v_flex().id("system").size_full().px(16).py(10).gap(8).border_t(1).border_color(t.border).cursor_pointer()
      .on_click(() => openOverlay({ mod: "alpha-system", kind: "dialog", width: 380, height: 560 }))
      .child(this.meters(t, side - 32 - 30 - 84 - 16 - 2))
      .child(h_flex().justify_between().items_center()
        .child(this.freeButton(t)).child(div().text_size(11.5).text_color(t.dim).child("Details")));
  }

  panel(t) {
    const idle = spaces().filter(s => !s.active && !s.machine && s.status !== "working" && s.status !== "blocked");
    const n = this.now;
    const pill = (id, label, hot, action) => div().id(id).px(10).py(3).rounded(11).cursor_pointer().text_size(11.5).flex_none()
      .bg(hot ? t.blocked : "#ffffff1f").text_color(hot ? "#1a0b08" : t.muted).hover(s => hot ? s.opacity(0.9) : s.bg("#ffffff33")).on_click(action).child(label);
    const line = (id, name, detail, end) => h_flex().id(id).h(30).gap(8).items_center().text_size(12.5)
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(name))
      .child(div().flex_none().text_color(t.dim).child(detail)).child(end ?? div().w(52).flex_none());
    const head = s => div().mt(10).text_size(12).font_medium().text_color(t.dim).child(s);
    return v_flex().id("system-panel").size_full().p(20).gap(6).bg(t.popover)
      .child(h_flex().items_center().justify_between().mb(6)
        .child(div().text_size(14).font_semibold().text_color(t.foreground).child("System"))
        .child(h_flex().gap(8).child(this.freeButton(t)).child(pill("system-close", "Done", false, () => closeOverlay(props().overlay)))))
      .child(this.meters(t, 380 - 40 - 30 - 84 - 16))
      .when(Boolean(n?.gpu), e => e.child(div().text_size(11.5).text_color(t.dim).child(`Graphics memory ${n.gpu.used.toFixed(1)} of ${Math.round(n.gpu.total)} GB`)))
      .child(v_flex().id("system-list").flex_1().min_h(0).overflow_y_scrollbar().mode("hover")
        .when(idle.length > 0, e => e.child(head("Open projects not in use")).children(idle.map(s =>
          line(`idle-${s.id}`, s.name, s.status === "done" ? "finished" : "idle", pill(`close-${s.id}`, "Close", false, () => run("space.close", { id: s.id }))))))
        .child(head("Using the most RAM"))
        .children((this.top ?? []).map(p => line(`top-${p.name}`, nice(p.name), gb(p.mb),
          KEEP.test(p.name) || !windows() ? null : pill(`end-${p.name}`, this.sure === p.name ? "Sure?" : "Close", this.sure === p.name, (_e, cx) => this.end(p.name, cx)))))
        .when(!this.top, e => e.child(div().py(6).text_size(12.5).text_color(t.dim).child("Reading"))));
  }
}
