// The dock on the right: one thing at a time, each with its own width. Shared by the rail and the web pages.
import { layout, run, setShared, shared } from "herdr";

export const ITEMS = [
  { id: "images", label: "Images", key: "F6", width: 372 },
  { id: "instagram", label: "Instagram", key: "F7", width: 430 },
  { id: "discord", label: "Discord", key: "F8", width: 680 },
  { id: "whatsapp", label: "WhatsApp", key: "F12", width: 760 },
  { id: "duet", label: "Claude Duet", key: "F9", width: 480 },
  { id: "mobaxterm", label: "MobaXterm", key: "F5", width: 1000 },
  { id: "notes", label: "Notes", key: "F1", width: 480 },
  { id: "files", label: "Files", key: "F3", width: 340 },
  { id: "changes", label: "Changes", key: "F4", width: 480 },
];

export function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const hit = find(child, id);
    if (hit) return hit;
  }
  return null;
}

/** What the dock shows now, or null when it is closed. */
export function shown(root = layout()) {
  const dock = find(root, "dock");
  return !dock || dock.hidden ? null : find(root, "dock-stack")?.active ?? null;
}

export function open(id) {
  const root = layout(), dock = find(root, "dock"), was = shown(root);
  const widths = shared("alpha.widths") ?? {};
  // Keep the width you dragged to, per item.
  if (was && dock?.size?.px) setShared("alpha.widths", { ...widths, [was]: dock.size.px });
  run("layout.select", { stack: "dock-stack", child: id });
  run("layout.resize", { id: "dock", px: widths[id] ?? ITEMS.find(i => i.id === id).width });
  if (!was) run("layout.show", { id: "dock" });
}

export function toggle(id) {
  if (shown() !== id) return open(id);
  const dock = find(layout(), "dock");
  if (dock?.size?.px) setShared("alpha.widths", { ...(shared("alpha.widths") ?? {}), [id]: dock.size.px });
  run("layout.hide", { id: "dock" });
}

/** Focus mode hides the project list and the dock; leaving it puts back what was there. */
export function focusMode() {
  const root = layout();
  const on = Boolean(find(root, "sidebar")?.hidden) && !shown(root);
  if (on) {
    run("layout.show", { id: "sidebar" });
    run("layout.hide", { id: "sheet-left-margin" });
    const back = shared("alpha.focus.dock");
    if (back) open(back);
  } else {
    setShared("alpha.focus.dock", shown(root));
    run("layout.hide", { id: "sidebar" });
    run("layout.show", { id: "sheet-left-margin" });
    if (shown(root)) run("layout.hide", { id: "dock" });
  }
}
