// One text file in the dock, read-only: select to copy, Edit opens it in Notepad, and saved changes show up by themselves.
// props: { id, title, path }
import { View, div } from "gpui-kit";
import { Editor, EditorState, h_flex, v_flex } from "gpui-base";
import { checking, exec, layout, props, readTextFile, settings, theme, window } from "herdr";

const find = (node, id) => node?.id === id ? node : (node?.children ?? []).reduce((hit, c) => hit ?? find(c, id), null);

export default class TextFile extends View {
  init(_props, cx) {
    this.p = props() ?? {};
    this.text = null;
    this.code = null;
    this.problem = null;
    if (checking()) return;
    cx.spawn(cx => this.load(cx));
    cx.timer.every(1500, cx => { if (this.shown()) cx.spawn(cx => this.load(cx)); });
  }

  shown() {
    const root = layout();
    return window()?.visible !== false && find(root, "dock")?.hidden !== true && find(root, "dock-stack")?.active === this.p.id;
  }

  async load(cx) {
    let text = null, problem = null;
    try { text = await readTextFile(this.p.path, { on: null }); } catch {}
    if (text === null) { problem = `Cannot read ${this.p.path}. Was it moved or renamed?`; }
    if (text === this.text && problem === this.problem) return;
    this.code?.release();
    this.code = text === null ? null : EditorState.new({ language: "txt", readonly: true, value: text });
    this.text = text;
    this.problem = problem;
    cx.notify();
  }

  close() { this.code?.release(); }

  render() {
    const t = theme(), font = settings();
    return v_flex().id("text-file").size_full().min_h(0).overflow_hidden()
      .child(h_flex().h(42).pl(16).pr(8).gap(6).flex_none().items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(13).font_semibold().text_color(t.foreground).child(this.p.title ?? ""))
        .child(div().id("edit").px(7).py(4).rounded(6).cursor_pointer().text_size(12).text_color(t.muted)
          .hover(s => s.bg(t.hover).text_color(t.foreground)).tooltip("Open in Notepad")
          .on_click(() => exec("notepad.exe", [(this.p.path ?? "").replace(/\//g, "\\")]).catch(() => {})).child("Edit")))
      .child(this.code ? Editor.new(this.code).font_family(font.font_family).text_size(font.font_size).flex_1().min_h(0)
        : div().p(16).text_size(12.5).text_color(this.problem ? t.blocked : t.dim).child(this.problem ?? "Loading"));
  }
}
