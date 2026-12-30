// Copies the Alpha desk setup into the Herdr app's folder and switches it on. Safe to run again.
// Your own shortcuts, programs and project list are kept; anything replaced is saved next to it as *.bak.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const home = process.env.HERDR_APP_HOME || path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "herdr-app");
const app = process.argv[2] || "herdr-app";
const read = f => JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, ""));
const herdr = (...args) => spawnSync(app, args, { encoding: "utf8", timeout: 60000 });
const fail = why => { console.error(why); process.exit(1); };

if (!fs.existsSync(path.join(home, "keys.json"))) fail(`Herdr has not made its folder yet (${home}). Open Herdr once, then run this again.`);

// Merge first: if one of these files is broken, stop before changing anything.
function merged(name, combine) {
  const to = path.join(home, name), ours = read(path.join(here, name));
  let theirs = {};
  if (fs.existsSync(to)) try { theirs = read(to); } catch (e) { fail(`${to} is not valid JSON, so nothing was changed. ${e.message}`); }
  return { to, before: theirs, after: combine(theirs, ours) };
}
// Claude Code sessions started from Herdr get the Alpha desk colours, pictures in the terminal, and Remote Control (for Claude Duet).
// Sessions you start anywhere else stay as they are.
const claude = path.join(home, "alpha-claude"), slash = f => f.replace(/\\/g, "/");
const start = ["claude", "--settings", slash(path.join(claude, "settings.json")), "--plugin-dir", slash(path.join(claude, "mod")), "--remote-control"];
const files = [
  merged("keys.json", (a, b) => ({ ...a, ...b })),
  merged("programs.json", (a, b) => ({ ...a, programs: { ...a.programs, claude: { ...a.programs?.claude, ...b.programs?.claude, run: start } } })),
];

// What differs per PC lives in alpha-desk.json: made on the first run, yours to edit after that.
const mineFile = path.join(home, "alpha-desk.json");
let my = {};
if (fs.existsSync(mineFile)) try { my = read(mineFile); } catch (e) { fail(`${mineFile} is not valid JSON, so nothing was changed. ${e.message}`); }
my = { mobaxterm: my.mobaxterm || findMobaXterm(), notes: my.notes || slash(path.join(home, "notes.txt")) };

/** MobaXterm where its installer puts it, or the portable version unpacked in Downloads. */
function findMobaXterm() {
  const places = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles].filter(Boolean).map(p => path.join(p, "Mobatek", "MobaXterm"));
  const downloads = path.join(os.homedir(), "Downloads");
  if (fs.existsSync(downloads)) places.push(...fs.readdirSync(downloads).filter(n => /^MobaXterm.*Portable/i.test(n)).sort().reverse().map(n => path.join(downloads, n)));
  for (const dir of places) {
    const exe = fs.existsSync(dir) && fs.readdirSync(dir).find(n => /^MobaXterm.*\.exe$/i.test(n));
    if (exe) return slash(path.join(dir, exe));
  }
  return "";
}

const list = path.join(home, "mods", "alpha-projects", "projects.json");
const mine = fs.existsSync(list) ? fs.readFileSync(list) : null;
// Every copied file reloads what is on screen, so show another layout meanwhile.
if (fs.existsSync(path.join(home, "layouts", "alpha.json"))) herdr("do", "layout.switch", "--name", "main");

for (const dir of ["themes", "backgrounds", "mods"]) fs.cpSync(path.join(here, dir), path.join(home, dir), { recursive: true });
for (const name of fs.readdirSync(path.join(here, "layouts"))) {
  const text = fs.readFileSync(path.join(here, "layouts", name), "utf8");
  fs.writeFileSync(path.join(home, "layouts", name), text.replace(/"\{(mobaxterm|notes)\}"/g, (_all, key) => JSON.stringify(slash(my[key]))));
}
if (mine) fs.writeFileSync(list, mine);
fs.writeFileSync(mineFile, JSON.stringify(my, null, 2));
if (!fs.existsSync(my.notes)) fs.writeFileSync(my.notes, "Your notes. Press Edit to change them in Notepad.\n");
fs.cpSync(path.join(here, "claude-mod"), path.join(claude, "mod"), { recursive: true });
fs.writeFileSync(path.join(claude, "settings.json"), JSON.stringify({ theme: "custom:alpha-desk", env: { CLAUDE_CODE_FORCE_TERMINAL_IMAGES: "1" } }, null, 2));
const themes = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), "themes");
fs.mkdirSync(themes, { recursive: true });
fs.copyFileSync(path.join(here, "claude-themes", "alpha-desk.json"), path.join(themes, "alpha-desk.json"));

for (const { to, before, after } of files) {
  if (JSON.stringify(before) === JSON.stringify(after)) continue;
  if (fs.existsSync(to) && !fs.existsSync(`${to}.bak`)) fs.copyFileSync(to, `${to}.bak`);
  fs.writeFileSync(`${to}.new`, JSON.stringify(after, null, 2));
  fs.renameSync(`${to}.new`, to);
}

let bad = 0;
for (const mod of fs.readdirSync(path.join(here, "mods"))) {
  const r = herdr("check", path.join(home, "mods", mod));
  if (r.status !== 0) { bad++; console.error(`${mod}: ${(r.stderr || r.stdout || r.error?.message || "check failed").trim()}`); }
}
if (bad) fail(`${bad} part(s) did not load on this version of Herdr. Your old layout is still on.`);
const on = herdr("do", "layout.switch", "--name", "alpha");
if (on.status !== 0) fail(`Copied, but the layout did not switch: ${(on.stderr || on.stdout || "").trim()}\nIn Herdr, press Ctrl+Shift+L until you see it.`);

const missing = read(list).groups.flatMap(g => g.projects).filter(p => !fs.existsSync(p.folder));
console.log("Alpha desk is on.");
if (missing.length) console.log(`These project folders were not found. Fix them in ${list}:\n${missing.map(p => `  ${p.name}: ${p.folder}`).join("\n")}`);
