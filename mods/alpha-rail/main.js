// The icon rail at the right edge. Click an icon or press its key to open it, again to close it.
import { View, div, image, svg } from "gpui-kit";
import { v_flex } from "gpui-base";
import { exec, layout, nextCommand, shared, theme } from "herdr";
import { ITEMS, find, focusMode, shown, toggle } from "./dock.js";

const BRANDS = ["instagram", "discord", "whatsapp", "duet"]; // logos in their own colours; the other icons follow the theme
const lock = () => exec("rundll32.exe", ["user32.dll,LockWorkStation"]).catch(() => {}); // same as Win+L
// Asks for sleep by name: the usual rundll32 powrprof.dll line hibernates instead when hibernation is on.
const sleep = () => exec("powershell.exe", ["-NoProfile", "-WindowStyle", "Hidden", "-Command",
  "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)"]).catch(() => {});

export default class Rail extends View {
  init(_props, cx) {
    cx.spawn(async () => {
      for (;;) {
        const command = await nextCommand();
        if (command === "focus-mode") focusMode();
        else if (ITEMS.some(i => i.id === command)) toggle(command);
      }
    });
  }

  render() {
    const t = theme(), root = layout(), now = shown(root);
    const focus = Boolean(find(root, "sidebar")?.hidden) && !now;
    const fresh = shared("alpha.images.new") ?? 0;
    const button = (id, icon, label, key, on, action) => v_flex().id(`rail-${id}`).relative().w(44).h(50).gap(1).flex_none()
      .items_center().justify_center().rounded(18).cursor_pointer()
      .accessibility_label(`${label}, ${key}`).tooltip(`${label} (${key})`)
      .when(on, e => e.bg("#ffffff29").border_1().border_color("#ffffff33")).when(!on, e => e.hover(s => s.bg(t.hover)))
      .on_click(action)
      .child(BRANDS.includes(icon) ? image(`mods/alpha-rail/${icon}.svg`).size(20).flex_none()
        : svg(`mods/alpha-rail/${icon}.svg`).size(20).text_color(on ? t.accent : t.muted))
      .child(div().text_size(10).line_height("14px").font_medium().text_color(on ? t.foreground : t.dim).child(key))
      .when(id === "images" && !on && fresh > 0, e => e.child(div().absolute().top(4).right(4).px(4).h(14).rounded(7).bg(t.accent)
        .text_size(10).line_height("14px").font_semibold().text_color(t.accent_foreground).child(String(Math.min(fresh, 99)))));
    const item = i => button(i.id, i.id, i.label, i.key, now === i.id, () => toggle(i.id));
    return v_flex().id("rail").size_full().items_center().gap(4).pt(6).pb(6)
      .children(ITEMS.slice(0, 6).map(item))
      .child(div().w(24).h(1).my(4).flex_none().bg(t.border))
      .children(ITEMS.slice(6).map(item))
      .child(button("lock", "lock", "Lock Windows", "Lock", false, lock))
      .child(button("sleep", "sleep", "Put the PC to sleep", "Sleep", false, sleep))
      .child(div().flex_1())
      .child(button("focus", "focus", "Focus", "F10", focus, () => focusMode()));
  }
}
