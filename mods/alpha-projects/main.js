// The project list. One lamp per project: lit is the one you are in, amber is working,
// red needs you, green has finished. Click a project to go to it; the first click opens it with Claude Code.
// Edit projects.json next to this file to change the list.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { appHome, agents, layout, openOverlay, readTextFile, run, setShared, shared, spaces, theme, window } from "herdr";

const FILE = () => `${appHome()}/mods/alpha-projects/projects.json`;
const FOLDS = "alpha.folds";
const RAIL = 160;

const same = (a, b) => {
  const flat = p => (p ?? "").replace(/[\\/]+/g, "/").replace(/\/$/, "").toLowerCase();
  return Boolean(a) && flat(a) === flat(b);
};

export function spaceOf(project, list) {
  return list.find(s => s.named && s.name === project.name) ?? list.find(s => !s.machine && same(s.folder, project.folder));
}

function ago(ms) {
  const min = Math.max(0, Math.floor((Date.now() - ms) / 60000));
  return min < 1 ? "less than a minute" : min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

function note(space, team) {
  const lead = team.filter(a => a.space === space.id);
  const since = status => Math.min(...lead.filter(a => a.status === status && a.since).map(a => a.since));
  if (space.status === "blocked") return ["Needs your answer", "blocked"];
  if (space.status === "working") {
    const at = since("working");
    return [Number.isFinite(at) ? `Working for ${ago(at)}` : "Working", "dim"];
  }
  if (space.status === "done") return ["Finished", "done"];
  return [space.branch ? `On ${space.branch}` : "Open", "dim"];
}

export default class Projects extends View {
  init(_props, cx) {
    this.groups = [];
    this.start = ["claude"];
    this.error = null;
    this.opening = null;
    this.load(cx);
    // Only refreshes the "Working for" minutes.
    cx.timer.every(30000, cx => { if (window()?.visible) cx.notify(); });
  }

  load(cx) {
    cx.spawn(async cx => {
      try {
        const data = JSON.parse((await readTextFile(FILE())).replace(/^\uFEFF/, ""));
        this.groups = data.groups ?? [];
        this.start = data.start ?? ["claude"];
        this.error = null;
      } catch (e) {
        this.error = `projects.json could not be read: ${e}`;
      }
      cx.notify();
    });
  }

  go(project, cx) {
    const space = spaceOf(project, spaces());
    if (space) return run("space.select", { id: space.id });
    if (this.opening === project.name) return; // a double click opens it once
    this.opening = project.name;
    cx.timer.after(4000, cx => { this.opening = null; cx.notify(); });
    run("space.new", { name: project.name, folder: project.folder, argv: this.start.map(a => a.replace("{name}", project.name).replace("{home}", appHome().replace(/\\/g, "/"))) });
    cx.notify();
  }

  lamp(t, color, lit) {
    return div().relative().size(9).flex_none()
      .when(lit, el => el.child(div().absolute().left(-5).top(-5).size(19).rounded(10).bg(`${t.accent}2e`)))
      .child(div().absolute().left(0).top(0).size(9).rounded(5).bg(color));
  }

  row(t, id, name, space, team, onClick, narrow) {
    const lit = Boolean(space?.active);
    const color = !space ? "#ffffff47" : space.status === "blocked" ? t.blocked : space.status === "done" ? t.done
      : lit || space.status === "working" ? t.accent : t.muted;
    const [text, tone] = space ? note(space, team) : [this.opening === name ? "Opening" : null, "dim"];
    const el = h_flex().id(id).flex_none().items_center().rounded(12).cursor_pointer()
      .accessibility_label(name).when(narrow, e => e.tooltip(name))
      .when(lit, e => e.bg("#ffffff24").border_1().border_color("#ffffff2e")).when(!lit, e => e.hover(s => s.bg(t.hover)))
      .on_click(onClick)
      .when(Boolean(space), e => e.on_mouse_down("right", () =>
        openOverlay({ mod: "sheet-side", kind: "popup", width: 216, height: 260, props: { menu: "space", space: space.id } })));
    if (narrow) return el.h(32).justify_center().child(this.lamp(t, color, lit));
    return el.h(text ? 44 : 32).px(10).gap(10).child(this.lamp(t, color, lit))
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().text_size(13).line_height("18px").text_color(space ? t.foreground : t.muted)
          .when(lit, e => e.font_semibold()).when(Boolean(space) && !lit, e => e.font_medium()).child(name))
        .when(Boolean(text), e => e.child(div().truncate().text_size(11.5).line_height("16px").text_color(t[tone]).child(text ?? ""))));
  }

  render() {
    const t = theme(), list = spaces(), team = agents();
    const sidebar = (layout()?.children ?? []).find(n => n.id === "sidebar");
    const narrow = (sidebar?.size?.px ?? 256) < RAIL;
    const folds = shared(FOLDS) ?? {};
    const claimed = new Set();
    const body = [];
    for (const group of this.groups) {
      const rows = group.projects.map(p => {
        const space = spaceOf(p, list);
        if (space) claimed.add(space.id);
        return { p, space };
      });
      const open = folds[group.name] ?? group.open !== false;
      if (!narrow) body.push(h_flex().id(`group-${group.name}`).h(28).mt(4).px(10).flex_none().items_center().rounded(7).cursor_pointer()
        .text_size(12).text_color(t.dim).hover(s => s.text_color(t.foreground))
        .on_click(() => setShared(FOLDS, { ...folds, [group.name]: !open }))
        .child(div().flex_1().font_medium().child(group.name))
        .when(!open, e => e.child(String(rows.length))));
      // A folded group still shows what is open in it, so nothing that needs you is ever hidden.
      for (const { p, space } of rows) if (open || space)
        body.push(this.row(t, `project-${p.name}`, p.name, space, team, (_e, cx) => this.go(p, cx), narrow));
    }
    const rest = list.filter(s => !claimed.has(s.id));
    if (rest.length && !narrow) body.push(h_flex().h(28).mt(4).px(10).flex_none().items_center().text_size(12).font_medium().text_color(t.dim).child("Other"));
    for (const s of rest) body.push(this.row(t, `space-${s.id}`, s.name, s, team, () => run("space.select", { id: s.id }), narrow));

    return v_flex().id("projects").size_full().min_h(0).px(narrow ? 4 : 12).pb(6).gap(2)
      .overflow_y_scrollbar().mode("hover")
      .when(Boolean(this.error), e => e.child(div().px(10).py(8).text_size(12).line_height("17px").text_color(t.blocked).child(this.error ?? "")))
      .children(body)
      .when(!narrow, e => e.child(h_flex().id("add-space").h(32).px(10).gap(10).flex_none().items_center().rounded(8).cursor_pointer()
        .text_size(12.5).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground)).on_click(() => run("space.new"))
        .child(svg("mods/workspace-chrome/plus.svg").size(12)).child("Open another folder")));
  }
}
