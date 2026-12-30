// The Images panel: every image that appears in the project you are in, newest first, as soon as it is saved.
// Drag one onto the terminal, or press Send to Claude, to put its path at Claude's prompt.
// As a dialog (props().file) it shows one image large.
import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { appHome, checking, closeOverlay, exec, focused, layout, openOverlay, panes, props, run, setShared, settings, spaces, theme, watchFolder, window } from "herdr";

const CACHE = "data/alpha-images";
const IMAGE = /\.(png|jpe?g|webp|gif|bmp|svg)$/i;
const local = p => window()?.platform === "windows" ? p.replace(/\//g, "\\") : p;
const base = p => p.split(/[\\/]/).pop();

async function scan(mode, ...args) {
  const r = await exec("node", [local(`${appHome()}/mods/alpha-images/scan.mjs`), mode, ...args], { timeout: 60000 });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || "The image scanner stopped").trim().split("\n").filter(l => /Error/.test(l))[0] ?? "The image scanner stopped");
  return JSON.parse(r.stdout || "[]");
}

function ago(ms) {
  const s = (Date.now() - ms) / 1000;
  return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86400)} d ago`;
}

/** The folder to look in: the space's own project folder. */
function project() {
  const space = spaces().find(s => s.active);
  if (!space || space.machine) return null;
  const pane = panes().find(p => p.pane === focused()?.pane);
  return space.folder || pane?.cwd || null;
}

const find = (node, id) => node?.id === id ? node : (node?.children ?? []).reduce((hit, c) => hit ?? find(c, id), null);
function onScreen() {
  const root = layout();
  return find(root, "dock")?.hidden !== true && find(root, "dock-stack")?.active === "images";
}

export default class Images extends View {
  init(_props, cx) {
    const file = props()?.file;
    this.items = [];
    this.error = null;
    this.width = 372;
    if (file) { this.file = file; this.loadFull(cx); return; }
    if (checking()) return;
    this.follow(cx);
    cx.timer.every(1000, cx => { if (project() !== this.root) this.follow(cx); });
    cx.timer.every(30000, cx => { if (window()?.visible && onScreen()) cx.notify(); });
  }

  loadFull(cx) {
    cx.spawn(async cx => {
      try { this.full = await scan("full", this.file, local(`${appHome()}/${CACHE}`)); }
      catch (e) { this.error = String(e.message ?? e); }
      cx.notify();
    });
  }

  follow(cx) {
    const root = this.root = project();
    this.items = [];
    this.error = null;
    this.loading = Boolean(root);
    this.watch?.cancel?.();
    this.watch = null;
    cx.notify();
    if (!root) return;
    const cache = local(`${appHome()}/${CACHE}`);
    cx.spawn(async cx => {
      const mine = () => this.root === root;
      let watching = true, dirty = true;
      while (mine()) {
        // Start watching before the scan, so nothing saved in between is missed.
        const next = watching ? (this.watch = watchFolder(root)) : null;
        if (dirty) {
          try {
            const items = await scan("scan", root, cache);
            if (!mine()) return;
            this.items = items; this.error = null;
          } catch (e) { if (!mine()) return; this.error = String(e.message ?? e); }
          this.loading = false; dirty = false;
          cx.notify();
        }
        let batch;
        try { batch = next ? await next : (await cx.sleep(20000), [root]); }
        catch { watching = false; continue; } // too many folders to watch: look again every 20 s
        if (!mine()) return;
        if (batch.some(p => p === root || p === "")) { if (!next || batch.length) dirty = true; await cx.sleep(1500); continue; }
        const files = [...new Set(batch.filter(p => IMAGE.test(p)))].slice(0, 40);
        if (!files.length) { await cx.sleep(150); continue; }
        await cx.sleep(500); // let the file finish being written
        try {
          const fresh = await scan("add", root, cache, ...files);
          if (!mine()) return;
          if (fresh.length) {
            const known = new Map(this.items.map(i => [i.path, i.at]));
            const added = fresh.filter(i => known.get(i.path) !== i.at).length;
            const paths = new Set(fresh.map(i => i.path));
            this.items = [...fresh, ...this.items.filter(i => !paths.has(i.path))].sort((a, b) => b.at - a.at).slice(0, 24);
            if (added && !onScreen()) { this.unseen = (this.unseen ?? 0) + added; setShared("alpha.images.new", this.unseen); }
            cx.notify();
          }
        } catch {}
      }
    });
  }

  async close() { this.watch?.cancel?.(); }

  /** Puts the path at the prompt without pressing Enter, then gives the clipboard back. */
  send(item, cx) {
    const had = cx.read_from_clipboard();
    cx.write_to_clipboard(`"${item.path}" `);
    run("terminal.paste");
    cx.timer.after(600, cx => cx.write_to_clipboard(had ?? ""));
  }

  open(item) { openOverlay({ mod: "alpha-images", kind: "dialog", width: 0.8, height: 0.85, props: { file: item.path } }); }

  reveal(item) {
    if (window()?.platform === "windows") exec("explorer.exe", [`/select,${local(item.path)}`]).catch(() => {});
    else exec("xdg-open", [item.path.slice(0, item.path.lastIndexOf("/"))]).catch(() => {});
  }

  /** The picture, fitted into w × h and never cropped. */
  picture(t, item, w, h) {
    const [iw, ih] = item.dims ?? [w, h], k = Math.min(w / iw, h / ih, 1);
    return div().w(w).h(h).flex_none().rounded(10).overflow_hidden().bg("#00000059").flex().items_center().justify_center()
      .child(image(`${CACHE}/${item.preview}`).w(Math.max(1, Math.round(iw * k))).h(Math.max(1, Math.round(ih * k))));
  }

  button(t, id, label, action, main) {
    return h_flex().id(id).h(30).px(13).flex_none().items_center().rounded(15).cursor_pointer().text_size(12.5).font_medium()
      .bg(main ? t.accent : "#ffffff1f").border_1().border_color(main ? "#ffe9bd" : "#ffffff2e").text_color(main ? t.accent_foreground : t.foreground)
      .hover(s => main ? s.opacity(0.9) : s.bg("#ffffff33")).on_click(action).child(label);
  }

  renderFull(t) {
    const w = Math.max(200, (this.fullWidth ?? 900) - 40), h = Math.max(200, (this.fullHeight ?? 700) - 92);
    const [iw, ih] = this.full?.dims ?? [w, h], k = Math.min(w / iw, h / ih, 1);
    return v_flex().id("image-full").size_full().bg(t.popover).p(20).gap(14)
      .on_size_change((s, cx) => { const z = settings().zoom ?? 1; this.fullWidth = s.width / z; this.fullHeight = s.height / z; cx.notify(); })
      .child(h_flex().h(28).flex_none().items_center().gap(10)
        .child(div().flex_1().min_w(0).truncate().text_size(13).font_semibold().text_color(t.foreground).child(base(this.file)))
        .child(this.button(t, "full-send", "Send to Claude", (_e, cx) => { closeOverlay(props().overlay); this.send({ path: this.file }, cx); }, true))
        .child(this.button(t, "full-close", "Close", () => closeOverlay(props().overlay))))
      .child(div().flex_1().min_h(0).flex().items_center().justify_center()
        .when(Boolean(this.full), e => e.child(image(`${CACHE}/${this.full.preview}`).w(Math.round(iw * k)).h(Math.round(ih * k))))
        .when(!this.full, e => e.child(div().text_size(12.5).text_color(t.dim).child(this.error ?? "Opening the image"))));
  }

  render() {
    const t = theme();
    if (this.file) return this.renderFull(t);
    if (this.unseen && onScreen()) { this.unseen = 0; setShared("alpha.images.new", 0); }
    const inner = this.width - 28, half = Math.floor((inner - 12) / 2);
    const [first, ...rest] = this.items;
    const tile = item => v_flex().id(`image-${item.preview}`).w(half).gap(5).cursor_pointer().tooltip(item.path)
      .drag_paths([item.path]).on_click(() => this.open(item))
      .child(this.picture(t, item, half, Math.round(half * 0.68)))
      .child(div().truncate().text_size(12).line_height("16px").text_color(t.muted).child(item.name))
      .child(div().text_size(11.5).line_height("15px").text_color(t.dim).child(ago(item.at)));
    const pairs = [];
    for (let i = 0; i < rest.length; i += 2) pairs.push(h_flex().items_start().gap(12).flex_none().children(rest.slice(i, i + 2).map(tile)));
    const empty = !this.root ? "Open a project to see its images here."
      : this.loading ? "Looking for images" : "No images yet. When Claude saves one in this project, it shows up here.";
    return v_flex().id("images").size_full().min_h(0).text_color(t.foreground)
      .on_size_change((s, cx) => { this.width = s.width / (settings().zoom ?? 1); cx.notify(); })
      .child(h_flex().h(42).px(16).gap(12).flex_none().items_center()
        .child(div().text_size(13).font_semibold().child("Images"))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(this.root ? `in ${base(this.root)}` : ""))
        .when(this.items.length > 0, e => e.child(div().text_size(12).text_color(t.dim).child(String(this.items.length)))))
      .when(Boolean(this.error), e => e.child(div().px(16).pb(10).text_size(12).line_height("17px").text_color(t.blocked)
        .child(/not found|cannot start/i.test(this.error ?? "") ? "Node.js was not found. The Images panel needs it: install it from nodejs.org, then restart Herdr." : this.error ?? "")))
      .when(!first && !this.error, e => e.child(div().px(16).text_size(12.5).line_height("18px").text_color(t.dim).child(empty)))
      .when(Boolean(first), e => e.child(v_flex().id("images-list").flex_1().min_h(0).px(14).pb(10).gap(14).overflow_y_scrollbar().mode("hover")
        .child(v_flex().flex_none().gap(8)
          .child(div().id("image-newest").cursor_pointer().tooltip(first.path).drag_paths([first.path]).on_click(() => this.open(first))
            .child(this.picture(t, first, inner, Math.round(inner * 0.6))))
          .child(h_flex().gap(8).items_center()
            .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_medium().child(first.name))
            .child(div().text_size(12).text_color(Date.now() - first.at < 60000 ? t.accent : t.dim).child(ago(first.at))))
          .child(h_flex().gap(8)
            .child(this.button(t, "send", "Send to Claude", (_e, cx) => this.send(first, cx), true))
            .child(this.button(t, "open", "Open", () => this.open(first)))
            .child(this.button(t, "reveal", "Show in folder", () => this.reveal(first)))))
        .children(pairs)))
      .when(Boolean(first), e => e.child(div().px(16).py(10).flex_none().text_size(12).line_height("16px").text_color(t.dim)
        .child("Drag an image onto the terminal to give it to Claude.")));
  }
}
