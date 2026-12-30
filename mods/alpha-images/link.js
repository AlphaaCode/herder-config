// Ctrl-click an image path in a terminal: show it large, here.
import { openOverlay } from "herdr";

export async function handleLink(click) {
  if (click.link.kind !== "file" || !click.link.path) return "pass";
  openOverlay({ mod: "alpha-images", kind: "dialog", width: 0.8, height: 0.85, props: { file: click.link.path } });
  return "handled";
}
