// node pictures.mjs <file.png>...   Prints the ones written in the last two minutes, shrunk for the terminal, as JSON.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { dims, shrinkPng } from "./png.mjs";

const out = [], done = new Set();
for (const given of process.argv.slice(2)) try {
  const file = path.resolve(given.replace(/^~(?=[\\/])/, os.homedir()));
  if (done.has(file) || out.length === 4) continue;
  done.add(file);
  const s = fs.statSync(file);
  if (!s.isFile() || !s.size || Date.now() - s.mtimeMs > 120000 || s.size > 60 * 1024 * 1024) continue;
  const buf = fs.readFileSync(file), [width, height] = dims(buf);
  let small = buf;
  for (const wide of [900, 640, 420]) {
    if (small.length <= 700_000 && (width <= 1400 || small !== buf)) break;
    small = shrinkPng(buf, wide) ?? small;
  }
  if (small.length > 750_000) continue;
  out.push({ path: file, name: path.basename(file), at: s.mtimeMs, width, height, png: small.toString("base64") });
} catch {}
process.stdout.write(JSON.stringify(out));
