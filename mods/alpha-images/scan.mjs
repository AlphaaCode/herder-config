// Finds a project's newest images and makes small previews the Images panel can show.
//   node scan.mjs scan <project> <cache>             newest images in the project
//   node scan.mjs add  <project> <cache> <file>...   just these files (a new render)
//   node scan.mjs full <file> <cache>                one full-size copy for the big preview
// Prints JSON. Never changes anything in the project: previews go to <cache> in the Herdr folder.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { dims, shrinkPng } from "./png.mjs";

const IMAGE = /\.(png|jpe?g|webp|gif|bmp|svg)$/i;
const SKIP = new Set(["node_modules", "Library", "Temp", "Logs", "obj", "bin", "build", "Builds", "dist", "out", "target", "vendor", "venv",
  ".git", ".next", ".turbo", ".cache", ".venv", ".dart_tool", ".gradle", ".idea", ".vs", "__pycache__", "PackageCache", "Packages", "Pods"]);
const KEEP = 24, MAX_COPY = 12 * 1024 * 1024, MAX_FOLDERS = 6000, MAX_DAYS = 30;

const hash = s => crypto.createHash("sha1").update(s).digest("hex").slice(0, 16);

export function skipped(root, file) {
  return path.relative(root, file).split(/[\\/]/).slice(0, -1).some(p => SKIP.has(p));
}

function walk(root) {
  const found = [], queue = [root], oldest = Date.now() - MAX_DAYS * 86400000;
  let folders = 0;
  while (queue.length && folders < MAX_FOLDERS) {
    const dir = queue.shift();
    folders++;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (!SKIP.has(e.name)) queue.push(full); }
      else if (e.isFile() && IMAGE.test(e.name)) {
        try { const s = fs.statSync(full); if (s.mtimeMs > oldest && s.size > 0) found.push({ path: full, at: s.mtimeMs, size: s.size }); } catch {}
      }
    }
  }
  return found.sort((a, b) => b.at - a.at).slice(0, KEEP);
}

function preview(item, cache) {
  const ext = path.extname(item.path).toLowerCase(), name = `${hash(item.path + item.at)}${ext}`, to = path.join(cache, name);
  const meta = `${to}.json`;
  if (fs.existsSync(to) && fs.existsSync(meta)) return { ...item, name: path.basename(item.path), preview: name, dims: JSON.parse(fs.readFileSync(meta, "utf8")) };
  const buf = fs.readFileSync(item.path);
  let small = null;
  if (ext === ".png") try { small = shrinkPng(buf); } catch {}
  if (!small && buf.length > MAX_COPY) return null; // too big to show; still in the folder
  const d = dims(buf);
  fs.writeFileSync(to, small ?? buf);
  fs.writeFileSync(meta, JSON.stringify(d));
  return { ...item, name: path.basename(item.path), preview: name, dims: d };
}

function tidy(cache) {
  const old = Date.now() - 7 * 86400000;
  for (const f of fs.readdirSync(cache)) try { const p = path.join(cache, f); if (fs.statSync(p).mtimeMs < old) fs.unlinkSync(p); } catch {}
}

const [, , mode, root, cache, ...files] = process.argv;
if (mode === "scan" || mode === "add") {
  fs.mkdirSync(cache, { recursive: true });
  let items;
  if (mode === "scan") { tidy(cache); items = walk(root); }
  else items = files.filter(f => IMAGE.test(f) && !skipped(root, f)).flatMap(f => { try { const s = fs.statSync(f); return s.size ? [{ path: f, at: s.mtimeMs, size: s.size }] : []; } catch { return []; } });
  const out = [];
  for (const i of items) try { const p = preview(i, cache); if (p) out.push(p); } catch {}
  process.stdout.write(JSON.stringify(out));
} else if (mode === "full") {
  const s = fs.statSync(root), size = dims(fs.readFileSync(root)), name = `full-${hash(root + s.mtimeMs)}${path.extname(root).toLowerCase()}`;
  fs.mkdirSync(cache, { recursive: true });
  if (s.size > 16 * 1024 * 1024) { const small = shrinkPng(fs.readFileSync(root), 2400); if (!small) throw new Error("This image is too big to preview here"); fs.writeFileSync(path.join(cache, name), small); }
  else fs.copyFileSync(root, path.join(cache, name));
  process.stdout.write(JSON.stringify({ preview: name, dims: size }));
}
